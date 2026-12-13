import next from 'next';
import { fileURLToPath } from 'node:url';

export async function prepareWorkbench() {
  const app = next({ dev: false, dir: fileURLToPath(new URL('.', import.meta.url)) });
  await app.prepare();
  return app.getRequestHandler();
}
