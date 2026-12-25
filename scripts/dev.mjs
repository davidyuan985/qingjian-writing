import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const npxCmd = isWindows ? 'npx.cmd' : 'npx';

function start(name, args, extraEnv = {}) {
  const child = spawn(npxCmd, args, {
    stdio: 'inherit',
    shell: isWindows,
    env: {
      ...process.env,
      ...extraEnv,
    },
  });
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });
  return child;
}

const server = start('server', ['tsx', 'watch', 'src/server/index.ts'], {
  PORT: process.env.API_PORT || '3001',
  NODE_ENV: 'development',
});

const client = start('client', ['vite']);

function shutdown() {
  server.kill('SIGTERM');
  client.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
