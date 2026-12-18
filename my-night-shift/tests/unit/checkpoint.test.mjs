import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { CheckpointStore, atomicWrite, acquireLock, readJson } from '../../src/checkpoint.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'factory-checkpoint-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return join(root, 'state', 'checkpoint.json');
}

test('atomic transitions preserve exact spec, phase, retry count and crash evidence', async (t) => {
  const file = await fixture(t);
  const first = new CheckpointStore(file, () => '2026-01-01T01:00:00.000Z');
  await first.start();
  const job = { id: 'saved.md', spec: '# exact saved spec', phase: 'PENDING', attempts: 2 };
  first.state.jobs[job.id] = job;
  first.state.activeJob = job.id;
  await first.transition(job, 'SPEC_TESTS_WRITTEN', { acceptance: { test: 'hash' } });
  // A partial temp file cannot replace the last complete checkpoint.
  await writeFile(`${file}.999.tmp`, '{broken');
  const resumed = new CheckpointStore(file, () => '2026-01-01T02:00:00.000Z');
  const state = await resumed.start();
  assert.equal(state.jobs[job.id].spec, '# exact saved spec');
  assert.equal(state.jobs[job.id].phase, 'SPEC_TESTS_WRITTEN');
  assert.equal(state.jobs[job.id].attempts, 2);
  assert.deepEqual(state.crashEvents, [{ interruptedAt: '2026-01-01T01:00:00.000Z', resumedAt: '2026-01-01T02:00:00.000Z', jobId: job.id, phase: 'SPEC_TESTS_WRITTEN' }]);
  await resumed.stop();
  const clean = new CheckpointStore(file);
  assert.equal((await clean.start()).crashEvents.length, 1);
  await clean.stop();
});

test('corrupt or incompatible checkpoint fails closed rather than resets progress', async (t) => {
  const file = await fixture(t);
  await mkdir(join(file, '..'), { recursive: true });
  await writeFile(file, '{broken');
  await assert.rejects(new CheckpointStore(file).start(), SyntaxError);
  await atomicWrite(file, { version: 2, jobs: {}, crashEvents: [] });
  await assert.rejects(new CheckpointStore(file).start(), /Invalid checkpoint/);
  assert.equal((await readJson(file)).version, 2);
});

test('lock refuses a live owner and is reusable after release', async (t) => {
  const file = (await fixture(t)).replace('checkpoint.json', 'factory.lock');
  const release = await acquireLock(file);
  await assert.rejects(acquireLock(file), /already running/);
  await release();
  await (await acquireLock(file))();
});

test('a real SIGKILL leaves a recoverable saved phase and stale owner lock', async (t) => {
  const file = await fixture(t);
  const child = fork(fileURLToPath(new URL('../fixtures/checkpoint-child.mjs', import.meta.url)), [file], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  t.after(() => { if (child.exitCode === null && !child.killed) child.kill('SIGKILL'); });
  const [message] = await once(child, 'message');
  assert.equal(message.phase, 'SPEC_TESTS_WRITTEN');
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  const [, signal] = await exited;
  assert.equal(signal, 'SIGKILL');
  const release = await acquireLock(file.replace('checkpoint.json', 'factory.lock'));
  const resumed = new CheckpointStore(file);
  const state = await resumed.start();
  assert.equal(state.jobs['killed.md'].phase, 'SPEC_TESTS_WRITTEN');
  assert.equal(state.jobs['killed.md'].spec, 'saved input never reread');
  assert.equal(state.crashEvents.length, 1);
  await resumed.stop();
  await release();
});
