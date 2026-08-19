import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const { transcribe, mergeParts, probeDurationMs } = vi.hoisted(() => ({
  transcribe: vi.fn(),
  mergeParts: vi.fn(async () => {}),
  probeDurationMs: vi.fn(async () => null),
}));

vi.mock('./transcription', () => ({
  transcriptionService: { id: 'mock', transcribe },
}));

vi.mock('./merge', () => ({ mergeParts, probeDurationMs }));

vi.mock('./billing', () => ({
  debitUsage: vi.fn(async () => true),
  hasCredits: vi.fn(async () => true),
}));

vi.mock('./supabaseStore', () => ({
  downloadAudioObjectToFile: vi.fn(async () => {}),
  deleteAudioObject: vi.fn(async () => {}),
  deleteOwnedJob: vi.fn(async () => true),
  upsertOwnedJob: vi.fn(async () => true),
  getOwnedJob: vi.fn(async () => null),
  getSharedJob: vi.fn(async () => null),
  listOwnedJobs: vi.fn(async () => []),
  sharedJobFromRpc: vi.fn(() => null),
  failStaleJobs: vi.fn(async () => {}),
  pruneExpiredJobs: vi.fn(async () => 0),
}));

let dir: string;
let jobs: typeof import('./jobs');
let convert: typeof import('./convert');

/** Writes a canonical 16 kHz mono s16 WAV of `seconds` (silent samples). */
async function writePart(name: string, seconds: number): Promise<string> {
  const rate = convert.SAMPLE_RATE;
  const samples = Buffer.alloc(rate * 2 * seconds);
  const body = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0, 0, 0, 0]),
    Buffer.from('WAVEfmt '),
    Buffer.from([16, 0, 0, 0]),
    Buffer.from([1, 0]),
    Buffer.from([1, 0]),
    Buffer.from([rate & 0xff, (rate >> 8) & 0xff, (rate >> 16) & 0xff, (rate >> 24) & 0xff]),
    Buffer.from([
      (rate * 2) & 0xff,
      ((rate * 2) >> 8) & 0xff,
      ((rate * 2) >> 16) & 0xff,
      ((rate * 2) >> 24) & 0xff,
    ]),
    Buffer.from([2, 0]),
    Buffer.from([16, 0]),
    Buffer.from('data'),
    Buffer.from([
      samples.length & 0xff,
      (samples.length >> 8) & 0xff,
      (samples.length >> 16) & 0xff,
      (samples.length >> 24) & 0xff,
    ]),
    samples,
  ]);
  const path = join(dir, name);
  await writeFile(path, body);
  return path;
}

async function completedTwoPartJob() {
  const partA = await writePart('a.wav', 2);
  const partB = await writePart('b.wav', 1);
  const created = jobs.createJob({
    ownerId: null,
    id: 'job-reorder',
    parts: [
      {
        id: 'part-a',
        filename: 'a.wav',
        size: 0,
        mimeType: 'audio/wav',
        durationMs: null,
        startOffsetMs: 0,
        autoOffset: true,
        filePath: partA,
      },
      {
        id: 'part-b',
        filename: 'b.wav',
        size: 0,
        mimeType: 'audio/wav',
        durationMs: null,
        startOffsetMs: 0,
        autoOffset: true,
        filePath: partB,
      },
    ],
  });
  await jobs.runJob(created.id);
  return { id: created.id };
}

describe('reorderJobParts', () => {
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'om-reorder-'));
    vi.stubEnv('OPENMINUTES_DATA_DIR', dir);
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('CRON_SECRET', '');
    transcribe.mockReset();
    mergeParts.mockReset();
    probeDurationMs.mockReset();
    jobs = await import('./jobs');
    convert = await import('./convert');
    transcribe.mockImplementation(async (input: { filePath: string }) => {
      let durationMs: number | null = null;
      try {
        durationMs = (await convert.readWavInfo(input.filePath)).durationMs;
      } catch {
        durationMs = 3000;
      }
      return {
        durationMs,
        language: 'en',
        source: 'mock',
        segments: [{ startMs: 0, endMs: durationMs, speaker: null, text: 'x', words: [] }],
      };
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('swaps the recordings back-to-back and re-keys the transcript', async () => {
    // Part A (2s) is transcribed first, then part B (1s); the merged transcript
    // reports one segment per part.
    transcribe.mockImplementation(async () => ({
      durationMs: 3000,
      language: 'en',
      source: 'mock',
      segments: [
        { startMs: 0, endMs: 2000, speaker: 'S1', text: 'a', words: [] },
        { startMs: 2000, endMs: 3000, speaker: 'S1', text: 'b', words: [] },
      ],
    }));
    const { id } = await completedTwoPartJob();
    const before = await jobs.getJobForUser(id, null);
    expect(before?.status).toBe('completed');
    expect(before?.audios[0]).toMatchObject({ id: 'part-a', startOffsetMs: 0 });
    expect(before?.audios[1]).toMatchObject({ id: 'part-b', startOffsetMs: 2000 });

    const reordered = jobs.reorderJobParts(id, ['part-b', 'part-a']);
    expect(reordered?.status).toBe('completed'); // no re-transcription
    expect(reordered?.audios.map((a) => a.id)).toEqual(['part-b', 'part-a']);
    expect(reordered?.audios[0].startOffsetMs).toBe(0); // B now leads, 1s
    expect(reordered?.audios[1].startOffsetMs).toBe(1000); // A follows, 2s

    // Segments moved with their part: B's opens the meeting and A's follows,
    // kept in chronological order.
    expect(reordered?.transcript?.segments).toEqual([
      expect.objectContaining({ startMs: 0, endMs: 1000, text: 'b' }),
      expect.objectContaining({ startMs: 1000, endMs: 3000, text: 'a' }),
    ]);
    expect(reordered?.transcript?.durationMs).toBe(3000);
  });

  it('returns the same job untouched when the order is unchanged', async () => {
    const { id } = await completedTwoPartJob();
    const same = jobs.reorderJobParts(id, ['part-a', 'part-b']);
    expect(same?.audios.map((a) => a.id)).toEqual(['part-a', 'part-b']);
    expect(same?.status).toBe('completed');
    expect(same?.transcript).not.toBeNull();
  });

  it('rejects an order that is not a permutation of the recordings', async () => {
    const { id } = await completedTwoPartJob();
    expect(jobs.reorderJobParts(id, ['part-b'])).toBeNull();
    expect(jobs.reorderJobParts(id, ['part-a', 'missing'])).toBeNull();
    expect(jobs.reorderJobParts(id, ['part-a', 'part-b', 'part-c'])).toBeNull();
  });

  it('rejects a reorder when a part duration is unknown', async () => {
    const { id } = await completedTwoPartJob();
    const job = await jobs.getJobForUser(id, null);
    job!.audios[0].durationMs = null;
    expect(jobs.reorderJobParts(id, ['part-b', 'part-a'])).toBeNull();
  });
});
