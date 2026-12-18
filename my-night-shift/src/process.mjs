import { spawn } from 'node:child_process';

export function redact(text, env = process.env) {
  let result = String(text);
  for (const [name, value] of Object.entries(env)) {
    if (/TOKEN|SECRET|PASSWORD|API_KEY/.test(name) && value?.length >= 4) result = result.split(value).join('[REDACTED]');
  }
  return result;
}

export async function command(program, args, { cwd, env = process.env, timeout = 120_000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const childEnv = { ...env };
    // Node marks test-runner children; inheriting this would silently disable a nested --test.
    delete childEnv.NODE_TEST_CONTEXT;
    const child = spawn(program, args, { cwd, env: childEnv, shell: false, stdio: ['ignore', 'pipe', 'pipe'], signal,
      detached: process.platform !== 'win32' });
    let stdout = '', stderr = '', timedOut = false;
    const cap = (previous, data) => (previous + data.toString()).slice(-200_000);
    child.stdout.on('data', (data) => { stdout = cap(stdout, data); });
    child.stderr.on('data', (data) => { stderr = cap(stderr, data); });
    const kill = () => {
      try {
        if (process.platform === 'win32') child.kill('SIGKILL');
        else process.kill(-child.pid, 'SIGKILL');
      } catch (error) { if (error.code !== 'ESRCH') reject(error); }
    };
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeout);
    signal?.addEventListener('abort', kill, { once: true });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code, exitSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', kill);
      resolve({ code, signal: exitSignal, timedOut, stdout: redact(stdout, env), stderr: redact(stderr, env) });
    });
  });
}

export async function checked(program, args, options) {
  const result = await command(program, args, options);
  if (result.code !== 0 || result.timedOut) throw new Error(`${program} failed (${result.code ?? result.signal}): ${result.stderr || result.stdout}`);
  return result.stdout.trimEnd();
}
