import { DatabaseSync } from 'node:sqlite';
import { createReadStream, readFileSync, readdirSync } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const migrations = new URL('../drizzle/', import.meta.url);

export function openDatabase(file) {
  const sqlite = new DatabaseSync(file);
  sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  sqlite.exec('CREATE TABLE IF NOT EXISTS standalone_migrations (name TEXT PRIMARY KEY)');
  const applied = sqlite.prepare('SELECT name FROM standalone_migrations WHERE name=?');
  const record = sqlite.prepare('INSERT INTO standalone_migrations(name) VALUES(?)');
  function transaction(callback) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  for (const name of readdirSync(migrations).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) {
    transaction(() => {
      if (applied.get(name)) return;
      sqlite.exec(readFileSync(new URL(name, migrations), 'utf8'));
      record.run(name);
    });
  }
  const run = (statement, args) => ({ success: true, meta: { changes: Number(statement.run(...args).changes) } });
  const writes = new WeakMap();
  return {
    close() { sqlite.close(); },
    prepare(sql) {
      function bind(...args) {
        const statement = sqlite.prepare(sql);
        const query = {
          bind,
          async first() { return statement.get(...args) ?? null; },
          async all() { return { results: statement.all(...args) }; },
          async run() { return run(statement, args); }
        };
        writes.set(query, () => run(statement, args));
        return query;
      }
      return { bind, first: () => bind().first(), all: () => bind().all(), run: () => bind().run() };
    },
    async batch(statements) {
      return transaction(() => statements.map(statement => writes.get(statement)()));
    }
  };
}

export function privateFiles(directory) {
  function pathFor(key) {
    if (typeof key !== 'string' || !/^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/i.test(key)) {
      throw new Error('Invalid private object key');
    }
    return join(directory, key);
  }
  return {
    async put(key, data) {
      const path = pathFor(key);
      const parent = join(path, '..');
      const temp = join(parent, '.' + randomUUID());
      await mkdir(parent, { recursive: true, mode: 0o700 });
      try {
        await writeFile(temp, data instanceof ArrayBuffer ? new Uint8Array(data) : data, { mode: 0o600, flag: 'wx' });
        await rename(temp, path);
      } finally {
        await rm(temp, { force: true });
      }
    },
    async get(key) {
      const path = pathFor(key);
      let size;
      try { ({size} = await stat(path)); } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
      const stream = Readable.toWeb(createReadStream(path));
      return { body: stream, size, arrayBuffer: () => new Response(stream).arrayBuffer() };
    },
    async delete(key) { await rm(pathFor(key), { force: true }); }
  };
}
