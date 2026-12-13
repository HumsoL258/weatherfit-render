let connection: Promise<IDBDatabase> | undefined;

function database() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("weatherfit", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("workspace");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Storage is blocked"));
  });
  return connection;
}

export async function readWorkspace<T>(key: string): Promise<T | undefined> {
  try {
    const db = await database();
    const stored = await new Promise<T | undefined>((resolve, reject) => {
      const request = db
        .transaction("workspace")
        .objectStore("workspace")
        .get(key);
      request.onsuccess = () => resolve(request.result as T | undefined);
      request.onerror = () => reject(request.error);
    });
    if (stored) return stored;
  } catch {
    // Continue with the existing browser storage when IndexedDB is unavailable.
  }
  const backup = localStorage.getItem(key);
  return backup ? (JSON.parse(backup) as T) : undefined;
}

export async function writeWorkspace<T>(key: string, value: T) {
  try {
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("workspace", "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore("workspace").put(value, key);
    });
  } catch {
    localStorage.setItem(key, JSON.stringify(value));
  }
}
