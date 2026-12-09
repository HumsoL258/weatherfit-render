import http from 'node:http';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { resolve, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createApp } from '../worker/index.js';
import { openDatabase, privateFiles } from './storage.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const data = resolve(process.env.WEATHERFIT_DATA || join(project, '.local-data', 'standalone'));
const port = Number(process.env.PORT || 4174);
const address = process.env.BIND_ADDRESS || '127.0.0.1';
const origin = new URL(process.env.PUBLIC_ORIGIN || `http://localhost:${port}`);
const local = ['localhost', '127.0.0.1'].includes(origin.hostname);
if (origin.href !== origin.origin + '/' ||
    (origin.protocol !== 'https:' && !(local && origin.protocol === 'http:' && address === '127.0.0.1'))) {
  throw new Error('Set PUBLIC_ORIGIN to the public HTTPS origin (HTTP is available on loopback only).');
}
if (/(^|\.)(chatgpt\.site|chatgpt\.com|openai\.com)$/i.test(origin.hostname)) {
  throw new Error('Use the independent WeatherFit domain.');
}
await mkdir(data, { recursive: true, mode: 0o700 });
const env = {
  DB: openDatabase(join(data, 'weatherfit.sqlite')),
  BUCKET: privateFiles(join(data, 'objects')),
  AUTH_LEGACY_ENABLED: '0',
  AI_PROVIDER: 'local',
  LOCAL_GPU_AGENT_KEY: process.env.LOCAL_GPU_AGENT_KEY,
  LOCAL_GPU_OWNER_ID: process.env.LOCAL_GPU_OWNER_ID
};
if (process.env.AUTH_EMAIL_ENABLED === '1') {
  const { SMTP_URL, SMTP_FROM, AUTH_CODE_SECRET } = process.env;
  if (!SMTP_URL || !SMTP_FROM || !AUTH_CODE_SECRET || AUTH_CODE_SECRET.length < 32) {
    throw new Error('Email login requires SMTP_URL, SMTP_FROM and a random AUTH_CODE_SECRET of at least 32 characters.');
  }
  const endpoint = new URL(SMTP_URL);
  if (!['smtp:', 'smtps:'].includes(endpoint.protocol)) throw new Error('SMTP_URL must use smtp or smtps.');
  const { default: nodemailer } = await import('nodemailer');
  const mail = nodemailer.createTransport({
    host: endpoint.hostname,
    port: Number(endpoint.port || (endpoint.protocol === 'smtps:' ? 465 : 587)),
    secure: endpoint.protocol === 'smtps:',
    requireTLS: endpoint.protocol === 'smtp:',
    auth: endpoint.username ? {
      user: decodeURIComponent(endpoint.username), pass: decodeURIComponent(endpoint.password)
    } : undefined,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000
  });
  Object.assign(env, { AUTH_EMAIL_ENABLED: '1', AUTH_CODE_SECRET, async SEND_LOGIN_CODE(email, code) {
    try {
      await mail.sendMail({
        from: SMTP_FROM, to: email, subject: '衣境 WeatherFit 登录验证码',
        text: `你的衣境验证码是 ${code}，10 分钟内有效。请勿将验证码转发给他人。`
      });
    } catch (error) {
      console.error('SMTP delivery failed:', error.code || 'UNKNOWN', error.responseCode || '');
      throw error;
    }
  }});
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp'
};
const frontend = join(project, 'frontend');
const assets = {};
for (const entry of await readdir(frontend, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = join(entry.parentPath, entry.name);
  const key = '/' + file.slice(frontend.length + 1).replaceAll('\\', '/');
  assets[key] = { type: mime[extname(file)] || 'application/octet-stream', body: (await readFile(file)).toString('base64') };
}
const app = createApp(assets);
const server = http.createServer(async (req, res) => {
  try {
    if (req.headers.host !== origin.host || !req.url?.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
      res.writeHead(421).end();
      return;
    }
    const url = new URL(origin.origin + req.url);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value !== undefined && !key.startsWith('oai-authenticated-')) headers.set(key, value);
    }
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    const request = new Request(url, { method: req.method, headers,
      ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}) });
    const response = await app.fetch(request, env);
    const outgoing = Object.fromEntries(response.headers);
    outgoing['X-Frame-Options'] = 'DENY';
    if (origin.protocol === 'https:') outgoing['Strict-Transport-Security'] = 'max-age=31536000';
    res.writeHead(response.status, outgoing);
    if (response.body) await pipeline(Readable.fromWeb(response.body), res);
    else res.end();
  } catch (error) {
    if (res.destroyed) return;
    console.error('Request failed:', error.name, error.code || '');
    if (res.headersSent) res.destroy();
    else res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
      .end(JSON.stringify({ error: '服务暂时不可用，请稍后重试。' }));
  }
});
server.listen(port, address, () => console.log(`WeatherFit listening on ${address}:${port}, public origin ${origin.origin}`));
