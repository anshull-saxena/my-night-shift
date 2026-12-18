import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';

// A watchdog survives the orchestrator's SIGKILL long enough to terminate its coding worker.
// Worktrees are not reused until the next orchestrator gives this watchdog time to reap it.
const parent = Number(process.argv[2]);
const binary = process.env.FACTORY_WORKER_BINARY;
const timeoutSeconds = Number(process.argv[3]);
if (!Number.isSafeInteger(parent) || parent <= 0 || !binary || !isAbsolute(binary)
  || !Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 2_147_482) {
  throw new Error('Invalid Tirion worker configuration');
}
const parentAlive = () => {
  try { process.kill(parent, 0); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; throw error; }
};
if (!parentAlive()) process.exit(143);
// The prompt is data on stdin, never a command-line option or an @file expansion.
const { FACTORY_WORKER_BINARY, ...env } = process.env;
const child = spawn(binary, ['--prompt', '-', '--prompt-permission-mode', 'fail-on-ask', '--timeout', String(timeoutSeconds)], {
  cwd: process.cwd(), env, shell: false, stdio: ['inherit', 'pipe', 'pipe'], detached: process.platform !== 'win32',
});
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);
const kill = () => {
  try {
    if (process.platform === 'win32') child.kill('SIGKILL');
    else process.kill(-child.pid, 'SIGKILL');
  } catch (error) { if (error.code !== 'ESRCH') throw error; }
};
const watcher = setInterval(() => { if (!parentAlive()) kill(); }, 250);
const timeout = setTimeout(kill, (timeoutSeconds + 1) * 1000);
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, kill);
child.once('error', (error) => {
  console.error(error.message);
  clearInterval(watcher);
  clearTimeout(timeout);
  process.exitCode = 1;
});
child.once('close', (code, signal) => {
  clearInterval(watcher);
  clearTimeout(timeout);
  process.exitCode = code ?? (signal ? 143 : 1);
});
