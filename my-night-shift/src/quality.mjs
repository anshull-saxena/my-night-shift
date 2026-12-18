import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { checked } from './process.mjs';

export async function localStaticGate(project, run = checked) {
  const files = (await readdir(join(project, 'app'))).filter((name) => name.endsWith('.mjs')).sort((a, b) => a.localeCompare(b));
  if (files.length === 0) throw new Error('No application modules to check');
  for (const name of files) await run(process.execPath, ['--check', join(project, 'app', name)], { cwd: project });
  return { kind: 'local-static-fallback', status: 'PASS', sonarStatus: 'NOT_RUN', files: files.length,
    reason: 'SONAR_TOKEN absent: syntax and acceptance tests only; not a SonarQube quality gate' };
}

export async function sonarGate(project, config, { run = checked, fetcher = fetch, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  if (!config.token) return localStaticGate(project, run);
  if (!config.projectKey || !config.organization) throw new Error('SONAR_TOKEN requires SONAR_PROJECT_KEY and SONAR_ORGANIZATION; no fallback allowed');
  const host = new URL(config.host ?? 'https://sonarcloud.io');
  if (host.protocol !== 'https:' || !['sonarcloud.io', 'sonarqube.us'].includes(host.hostname)) {
    throw new Error('SonarQube Cloud host must be https://sonarcloud.io or https://sonarqube.us');
  }
  const reportPath = join(project, '.scannerwork', 'report-task.txt');
  await rm(join(project, '.scannerwork'), { recursive: true, force: true });
  await run(config.scanner ?? 'sonar-scanner', [
    `-Dsonar.host.url=${host.origin}`, `-Dsonar.projectKey=${config.projectKey}`,
    ...(host.hostname === 'sonarqube.us' ? ['-Dsonar.region=us'] : []),
    `-Dsonar.organization=${config.organization}`, '-Dsonar.scanner.autoconfig.enabled=false',
    '-Dsonar.sources=app', '-Dsonar.tests=tests', '-Dsonar.test.inclusions=tests/*.test.mjs',
    '-Dsonar.exclusions=**/coverage/**',
    `-Dsonar.branch.name=${config.branch}`, '-Dsonar.scm.exclusions.disabled=true',
    '-Dsonar.javascript.lcov.reportPaths=coverage/lcov.info',
  ], { cwd: project, env: { ...process.env, SONAR_TOKEN: config.token }, timeout: config.timeoutMs ?? 300_000, signal: config.signal });
  const report = await readFile(reportPath, 'utf8');
  const taskId = /^ceTaskId=(.+)$/m.exec(report)?.[1].trim();
  if (!taskId) throw new Error('Fresh scanner report has no ceTaskId');
  const api = async (path, parameters) => {
    const url = new URL(path, host.origin);
    url.search = new URLSearchParams(parameters).toString();
    const response = await fetcher(url, { headers: { Authorization: `Bearer ${config.token}` },
      signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(config.signal ? [config.signal] : [])]), redirect: 'error' });
    if (!response.ok) throw new Error(`SonarQube Cloud API returned HTTP ${response.status}`);
    return response.json();
  };
  const deadline = Date.now() + (config.timeoutMs ?? 300_000);
  while (Date.now() < deadline) {
    config.signal?.throwIfAborted();
    const { task } = await api('/api/ce/task', { id: taskId });
    if (['FAILED', 'CANCELED'].includes(task?.status)) throw new Error(`SonarQube analysis ${task.status}`);
    if (task?.status === 'SUCCESS') {
      if (!task.analysisId) throw new Error('SonarQube task has no analysisId');
      const { projectStatus } = await api('/api/qualitygates/project_status', { analysisId: task.analysisId });
      if (projectStatus?.status !== 'OK') throw new Error(`SonarQube quality gate: ${projectStatus?.status ?? 'UNKNOWN'}`);
      return { kind: 'sonarqube-cloud', status: 'PASS', sonarStatus: 'OK', analysisId: task.analysisId,
        taskId, checkedAt: new Date().toISOString() };
    }
    if (!['PENDING', 'IN_PROGRESS'].includes(task?.status)) throw new Error('Unknown SonarQube task status');
    await wait(2000);
  }
  throw new Error('Timed out waiting for SonarQube quality gate');
}

export function assertPublishable(job) {
  if (!job.testsPassed || job.gate?.kind !== 'sonarqube-cloud' || job.gate.status !== 'PASS' || job.gate.sonarStatus !== 'OK') {
    throw new Error('Publication requires passing tests and a real SonarQube Cloud quality gate; local fallback cannot publish');
  }
}
