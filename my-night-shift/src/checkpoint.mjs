import { open, readFile, rename, mkdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { hostname } from 'node:os';

export async function atomicWrite(file, value) {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  const handle = await open(temporary, 'w', 0o600);
  try {
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temporary, file);
  const directory = await open(dirname(file), 'r');
  try { await directory.sync(); } finally { await directory.close(); }
}

export async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

export const initialState = () => ({ version: 1, running: false, jobs: {}, crashEvents: [], history: [] });

export class CheckpointStore {
  constructor(file, clock = () => new Date().toISOString()) {
    this.file = file;
    this.clock = clock;
  }
  async start() {
    this.state = await readJson(this.file, initialState());
    if (this.state.version !== 1 || !this.state.jobs || !Array.isArray(this.state.crashEvents)) {
      throw new Error('Invalid checkpoint; refusing to discard recovery evidence');
    }
    this.recoveredUnclean = this.state.running;
    if (this.state.running) {
      this.state.crashEvents.push({ interruptedAt: this.state.updatedAt, resumedAt: this.clock(),
        jobId: this.state.activeJob ?? null, phase: this.state.jobs[this.state.activeJob]?.phase ?? null });
    }
    this.state.running = true;
    await this.save();
    return this.state;
  }
  async save() {
    this.state.updatedAt = this.clock();
    await atomicWrite(this.file, this.state);
  }
  async transition(job, phase, details = {}) {
    Object.assign(job, details, { phase, updatedAt: this.clock() });
    this.state.history.push({ at: job.updatedAt, jobId: job.id, phase });
    await this.save();
  }
  async stop() {
    this.state.running = false;
    await this.save();
  }
}

// Single host ownership. A live owner is never stolen, even if a run is quiet for hours.
export async function acquireLock(file) {
  await mkdir(dirname(file), { recursive: true });
  const owner = { pid: process.pid, host: hostname() };
  try {
    const handle = await open(file, 'wx', 0o600);
    await handle.writeFile(JSON.stringify(owner));
    await handle.close();
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const previous = await readJson(file);
    if (previous.host !== hostname()) throw new Error('Factory lock belongs to another host');
    let alive = true;
    try { process.kill(previous.pid, 0); } catch (cause) {
      if (cause.code === 'ESRCH') alive = false; else throw cause;
    }
    if (alive) throw new Error(`Factory already running (pid ${previous.pid})`);
    await unlink(file);
    return acquireLock(file);
  }
  return async () => {
    const current = await readJson(file, null);
    if (current?.pid === owner.pid && current?.host === owner.host) await unlink(file);
  };
}
