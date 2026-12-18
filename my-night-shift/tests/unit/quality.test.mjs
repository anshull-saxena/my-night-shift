import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertPublishable, localStaticGate, sonarGate } from '../../src/quality.mjs';

async function project(t) {
  const dir = await mkdtemp(join(tmpdir(), 'quality-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'app'));
  return dir;
}

const sonarConfig = { token: 'test-token', projectKey: 'project', organization: 'org', timeoutMs: 5000 };

 test('local static fallback checks valid app modules and reports fallback status', async (t) => {
  const dir = await project(t);
  await writeFile(join(dir, 'app', 'valid.mjs'), 'export const answer = 42;\n');
  const gate = await localStaticGate(dir);
  assert.deepEqual(gate, {
    kind: 'local-static-fallback', status: 'PASS', sonarStatus: 'NOT_RUN', files: 1,
    reason: 'SONAR_TOKEN absent: syntax and acceptance tests only; not a SonarQube quality gate',
  });
});

test('local static fallback rejects invalid app syntax', async (t) => {
  const dir = await project(t);
  await writeFile(join(dir, 'app', 'invalid.mjs'), 'export const = ;\n');
  await assert.rejects(localStaticGate(dir));
});

test('publication rejects fallback, failed tests, and missing gates', () => {
  assert.throws(() => assertPublishable({ testsPassed: true, gate: { kind: 'local-static-fallback', status: 'PASS', sonarStatus: 'NOT_RUN' } }));
  assert.throws(() => assertPublishable({ testsPassed: false, gate: { kind: 'sonarqube-cloud', status: 'PASS', sonarStatus: 'OK' } }));
  assert.throws(() => assertPublishable({ testsPassed: true }));
  assert.doesNotThrow(() => assertPublishable({ testsPassed: true, gate: { kind: 'sonarqube-cloud', status: 'PASS', sonarStatus: 'OK' } }));
});

test('SONAR_TOKEN requires complete config and never falls back', async (t) => {
  const dir = await project(t);
  let ran = false;
  await assert.rejects(sonarGate(dir, { token: 'token' }, { run: async () => { ran = true; } }), /no fallback allowed/);
  assert.equal(ran, false);
});

function scannerRun(dir) {
  return async () => {
    await mkdir(join(dir, '.scannerwork'), { recursive: true });
    await writeFile(join(dir, '.scannerwork', 'report-task.txt'), 'ceTaskId=fresh-task\n');
  };
}
function response(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

 test('Sonar success uses fresh scanner report, exact analysisId, and Bearer authorization', async (t) => {
  const dir = await project(t);
  await mkdir(join(dir, '.scannerwork'));
  await writeFile(join(dir, '.scannerwork', 'report-task.txt'), 'ceTaskId=stale-task\n');
  const calls = [];
  const gate = await sonarGate(dir, sonarConfig, {
    run: scannerRun(dir), wait: async () => {},
    fetcher: async (url, options) => {
      calls.push({ url, options });
      if (url.pathname === '/api/ce/task') {
        return response({ task: calls.filter((call) => call.url.pathname === '/api/ce/task').length === 1
          ? { status: 'PENDING' } : { status: 'SUCCESS', analysisId: 'exact-analysis-id' } });
      }
      return response({ projectStatus: { status: 'OK' } });
    },
  });
  assert.equal(gate.status, 'PASS');
  assert.equal(calls[0].url.searchParams.get('id'), 'fresh-task');
  assert.equal(calls[2].url.searchParams.get('analysisId'), 'exact-analysis-id');
  assert.ok(calls.every(({ options }) => options.headers.Authorization === 'Bearer test-token'));
});

test('Sonar rejects failed, canceled, and unknown compute-engine statuses', async (t) => {
  for (const status of ['FAILED', 'CANCELED', 'MYSTERY']) {
    const dir = await project(t);
    await assert.rejects(sonarGate(dir, sonarConfig, {
      run: scannerRun(dir), fetcher: async () => response({ task: { status } }), wait: async () => {},
    }));
  }
});

test('Sonar rejects error quality gates and missing analysis identifiers', async (t) => {
  const dir = await project(t);
  await assert.rejects(sonarGate(dir, sonarConfig, {
    run: scannerRun(dir), fetcher: async (url) => url.pathname === '/api/ce/task'
      ? response({ task: { status: 'SUCCESS', analysisId: 'a' } })
      : response({ projectStatus: { status: 'ERROR' } }),
  }), /quality gate/);
  const noAnalysis = await project(t);
  await assert.rejects(sonarGate(noAnalysis, sonarConfig, {
    run: scannerRun(noAnalysis), fetcher: async () => response({ task: { status: 'SUCCESS' } }),
  }), /no analysisId/);
});

test('Sonar rejects unauthorized responses and network errors', async (t) => {
  for (const fetcher of [
    async () => response({ message: 'unauthorized' }, 401),
    async () => { throw new Error('network down'); },
  ]) {
    const dir = await project(t);
    await assert.rejects(sonarGate(dir, sonarConfig, { run: scannerRun(dir), fetcher }));
  }
});

test('Sonar rejects missing fresh report and scanner failure without fallback', async (t) => {
  const dir = await project(t);
  await mkdir(join(dir, '.scannerwork'));
  await writeFile(join(dir, '.scannerwork', 'report-task.txt'), 'ceTaskId=stale-task\n');
  await assert.rejects(sonarGate(dir, sonarConfig, { run: async () => {}, fetcher: async () => response({}) }));
  const failed = await project(t);
  let fetched = false;
  await assert.rejects(sonarGate(failed, sonarConfig, {
    run: async () => { throw new Error('scanner failed'); },
    fetcher: async () => { fetched = true; return response({}); },
  }), /scanner failed/);
  assert.equal(fetched, false);
});
