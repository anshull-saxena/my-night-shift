import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checked } from '../src/process.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
for (const directory of ['src', 'scripts', 'demo', 'tests/unit']) {
  for (const name of await readdir(join(root, directory))) {
    if (name.endsWith('.mjs')) await checked(process.execPath, ['--check', join(root, directory, name)]);
  }
}
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
for (const name of ['@future-agi/omega-core', '@future-agi/omega-sdk', '@future-agi/omega-memory']) {
  if (!pkg.dependencies[name]) throw new Error(`Missing dependency ${name}`);
}
for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
  if (name.startsWith('@omega/')) throw new Error('Forbidden @omega dependency');
}
const agent = JSON.parse(await readFile(join(root, 'omega.agent.json'), 'utf8'));
const peerAgents = JSON.parse(await readFile(join(root, 'factory.team.json'), 'utf8'));
const capabilities = JSON.parse(await readFile(join(root, 'omega.capabilities.json'), 'utf8'));
const agentIds = [agent.id, ...peerAgents.map((peer) => peer.id)];
if (new Set(agentIds).size !== 3 || !agentIds.includes('spec-architect') || !agentIds.includes('builder') || !agentIds.includes('gatekeeper')) {
  throw new Error('Portable Omega configuration must define exactly the three factory agents');
}
const declared = new Set(capabilities.tools.map((tool) => tool.name));
for (const tool of [agent, ...peerAgents].flatMap((member) => member.tools ?? [])) {
  if (!declared.has(tool)) throw new Error(`Undeclared portable agent capability ${tool}`);
}
console.log('Factory syntax and dependency-scope checks passed.');
