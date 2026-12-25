// What `yarn sandbox` runs inside `firebase emulators:exec`, once the emulators are up: fills them, then starts the dev server against them.
// Stopping the dev server (Ctrl+C) stops the emulators too, and everything in them is gone.
import { spawn } from 'node:child_process';
import { seed } from './seed.mjs';

await seed();

const port = Number(process.env.SANDBOX_PORT) || 9500;
console.log(`\n沙盒：http://localhost:${port}　模擬器介面：http://127.0.0.1:4000　寄出的信：sandbox/out/mail/\n`);
const server = spawn(`yarn quasar dev -m ssr --port ${port}`, { stdio: 'inherit', shell: true, env: { ...process.env, SANDBOX: '1' } });
server.on('exit', (code) => process.exit(code ?? 0));
