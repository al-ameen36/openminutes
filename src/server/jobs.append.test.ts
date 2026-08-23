import { existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const OPUS_FIXTURE = fileURLToPath(new URL('./fixtures/sine-3s.ogg', import.meta.url));

type MergePartsFn = (parts: { filePath: string }[], outputPath: string) => Promise<void>;
type ProbeDurationMsFn = (filePath: string) => Promise<number | null>;

const { transcribe, mergeParts, probeDurationMs, debitUsage, hasCredits } = vi.hoisted(() => ({
  transcribe: vi.fn(),
  mergeParts: vi.fn<MergePartsFn>(),
  probeDurationMs: vi.fn<ProbeDurationMsFn>(),
  debitUsage: vi.fn(async () => true),
  hasCredits: vi.fn(async () => true),
}));

vi.mock('./transcription', () => ({
  transcriptionService: { id: 'mock', transcribe },
}));

vi.mock('./merge', () => ({ mergeParts, probeDurationMs }));

vi.mock('./billing', () => ({ debitUsage, hasCredits }));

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

const seen: { path: string; bytes: Buffer }[] = [];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'om-append-'));
  vi.stubEnv('OPENMINUTES_DATA_DIR', dir);
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
  vi.stubEnv('CRON_SECRET', '');
  seen.length = 0;
  transcribe.mockReset();
  mergeParts.mockReset();
  probeDurationMs.mockReset();
  debitUsage.mockReset();
  hasCredits.mockReset();
  hasCredits.mockResolvedValue(true);
  probeDurationMs.mockImplementation(async (filePath: string) =>
    filePath === OPUS_FIXTURE ? 3000 : null,
  );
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
  it('merges parts into one recording and maps the transcript back onto the timeline', async () => {
    // Part A mirrors the client pipeline: a browser-cleaned Opus file named
    // *.ogg, kept on disk under the audio dir. Part B is a plain WAV. A
    // multi-part meeting is merged server-side into a single file, so the
    // provider sees one recording and labels speakers consistently across both.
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

    // A merged re-run transcribes the single merged file once.
    transcribe.mockImplementation(async (input: { filename: string }) => {
      if (input.filename === 'merged.wav') {
        return {
          durationMs: 4000,
          language: 'en',
          source: 'mock',
          segments: [
            { startMs: 0, endMs: 3000, speaker: 'S1', text: 'a', words: [] },
            { startMs: 3000, endMs: 4000, speaker: 'S1', text: 'b', words: [] },
          ],
        };
      }
      return transcribe.mock.results[0].value;
    });

    await jobs.runJob(created.id);
    const job = await jobs.getJobForUser(created.id, null);
    expect(job?.status).toBe('completed');
    expect(mergeParts).toHaveBeenCalledTimes(1);
    expect(mergeParts.mock.calls[0][0].map((r: { filePath: string }) => r.filePath)).toEqual([
      OPUS_FIXTURE,
      partB,
    ]);
    const mergedPath = mergeParts.mock.calls[0][1];
    expect(transcribe).toHaveBeenCalledTimes(2); // part-a (first run) + merged (re-run)
    expect(transcribe).toHaveBeenLastCalledWith(expect.objectContaining({ filePath: mergedPath }));
    expect(existsSync(mergedPath)).toBe(false); // the temp merge is cleaned up

    // The merged transcript is mapped back onto the meeting timeline: part B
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

  it('keeps gaps between parts when mapping the merged transcript', async () => {
    const partA = await writePart('a.wav', 1, 1000); // 1s of a tone
    const partB = await writePart('b.wav', 1, 2000); // starts 4s after A ends

    transcribe.mockImplementation(async (input: { filename: string }) => {
      if (input.filename !== 'merged.wav') throw new Error('unexpected non-merged call');
      return {
        durationMs: 2000,
        language: 'en',
        source: 'mock',
        segments: [
          { startMs: 0, endMs: 1000, speaker: 'S1', text: 'a', words: [] },
          { startMs: 1000, endMs: 2000, speaker: 'S1', text: 'b', words: [] },
        ],
      };
    });

    const created = jobs.createJob({
      ownerId: null,
      id: 'job-gap',
      parts: [
        {
          id: 'gap-a',
          filename: 'a.wav',
          size: 0,
          mimeType: 'audio/wav',
          durationMs: null,
          startOffsetMs: 0,
          autoOffset: true,
          filePath: partA,
        },
        {
          id: 'gap-b',
          filename: 'b.wav',
          size: 0,
          mimeType: 'audio/wav',
          durationMs: null,
          startOffsetMs: 5000,
          autoOffset: false,
          filePath: partB,
        },
      ],
    });
    await jobs.runJob(created.id);

    const job = await jobs.getJobForUser(created.id, null);
    expect(job?.status).toBe('completed');
    expect(mergeParts).toHaveBeenCalledTimes(1);
    expect(job?.transcript?.segments).toHaveLength(2);
    expect(job?.transcript?.segments[0]).toMatchObject({ startMs: 0, endMs: 1000 });
    expect(job?.transcript?.segments[1]).toMatchObject({ startMs: 5000, endMs: 6000 });
    expect(job?.transcript?.durationMs).toBe(6000);
    expect(job?.audios[0].startOffsetMs).toBe(0);
    expect(job?.audios[1].startOffsetMs).toBe(5000);
  });

  it('backfills durationMs from the transcript for a lone non-WAV part', async () => {
    // A direct upload that was never cleaned: readWavInfo rejects it and no
    // merge happens (nothing to concatenate), so the part duration is unknown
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
    expect(mergeParts).not.toHaveBeenCalled();
    expect(transcribe).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: notWav, filename: 'recording.m4a' }),
    );
    expect(job?.audios[0].durationMs).toBe(45_000);
    expect(job?.audios[0].startOffsetMs).toBe(0);
  });

  it('never transcribes the same job twice concurrently', async () => {
    // A second runJob trigger while the first is still in flight must be a
    // no-op: a double run would submit a second Speechmatics job and debit
    // twice (each run mints a fresh reference, so nothing dedupes it).
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    transcribe.mockImplementation(async () => {
      await gate;
      return {
        durationMs: 1000,
        language: 'en',
        source: 'mock',
        segments: [{ startMs: 0, endMs: 1000, speaker: null, text: 'x', words: [] }],
      };
    });

    const part = await writePart('lock.wav', 1, 1000);
    const created = jobs.createJob({
      ownerId: 'user-lock',
      id: 'job-lock',
      parts: [
        {
          id: 'part-lock',
          filename: 'lock.wav',
          size: 0,
          mimeType: 'audio/wav',
          durationMs: null,
          startOffsetMs: 0,
          autoOffset: true,
          filePath: part,
        },
      ],
    });

    const first = jobs.runJob(created.id);
    const second = jobs.runJob(created.id);
    release();
    await Promise.all([first, second]);

    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(debitUsage).toHaveBeenCalledTimes(1);
    expect((await jobs.getJobForUser(created.id, 'user-lock'))?.status).toBe('completed');
  });

  it('fails the job before transcribing when the account cannot afford it', async () => {
    // The batch route gates on a single credit; runJob gates on the measured
    // meeting length, so a 10-minute meeting with only 1 credit must never
    // reach Speechmatics.
    hasCredits.mockResolvedValue(false);

    const part = await writePart('poor.wav', 10, 1000);
    const created = jobs.createJob({
      ownerId: 'user-poor',
      id: 'job-poor',
      parts: [
        {
          id: 'part-poor',
          filename: 'poor.wav',
          size: 0,
          mimeType: 'audio/wav',
          durationMs: null,
          startOffsetMs: 0,
          autoOffset: true,
          filePath: part,
        },
      ],
    });

    await jobs.runJob(created.id);

    expect(transcribe).not.toHaveBeenCalled();
    expect(debitUsage).not.toHaveBeenCalled();
    const job = await jobs.getJobForUser(created.id, 'user-poor');
    expect(job?.status).toBe('failed');
    expect(job?.error?.code).toBe('out_of_credits');
    expect(job?.error?.retryable).toBe(true);
  });
});

describe('runJob failure transitions', () => {
  function onePart(id: string, filename: string, filePath: string) {
    return {
      ownerId: null,
      id,
      parts: [
        {
          id: `${id}-part`,
          filename,
          size: 0,
          mimeType: 'audio/wav',
          durationMs: null,
          startOffsetMs: 0,
          autoOffset: true,
          filePath,
        },
      ],
    };
  }

  it('marks a provider crash mid-transcription as failed but retryable', async () => {
    // The account must not be charged for work that never produced minutes,
    // and a flaky provider failure must stay retryable so the owner can
    // re-run from the UI.
    transcribe.mockRejectedValue(new Error('socket hang up'));

    const created = jobs.createJob(onePart('job-crash', 'crash.wav', OPUS_FIXTURE));
    await jobs.runJob(created.id);

    const job = await jobs.getJobForUser(created.id, null);
    expect(job?.status).toBe('failed');
    expect(job?.error?.code).toBe('transcription_failed');
    expect(job?.error?.retryable).toBe(true);
    expect(jobs.canRetry(job!)).toBe(true);
    expect(debitUsage).not.toHaveBeenCalled();
    expect(job?.transcript).toBeNull();
  });

  it('marks vanished audio as invalid and permanently non-retryable', async () => {
    // A cold start can lose a staged part; retrying can never bring the
    // recording back, so the error must tell the owner to re-upload instead
    // of offering a retry button that always fails.
    const created = jobs.createJob(onePart('job-gone', 'gone.wav', ''));
    await jobs.runJob(created.id);

    const job = await jobs.getJobForUser(created.id, null);
    expect(job?.status).toBe('failed');
    expect(job?.error?.code).toBe('invalid_audio');
    expect(job?.error?.retryable).toBe(false);
    expect(jobs.canRetry(job!)).toBe(false);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('cleans up the merged temp file when transcription fails after merging', async () => {
    const partA = await writePart('fail-a.wav', 1, 1000);
    const partB = await writePart('fail-b.wav', 1, 2000);

    // Write a real file at the merge target so the cleanup assertion proves
    // something: the finally-block unlinked an artifact that existed.
    mergeParts.mockImplementation(async (_parts, outputPath: string) => {
      await writeFile(outputPath, Buffer.from('merged bytes'));
    });
    transcribe.mockRejectedValue(new Error('provider exploded'));

    const created = jobs.createJob({
      ownerId: null,
      id: 'job-failmerge',
      parts: [
        {
          id: 'fm-a',
          filename: 'a.wav',
          size: 0,
          mimeType: 'audio/wav',
          durationMs: null,
          startOffsetMs: 0,
          autoOffset: true,
          filePath: partA,
        },
        {
          id: 'fm-b',
          filename: 'b.wav',
          size: 0,
          mimeType: 'audio/wav',
          durationMs: null,
          startOffsetMs: 1000,
          autoOffset: false,
          filePath: partB,
        },
      ],
    });
    await jobs.runJob(created.id);

    const job = await jobs.getJobForUser(created.id, null);
    expect(job?.status).toBe('failed');
    expect(mergeParts).toHaveBeenCalledTimes(1);
    const mergedPath = join(dir, 'audio', 'job-failmerge', 'merged.wav');
    expect(existsSync(mergedPath)).toBe(false);
  });
});
