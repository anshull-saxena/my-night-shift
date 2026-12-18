import { spawn } from 'node:child_process';

// A watchdog survives the orchestrator's SIGKILL long enough to terminate its coding worker.
// Worktrees are not reused until the next orchestrator gives this watchdog time to reap it.
const parent = Number(process.argv[2]);
const binary = process.argv[3];
const timeoutSeconds = process.argv[4];
const prompt = process.argv[5];
if (!Number.isSafeInteger(parent) || parent <= 0 || !binary || !prompt) throw new Error('Invalid Tirion worker arguments');
const parentAlive = () => {
  try { process.kill(parent, 0); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; throw error; }
};
if (!parentAlive()) process.exit(143);
const child = spawn(binary, ['--prompt', prompt, '--prompt-permission-mode', 'fail-on-ask', '--timeout', timeoutSeconds], {
  cwd: process.cwd(), env: process.env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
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
const timeout = setTimeout(kill, (Number(timeoutSeconds) + 1) * 1000);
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
