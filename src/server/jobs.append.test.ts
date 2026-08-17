import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const OPUS_FIXTURE = fileURLToPath(new URL('./fixtures/sine-3s.ogg', import.meta.url));

const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn() }));

vi.mock('./transcription', () => ({
  transcriptionService: { id: 'mock', transcribe },
}));

vi.mock('./billing', () => ({ debitUsage: vi.fn(async () => true) }));

vi.mock('./supabaseStore', () => ({
  downloadAudioObject: vi.fn(async () => new Uint8Array()),
  deleteAudioObject: vi.fn(async () => {}),
  deleteOwnedJob: vi.fn(async () => true),
  upsertOwnedJob: vi.fn(async () => true),
  getOwnedJob: vi.fn(async () => null),
  getSharedJob: vi.fn(async () => null),
  listOwnedJobs: vi.fn(async () => []),
  sharedJobFromRpc: vi.fn(() => null),
  failStaleJobs: vi.fn(async () => {}),
}));

let dir: string;
let jobs: typeof import('./jobs');
let convert: typeof import('./convert');

const seen: { path: string; bytes: Buffer }[] = [];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'om-append-'));
  vi.stubEnv('OPENMINUTES_DATA_DIR', dir);
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
  vi.stubEnv('CRON_SECRET', '');
  seen.length = 0;
  transcribe.mockReset();
  jobs = await import('./jobs');
  convert = await import('./convert');
  transcribe.mockImplementation(async (input: { filePath: string }) => {
    let durationMs: number | null = null;
    try {
      durationMs = (await convert.readWavInfo(input.filePath)).durationMs;
    } catch {
      // Non-WAV recording: the provider measures it, so the mock reports a
      // fixed length (the opus fixture is a 3-second tone).
      durationMs = 3000;
    }
    seen.push({ path: input.filePath, bytes: await readFile(input.filePath) });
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

/** Writes a canonical 16 kHz mono s16 WAV of `seconds` whose samples are a
 * constant amplitude `tone` (0 = silence), so parts are distinguishable. */
async function writePart(name: string, seconds: number, tone: number): Promise<string> {
  const rate = convert.SAMPLE_RATE;
  const samples = Buffer.alloc(rate * 2 * seconds);
  for (let i = 0; i < rate * seconds; i++) {
    samples.writeInt16LE(tone, i * 2);
  }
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

describe('appendJobParts re-transcription', () => {
  it('transcribes mixed-format parts as-is and stitches them on one timeline', async () => {
    // Part A mirrors the client pipeline: a browser-cleaned Opus file named
    // *.ogg, kept on disk under the audio dir. Part B is a plain WAV. Neither
    // is merged — each is handed to the provider as-is.
    const partB = await writePart('b.wav', 1, 1000); // 1s of a tone

    const created = jobs.createJob({
      ownerId: null,
      id: 'job-1',
      parts: [
        {
          id: 'part-a',
          filename: 'a.ogg',
          size: 0,
          mimeType: 'audio/ogg',
          durationMs: null,
          startOffsetMs: 0,
          autoOffset: true,
          filePath: OPUS_FIXTURE,
        },
      ],
    });
    await jobs.runJob(created.id);

    const afterFirst = jobs.getJobForUser(created.id, null);
    expect((await afterFirst)?.status).toBe('completed');
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(seen[0].path).toBe(OPUS_FIXTURE);

    const appended = jobs.appendJobParts(created.id, [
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
    ]);
    expect(appended?.audios).toHaveLength(2);

    await jobs.runJob(created.id);
    const job = await jobs.getJobForUser(created.id, null);
    expect(job?.status).toBe('completed');
    expect(transcribe).toHaveBeenCalledTimes(3); // part-a (first run) + both (re-run)
    expect(seen[1].path).toBe(OPUS_FIXTURE);
    expect(seen[2].path).toBe(partB);

    // The stitched transcript spans both parts on the meeting timeline: part B
    // starts where part A's ~3s ends.
    expect(job?.transcript?.segments).toHaveLength(2);
    expect(job?.transcript?.segments[0]).toMatchObject({ startMs: 0, endMs: 3000 });
    expect(job?.transcript?.segments[1]).toMatchObject({ startMs: 3000, endMs: 4000 });
    expect(job?.transcript?.durationMs).toBe(4000);

    expect(job?.audios).toHaveLength(2);
    expect(job?.audios[0].durationMs).toBe(3000);
    expect(job?.audios[0].startOffsetMs).toBe(0);
    expect(job?.audios[1].durationMs).toBe(1000);
    expect(job?.audios[1].startOffsetMs).toBe(3000);
  });

  it('backfills durationMs from the transcript for a lone non-WAV part', async () => {
    // A direct upload that was never cleaned: readWavInfo rejects it, so the
    // file is handed to the provider as-is and the part duration is unknown
    // until the transcript reports the real length.
    const notWav = join(dir, 'recording.m4a');
    await writeFile(notWav, Buffer.from('not a wav file at all, definitely m4a bytes'));

    transcribe.mockImplementation(async () => ({
      durationMs: 45_000,
      language: 'en',
      source: 'mock',
      segments: [{ startMs: 0, endMs: 45_000, speaker: null, text: 'x', words: [] }],
    }));

    const created = jobs.createJob({
      ownerId: null,
      id: 'job-lone',
      parts: [
        {
          id: 'part-lone',
          filename: 'recording.m4a',
          size: 0,
          mimeType: 'audio/mp4',
          durationMs: null,
          startOffsetMs: 0,
          autoOffset: true,
          filePath: notWav,
        },
      ],
    });
    await jobs.runJob(created.id);

    const job = await jobs.getJobForUser(created.id, null);
    expect(job?.status).toBe('completed');
    expect(transcribe).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: notWav, filename: 'recording.m4a' }),
    );
    expect(job?.audios[0].durationMs).toBe(45_000);
    expect(job?.audios[0].startOffsetMs).toBe(0);
  });
});
