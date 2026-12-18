#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
const args = process.argv.slice(2);
if (args[0] !== '--prompt' || args[1] !== '-' || !args.includes('fail-on-ask')) throw new Error('Unsafe Tirion invocation');
let prompt = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) prompt += chunk;
if (prompt === 'HANG') {
  console.log(`worker-pid:${process.pid}`);
  setInterval(() => {}, 1000);
} else {
  if (!prompt.includes('Act as Builder.')) throw new Error('Expected Builder prompt');
  if (process.env.SONAR_TOKEN || process.env.FACTORY_PUBLISH) throw new Error('Publication secret leaked into coding worker');
  await mkdir('app', { recursive: true });
  await writeFile('app/slugify.mjs', `export function slugify(value) {\n  if (typeof value !== 'string') throw new TypeError('string required');\n  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');\n}\n`);
  console.log('Fake Tirion implemented slugify; no real model was called.');
}
