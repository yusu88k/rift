// Starts the game server and the Vite dev client together.
import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const server = spawn(process.execPath, ['--watch-path=server', '--watch-path=src/shared', 'server/index.js'], { stdio: 'inherit', env: process.env });
const vite = await createServer({ server: { host: '0.0.0.0' } });
await vite.listen();
vite.printUrls();
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  server.kill();
  await vite.close();
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => close().then(() => process.exit()));
server.on('exit', code => { if (!closing) close().then(() => process.exit(code || 0)); });
