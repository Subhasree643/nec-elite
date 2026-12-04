import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const procs = [
  spawn(npmCmd, ['run', 'dev:backend'], { stdio: 'inherit', shell: isWin }),
  spawn(npmCmd, ['run', 'dev:web'], { stdio: 'inherit', shell: isWin }),
  spawn(npmCmd, ['run', 'dev:mobile:web'], { stdio: 'inherit', shell: isWin }),
];

function shutdown() {
  for (const p of procs) {
    if (!p.killed) p.kill('SIGTERM');
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

for (const p of procs) {
  p.on('exit', (code) => {
    if (code && code !== 0) {
      shutdown();
    }
  });
}
