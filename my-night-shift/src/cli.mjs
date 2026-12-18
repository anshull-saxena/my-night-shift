import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Factory } from './factory.mjs';

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: npm start -- [--demo] [--duration-hours 6] [--duration-seconds 30]\nEnvironment is read from .env by Node. FACTORY_PUBLISH=1 enables gated commits/push/PRs (never in demo).');
} else {
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--demo') continue;
    if (['--duration-hours', '--duration-seconds'].includes(args[index])) { index++; continue; }
    throw new Error(`Unknown argument ${args[index]}`);
  }
  const number = (name, fallback) => {
    const index = args.indexOf(name);
    const value = index < 0 ? fallback : Number(args[index + 1]);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} requires a positive finite number`);
    return value;
  };
  const demo = args.includes('--demo');
  const hours = number('--duration-hours', Number(process.env.FACTORY_DURATION_HOURS ?? 6));
  const durationMs = args.includes('--duration-seconds') ? number('--duration-seconds') * 1000 : demo ? 120_000 : hours * 3600_000;
  if (durationMs > 2_147_483_647) throw new Error('Duration exceeds supported timer limit (24.8 days)');
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const factory = new Factory(root, { demo, durationMs, publish: !demo && process.env.FACTORY_PUBLISH === '1',
    workerTimeoutMs: Number(process.env.FACTORY_WORKER_TIMEOUT_SECONDS ?? 1200) * 1000,
    tirion: process.env.TIRION_BIN ?? 'tirion', remote: process.env.FACTORY_REMOTE ?? 'origin',
    baseBranch: process.env.FACTORY_BASE_BRANCH ?? 'main',
    sonar: { token: process.env.SONAR_TOKEN, projectKey: process.env.SONAR_PROJECT_KEY,
      organization: process.env.SONAR_ORGANIZATION, host: process.env.SONAR_HOST_URL,
      scanner: process.env.SONAR_SCANNER_BIN ?? 'sonar-scanner' } });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => factory.stop(signal));
  try {
    const state = await factory.run();
    console.log(`Morning report: ${root}/runs/morning-report.md`);
    if (Object.values(state.jobs).some((job) => job.demo === demo && job.phase === 'FAILED')) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
