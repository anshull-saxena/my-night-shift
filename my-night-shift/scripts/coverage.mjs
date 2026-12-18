import { mkdir, readdir } from 'node:fs/promises';
import { checked } from '../src/process.mjs';
await mkdir('coverage', { recursive: true });
const tests = (await readdir('tests/unit')).filter((name) => name.endsWith('.test.mjs')).map((name) => `tests/unit/${name}`);
await checked(process.execPath, ['--experimental-test-coverage', '--test-reporter=lcov',
  '--test-reporter-destination=coverage/lcov.info', '--test', ...tests], { timeout: 120_000 });
console.log('Node test coverage written to coverage/lcov.info');
