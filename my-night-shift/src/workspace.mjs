import { mkdir, readFile, readdir, lstat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { checked } from './process.mjs';
import { digest } from './specs.mjs';

export const git = (cwd, args) => checked('git', args, { cwd });

export async function ensureWorktree(root, job, demo) {
  const repo = demo ? join(root, 'state', 'demo-repo') : await git(root, ['rev-parse', '--show-toplevel']);
  const prefix = demo ? '' : relative(repo, root);
  if (demo) {
    await mkdir(repo, { recursive: true });
    try { await git(repo, ['rev-parse', '--verify', 'HEAD']); }
    catch {
      await git(repo, ['init']);
      await git(repo, ['-c', 'user.name=Factory Demo', '-c', 'user.email=factory@example.invalid', 'commit', '--allow-empty', '-m', 'Initialize factory demo']);
    }
  }
  const worktree = join(root, 'state', 'worktrees', job.branch.replaceAll('/', '-'));
  try {
    const top = await git(worktree, ['rev-parse', '--show-toplevel']);
    if (resolve(top) !== resolve(worktree)) throw new Error('Unexpected worktree repository');
    const branch = await git(worktree, ['branch', '--show-current']);
    if (branch !== job.branch) throw new Error('Worktree branch mismatch');
  } catch (error) {
    // Only a missing directory may trigger creation; never replace a damaged/existing worktree.
    try { await lstat(worktree); throw error; } catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
    await mkdir(join(root, 'state', 'worktrees'), { recursive: true });
    const branches = await git(repo, ['branch', '--list', job.branch]);
    await git(repo, ['worktree', 'add', ...(branches ? [] : ['-b', job.branch]), worktree, branches ? job.branch : 'HEAD']);
  }
  const project = join(worktree, prefix);
  await mkdir(join(project, 'app'), { recursive: true });
  await mkdir(join(project, 'tests'), { recursive: true });
  return { repo, worktree, project, prefix };
}

export async function treeFingerprint(project) {
  const entries = [];
  for (const directory of ['app', 'tests']) {
    for (const name of (await readdir(join(project, directory))).sort()) {
      const file = join(project, directory, name);
      const stat = await lstat(file);
      if (stat.isDirectory() && directory === 'tests') continue;
      if (!stat.isFile() || stat.isSymbolicLink() || !name.endsWith('.mjs')) throw new Error(`Only regular .mjs files allowed in ${directory}: ${name}`);
      entries.push(`${directory}/${name}:${digest(await readFile(file))}`);
    }
  }
  return digest(entries.join('\n'));
}

export async function testFiles(project) {
  const walk = async (directory) => {
    const files = [];
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink()) throw new Error('Symlinks are not allowed in tests');
      if (entry.isDirectory()) files.push(...await walk(join(directory, entry.name)));
      else if (entry.name.endsWith('.test.mjs')) files.push(join(directory, entry.name));
    }
    return files;
  };
  return walk(join(project, 'tests'));
}

export async function verifyChanges(job) {
  const changed = await git(job.worktree, ['status', '--porcelain', '--untracked-files=all']);
  const allowed = [join(job.prefix, 'app') + '/', join(job.prefix, 'tests') + '/',
    join(job.prefix, '.scannerwork') + '/', join(job.prefix, 'coverage') + '/'].map((value) => value.replaceAll('\\', '/'));
  const owned = [join(job.prefix, 'app'), join(job.prefix, 'tests')].map((value) => value.replaceAll('\\', '/'));
  for (const directory of owned) {
    const existing = await git(job.worktree, ['ls-tree', '-r', '--name-only', 'HEAD', '--', directory]);
    if (existing) throw new Error(`Worktree already contains files in factory-owned path ${directory}; refusing to overwrite or publish them`);
  }
  for (const line of changed.split('\n').filter(Boolean)) {
    const file = line.slice(3);
    if (file.startsWith('"') || !allowed.some((prefix) => file.startsWith(prefix))) {
      // Scanner output is never staged or published.
      if (['.scannerwork', 'coverage'].some((directory) => file.startsWith(join(job.prefix, directory) + '/'))) continue;
      throw new Error(`Worker changed a forbidden path: ${file}`);
    }
  }
}
