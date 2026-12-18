import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

export const digest = (value) => createHash('sha256').update(value).digest('hex');

export async function pendingSpecs(root) {
  const names = (await readdir(join(root, 'specs'))).filter((name) => /^[a-zA-Z0-9][\w.-]*\.md$/.test(name)).sort((a, b) => a.localeCompare(b));
  return Promise.all(names.map(async (name) => ({ name, text: await readFile(join(root, 'specs', name), 'utf8') })));
}

export function parseContract(text) {
  const opening = /^```json[^\S\r\n]*\r?$/m.exec(text);
  if (!opening) return null;
  const start = opening.index + opening[0].length + 1;
  const end = text.indexOf('```', start);
  if (end === -1) return null;
  const contract = JSON.parse(text.slice(start, end));
  if (!/^[a-z][a-z0-9-]*$/.test(contract.module) || !/^[a-zA-Z_$][\w$]*$/.test(contract.export)
    || !Array.isArray(contract.cases) || contract.cases.length === 0) throw new Error('Invalid acceptance contract');
  for (const item of contract.cases) {
    if (!Array.isArray(item.args) || typeof item.name !== 'string'
      || (!Object.hasOwn(item, 'expected') && !['TypeError', 'RangeError', 'Error'].includes(item.throws))) {
      throw new Error('Invalid acceptance case');
    }
  }
  return contract;
}

// Data-driven tests avoid executing arbitrary code embedded in a Markdown spec.
export function acceptanceSource(contract) {
  return `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { ${contract.export} as subject } from '../app/${contract.module}.mjs';\nconst cases = ${JSON.stringify(contract.cases, null, 2)};\nfor (const item of cases) {\n  test(item.name, async () => {\n    if (item.throws) {\n      await assert.rejects(async () => subject(...item.args), { name: item.throws });\n    } else {\n      assert.deepEqual(await subject(...item.args), item.expected);\n    }\n  });\n}\n`;
}

export async function writeAcceptance(project, contract) {
  await mkdir(join(project, 'tests'), { recursive: true });
  const source = acceptanceSource(contract);
  await writeFile(join(project, 'tests', `${contract.module}.test.mjs`), source);
  return { file: `tests/${contract.module}.test.mjs`, hash: digest(source) };
}
