import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { mkdir, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { config } from './config';

const JOBS_FILE = 'jobs.json';
const TMP_SUFFIX = '.tmp';
const PERSIST_DEBOUNCE_MS = 500;

/** Oldest an unreferenced file may be before the orphan sweep deletes it. */
export const ORPHAN_MIN_AGE_MS = 60 * 60 * 1000;

let writeTimer: NodeJS.Timeout | null = null;
let dirty = false;

function ensureDir() {
  mkdirSync(config.storage.dir, { recursive: true });
}

/** Synchronous snapshot read so routes never wait on the disk at boot. */
export function loadJobsOnBoot(): unknown[] {
  const file = join(config.storage.dir, JOBS_FILE);
  try {
    ensureDir();
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    // A missing snapshot is a clean first boot; a corrupt one is data loss and
    // worth surfacing instead of silently starting empty.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('[store] jobs.json is unreadable; starting empty', err);
    }
    return [];
  }
}

/** Debounced atomic write of the whole job set. */
export function queueSave(getJobs: () => unknown[]): void {
  dirty = true;
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    if (dirty) {
      dirty = false;
      void writeSnapshot(getJobs());
    }
  }, PERSIST_DEBOUNCE_MS);
}

/** Blocking flush for shutdown, where async work can't complete. Always writes
 * the current snapshot even when no write is pending: a debounced async write
 * already in flight when the process exits would otherwise be skipped and
 * truncated mid-rename. */
export function persistNowSync(getJobs: () => unknown[]): void {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  dirty = false;
  const file = join(config.storage.dir, JOBS_FILE);
  try {
    ensureDir();
    const tmp = `${file}${TMP_SUFFIX}`;
    writeFileSync(tmp, JSON.stringify(getJobs(), null, 2), 'utf8');
    renameSync(tmp, file);
  } catch (err) {
    console.error('[store] failed to persist jobs snapshot', err);
  }
}

async function writeSnapshot(jobs: unknown[]): Promise<void> {
  const file = join(config.storage.dir, JOBS_FILE);
  try {
    await mkdir(config.storage.dir, { recursive: true });
    const tmp = `${file}${TMP_SUFFIX}`;
    await writeFile(tmp, JSON.stringify(jobs, null, 2), 'utf8');
    await rename(tmp, file);
  } catch (err) {
    console.error('[store] failed to persist jobs snapshot', err);
  }
}

/**
 * Removes files in the staging dir that no job references and that are at
 * least ORPHAN_MIN_AGE_MS old, so in-flight 16 kHz conversions and fresh
 * uploads are never touched. The snapshot file is always kept.
 */
export async function sweepOrphans(keepFiles: Set<string>): Promise<void> {
  const dir = config.storage.dir;
  const snapshotPath = join(dir, JOBS_FILE);
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const now = Date.now();
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const full = join(dir, entry.name);
    if (full === snapshotPath || entry.name.endsWith(TMP_SUFFIX)) continue;
    if (keepFiles.has(full)) continue;
    try {
      const info = await stat(full);
      if (now - info.mtimeMs < ORPHAN_MIN_AGE_MS) continue;
      await unlink(full).catch(() => {});
    } catch {
      // File disappeared or touched between reads; let the next sweep decide.
    }
  }
}

/** Health probe for local mode: the data dir must be writable, or the server
 * cannot stage uploads or persist its snapshot. Returns an error message, or
 * null when the dir answers. */
export async function checkLocalStorageReachable(): Promise<string | null> {
  const probe = join(config.storage.dir, `.health-${process.pid}`);
  try {
    await mkdir(config.storage.dir, { recursive: true });
    await writeFile(probe, String(Date.now()), 'utf8');
    await unlink(probe);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'data dir not writable';
  }
}
