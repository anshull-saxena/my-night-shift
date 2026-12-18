import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, readFile, writeFile, rm, readdir, chmod, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { git } from '../../src/workspace.mjs';
import { Factory } from '../../src/factory.mjs';
import { atomicWrite, readJson } from '../../src/checkpoint.mjs';

const source = fileURLToPath(new URL('../..', import.meta.url));
async function fixture(t, count = 1) {
  const root = await mkdtemp(join(tmpdir(), 'factory-integration-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const name of ['omega.agent.json', 'factory.team.json']) await copyFile(join(source, name), join(root, name));
  for (const directory of ['specs', 'demo']) {
    await mkdir(join(root, directory));
    const files = (await readdir(join(source, directory))).sort();
    for (const name of directory === 'specs' ? files.slice(0, count) : files) await copyFile(join(source, directory, name), join(root, directory, name));
  }
  return root;
}

test('six-spec demo runs real isolated tests and fallback gates, then skips completed jobs', { timeout: 60_000 }, async (t) => {
  const root = await fixture(t, 6);
  const factory = new Factory(root, { demo: true, durationMs: 50_000 });
  const state = await factory.run();
  const jobs = Object.values(state.jobs);
  assert.equal(jobs.length, 6);
  assert.ok(jobs.every((job) => job.phase === 'READY'), JSON.stringify(jobs.map((job) => ({ phase: job.phase, error: job.error }))));
  assert.ok(jobs.every((job) => job.attempts === 1 && job.testsPassed && job.gate.sonarStatus === 'NOT_RUN'));
  assert.equal(state.running, false);
  const transitions = state.history.length;
  const again = await new Factory(root, { demo: true }).run();
  assert.equal(again.history.length, transitions);
  const report = await readFile(join(root, 'runs', 'morning-report.md'), 'utf8');
  assert.match(report, /NOT_RUN/);
  assert.match(report, /READY/);
  assert.doesNotMatch(report, /\| .*SHIPPED/);
  const lines = (await readFile(factory.logFile, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.ok(lines.every((line) => !Number.isNaN(Date.parse(line.timestamp))));
  assert.ok(lines.some((line) => line.event === 'worker.demo-fixture'));
});

test('resume uses saved spec after source removal and does not repeat architect/build phases', { timeout: 30_000 }, async (t) => {
  const root = await fixture(t);
  const paused = new Factory(root, { demo: true });
  const transition = paused.transition.bind(paused);
  paused.transition = async (phase, details) => {
    await transition(phase, details);
    if (phase === 'TESTS_PASSED') paused.stop('test pause');
  };
  // Abort at a saved phase; simulate the prior process dying before clean shutdown bookkeeping.
  await paused.run();
  const saved = await readJson(join(root, 'state', 'checkpoint.json'));
  const job = Object.values(saved.jobs)[0];
  assert.equal(job.phase, 'TESTS_PASSED');
  saved.running = true;
  await atomicWrite(join(root, 'state', 'checkpoint.json'), saved);
  await rm(join(root, 'specs', job.specName));
  const next = new Factory(root, { demo: true });
  const resumed = await next.run();
  assert.equal(resumed.jobs[job.id].phase, 'READY');
  assert.equal(resumed.jobs[job.id].attempts, 1);
  assert.equal(resumed.crashEvents.length, 1);
  assert.equal(resumed.history.filter((item) => item.phase === 'SPEC_TESTS_WRITTEN').length, 1);
});

test('failed builder is bounded to three attempts and report records the reason', { timeout: 30_000 }, async (t) => {
  const root = await fixture(t);
  await writeFile(join(root, 'demo', 'slugify.mjs'), 'export function slugify() { return "wrong"; }\n');
  const state = await new Factory(root, { demo: true }).run();
  const job = Object.values(state.jobs)[0];
  assert.equal(job.phase, 'FAILED');
  assert.equal(job.attempts, 3);
  assert.match(job.error, /exhausted 3 attempts/);
  assert.match(await readFile(join(root, 'runs', 'morning-report.md'), 'utf8'), /FAILED/);
});

test('demo cannot publish', () => {
  assert.throws(() => new Factory(source, { demo: true, publish: true }), /Demo cannot publish/);
});

test('live Builder calls a CLI worker through Omega and never receives the Sonar token', { timeout: 30_000 }, async (t) => {
  const root = await fixture(t);
  const fake = join(root, 'fake-tirion.mjs');
  await copyFile(join(source, 'tests/fixtures/fake-tirion.mjs'), fake);
  await chmod(fake, 0o700);
  await mkdir(join(root, 'tests/unit'), { recursive: true });
  await writeFile(join(root, 'tests/unit/factory.test.mjs'), 'throw new Error("factory tests are not acceptance tests");\n');
  await git(root, ['init']);
  await git(root, ['add', '.']);
  await git(root, ['-c', 'user.name=Factory Test', '-c', 'user.email=factory@example.invalid', 'commit', '-m', 'Test baseline']);
  const previousSonar = process.env.SONAR_TOKEN;
  const previousPublish = process.env.FACTORY_PUBLISH;
  process.env.SONAR_TOKEN = 'test-secret-never-pass-to-worker';
  process.env.FACTORY_PUBLISH = '1';
  t.after(() => {
    if (previousSonar === undefined) delete process.env.SONAR_TOKEN; else process.env.SONAR_TOKEN = previousSonar;
    if (previousPublish === undefined) delete process.env.FACTORY_PUBLISH; else process.env.FACTORY_PUBLISH = previousPublish;
  });
  const factory = new Factory(root, { tirion: fake, durationMs: 25_000 });
  const state = await factory.run();
  const job = Object.values(state.jobs)[0];
  assert.equal(job.phase, 'READY', job.error);
  assert.equal(job.attempts, 1);
  const log = await readFile(factory.logFile, 'utf8');
  assert.match(log, /worker.finished/);
  assert.match(log, /Fake Tirion implemented/);
  assert.doesNotMatch(log, /test-secret-never-pass-to-worker/);
  const implementation = await readFile(join(root, 'state/worktrees', job.branch.replaceAll('/', '-'), 'app', 'slugify.mjs'), 'utf8');
  assert.doesNotMatch(implementation, /test-secret-never-pass-to-worker/);
});

test('factory SIGKILL after SPEC_TESTS_WRITTEN resumes the same saved spec exactly once', { timeout: 30_000 }, async (t) => {
  const root = await fixture(t);
  const child = fork(join(source, 'tests/fixtures/factory-child.mjs'), [root, 'SPEC_TESTS_WRITTEN'], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  t.after(() => { if (child.exitCode === null && !child.killed) child.kill('SIGKILL'); });
  const [message] = await once(child, 'message');
  assert.equal(message.phase, 'SPEC_TESTS_WRITTEN');
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  const saved = await readJson(join(root, 'state/checkpoint.json'));
  const job = Object.values(saved.jobs)[0];
  await writeFile(join(root, 'specs', job.specName), '# changed after kill — must not replace saved spec');
  const state = await new Factory(root, { demo: true }).run();
  assert.equal(state.jobs[job.id].phase, 'READY');
  assert.equal(state.jobs[job.id].spec, job.spec);
  assert.equal(state.crashEvents[0].phase, 'SPEC_TESTS_WRITTEN');
  assert.equal(state.history.filter((item) => item.phase === 'SPEC_TESTS_WRITTEN').length, 1);
});


test('SIGKILL in BUILDING resumes the interrupted job and skips a completed spec', { timeout: 30_000 }, async (t) => {
  const root = await fixture(t, 2);
  // The actual factory is nested inside a Git checkout; demo must not reuse that repo.
  await git(root, ['init']);
  await git(root, ['-c', 'user.name=Factory Test', '-c', 'user.email=factory@example.invalid', 'commit', '--allow-empty', '-m', 'Enclosing checkout']);
  const checkpoint = join(root, 'state/checkpoint.json');
  const first = 'demo:01-slugify.md';
  const interrupted = 'demo:02-pagination.md';
  const child = fork(join(source, 'tests/fixtures/factory-child.mjs'), [root, 'BUILDING', interrupted],
    { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  t.after(() => { if (child.exitCode === null && !child.killed) child.kill('SIGKILL'); });
  const [message] = await once(child, 'message');
  assert.equal(message.phase, 'BUILDING');
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  assert.deepEqual(await exited, [null, 'SIGKILL']);
  const saved = await readJson(checkpoint);
  assert.equal(saved.running, true);
  assert.equal(saved.jobs[first].phase, 'READY');
  assert.equal(await git(root, ['branch', '--list', 'factory/*']), '');
  assert.equal(saved.jobs[interrupted].phase, 'BUILDING');
  const factory = new Factory(root, { demo: true });
  const state = await factory.run();
  assert.deepEqual(state.crashEvents.map(({ jobId, phase }) => ({ jobId, phase })), [{ jobId: interrupted, phase: 'BUILDING' }]);
  assert.deepEqual(state.jobs[first], saved.jobs[first]);
  assert.equal(state.jobs[interrupted].phase, 'READY');
  assert.equal(state.jobs[interrupted].attempts, 2);
  assert.equal(state.running, false);
  assert.ok(state.history.slice(saved.history.length).every(({ jobId }) => jobId === interrupted));
  assert.equal(state.history.filter(({ jobId, phase }) => jobId === interrupted && phase === 'SPEC_TESTS_WRITTEN').length, 1);
  if (process.env.SHOW_FACTORY_PROOF === '1') {
    console.log(JSON.stringify({ checkpoint: await realpath(checkpoint), crashEvents: state.crashEvents,
      completedSpecSkipped: first, resumedSpec: interrupted, final: state.jobs[interrupted].phase }));
  }
});


test('a verified job publishes only generated files, using a local remote and stub PR command', { timeout: 30_000 }, async (t) => {
  const root = await fixture(t);
  const remote = await mkdtemp(join(tmpdir(), 'factory-remote-'));
  const bin = await mkdtemp(join(tmpdir(), 'factory-bin-'));
  t.after(() => Promise.all([rm(remote, { recursive: true, force: true }), rm(bin, { recursive: true, force: true })]));
  await git(remote, ['init', '--bare']);
  const fake = join(bin, 'tirion');
  await copyFile(join(source, 'tests/fixtures/fake-tirion.mjs'), fake);
  await chmod(fake, 0o700);
  await writeFile(join(bin, 'gh'), '#!/bin/sh\ncase "$2" in list) echo "[]";; create) echo "https://example.invalid/pr/1";; *) exit 1;; esac\n', { mode: 0o700 });
  const oldPath = process.env.PATH;
  process.env.PATH = `${bin}:${oldPath}`;
  t.after(() => { process.env.PATH = oldPath; });
  await git(root, ['init', '-b', 'main']);
  await git(root, ['config', 'user.name', 'Factory Test']);
  await git(root, ['config', 'user.email', 'factory@example.invalid']);
  await git(root, ['remote', 'add', 'origin', remote]);
  await git(root, ['add', '.']);
  await git(root, ['commit', '-m', 'Test baseline']);
  const factory = new Factory(root, { publish: true, durationMs: 25_000 });
  const gatekeeper = factory.gatekeeper.bind(factory);
  factory.gatekeeper = async () => {
    const { treeFingerprint } = await import('../../src/workspace.mjs');
    assert.equal(factory.job.phase, 'TESTS_PASSED');
    await factory.transition('GATE_PASSED', { verifiedTree: await treeFingerprint(factory.job.project),
      gate: { kind: 'sonarqube-cloud', status: 'PASS', sonarStatus: 'OK', analysisId: 'stub-analysis' } });
    await gatekeeper();
  };
  const state = await factory.run();
  const job = Object.values(state.jobs)[0];
  assert.equal(job.phase, 'SHIPPED', job.error);
  assert.equal(job.prUrl, 'https://example.invalid/pr/1');
  assert.equal(await git(remote, ['rev-parse', job.branch]), job.commit);
  const files = await git(remote, ['diff-tree', '--no-commit-id', '--name-only', '-r', job.commit]);
  assert.ok(files.split('\n').every((file) => /^(app|tests)\/[^/]+\.mjs$/.test(file)), files);
});
