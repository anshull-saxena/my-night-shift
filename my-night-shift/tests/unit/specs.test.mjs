import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseContract, pendingSpecs, acceptanceSource, digest } from '../../src/specs.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
test('six realistic sample contracts agree with their deterministic demo modules', async () => {
  const specs = await pendingSpecs(root);
  assert.equal(specs.length, 6);
  for (const spec of specs) {
    const contract = parseContract(spec.text);
    assert.ok(contract.cases.length >= 4);
    const module = await import(new URL(`../../demo/${contract.module}.mjs`, import.meta.url));
    for (const item of contract.cases) {
      if (item.throws) await assert.rejects(async () => module[contract.export](...item.args), { name: item.throws });
      else assert.deepEqual(await module[contract.export](...item.args), item.expected, `${spec.name}: ${item.name}`);
    }
    assert.match(acceptanceSource(contract), /node:test/);
    assert.equal(digest(await readFile(new URL(`../../specs/${spec.name}`, import.meta.url))), digest(spec.text));
  }
});
test('contract parser rejects path traversal, malformed JSON and invalid cases', () => {
  const contract = (value) => `# test\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``;
  assert.equal(parseContract('# plain Markdown'), null);
  assert.throws(() => parseContract('```json\n{broken\n```'), SyntaxError);
  const valid = { module: 'safe', export: 'safe', cases: [{ name: 'case', args: [], expected: null }] };
  for (const update of [{ module: '../escape' }, { export: 'x;process.exit()' }, { cases: [] }, { cases: [{ name: 'bad', args: [], throws: 'SyntaxError' }] }]) {
    assert.throws(() => parseContract(contract({ ...valid, ...update })), /Invalid acceptance/);
  }
  assert.deepEqual(parseContract(contract(valid)), valid);
});
