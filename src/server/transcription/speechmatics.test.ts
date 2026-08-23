import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { normaliseSegments } from './speechmatics';

const { smFetch } = vi.hoisted(() => ({ smFetch: vi.fn() }));

vi.mock('undici', () => ({
  fetch: smFetch,
  Agent: class {},
}));

type Result = {
  type?: string;
  start_time?: number;
  end_time?: number;
  is_eos?: boolean;
  speaker?: string;
  alternatives?: { content?: string; confidence?: number; speaker?: string }[];
};

function word(content: string, speaker?: string, extra: Partial<Result> = {}): Result {
  return {
    type: 'word',
    start_time: 0,
    end_time: 1,
    alternatives: [{ content, confidence: 1, speaker }],
    ...extra,
  };
}

function punct(content: string, extra: Partial<Result> = {}): Result {
  return {
    type: 'punctuation',
    start_time: 1,
    end_time: 1,
    alternatives: [{ content }],
    ...extra,
  };
}

describe('normaliseSegments', () => {
  it('reads the speaker label from the first alternative', () => {
    const out = normaliseSegments([word('Hello', 'S1'), word('world', 'S2')]);
    expect(out).toHaveLength(2);
    expect(out[0].speaker).toBe('S1');
    expect(out[1].speaker).toBe('S2');
  });

  it('keeps punctuation on the word instead of gluing it to the text', () => {
    const out = normaliseSegments([
      word('Thank'),
      word('you'),
      word('much'),
      punct('.', { is_eos: true }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].words[2].text).toBe('much');
    expect(out[0].words[2].punctuation).toBe('.');
    expect(out[0].text).toBe('Thank you much.');
  });

  it('splits segments on speaker changes', () => {
    const out = normaliseSegments([word('one', 'S1'), word('two', 'S1'), word('three', 'S2')]);
    expect(out).toHaveLength(2);
    expect(out[0].text).toBe('one two');
    expect(out[1].text).toBe('three');
  });

  it('splits segments at end-of-sentence markers', () => {
    const out = normaliseSegments([word('Done'), punct('.', { is_eos: true }), word('Next')]);
    expect(out).toHaveLength(2);
    expect(out[0].text).toBe('Done.');
    expect(out[1].text).toBe('Next');
  });

  it('never leaks the internal finished marker', () => {
    const out = normaliseSegments([word('Only'), punct('.', { is_eos: true })]);
    expect(out[0]).not.toHaveProperty('finished');
  });

  it('drops empty results', () => {
    const out = normaliseSegments([]);
    expect(out).toEqual([]);
  });
});

describe('SpeechmaticsService.transcribe lifecycle', () => {
  const BASE = 'https://eu1.asr.api.speechmatics.com/v2';

  beforeEach(() => {
    smFetch.mockReset();
    vi.stubEnv('SPEECHMATICS_API_KEY', 'test-key');
    vi.stubEnv('SPEECHMATICS_POLL_TIMEOUT_MS', '5000');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  function jsonResponse(status: number, body: unknown) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }

  async function loadService() {
    const { SpeechmaticsService } = await import('./speechmatics');
    return new SpeechmaticsService();
  }

  it('throws TranscriptionUnavailableError without an API key, before any request', async () => {
    vi.stubEnv('SPEECHMATICS_API_KEY', '');
    const service = await loadService();
    await expect(
      service.transcribe({ filePath: '/tmp/x.wav', filename: 'x.wav', mimeType: 'audio/wav' }),
    ).rejects.toMatchObject({ name: 'TranscriptionUnavailableError' });
    expect(smFetch).not.toHaveBeenCalled();
  });

  it('submits the audio as multipart and returns the normalised transcript', async () => {
    smFetch
      .mockResolvedValueOnce(jsonResponse(201, { id: 'sm-1' }))
      .mockResolvedValueOnce(jsonResponse(200, { job: { status: 'done' } }))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          metadata: { transcription_config: { language: 'en' } },
          results: [word('Hello', 'S1'), punct('.', { is_eos: true })],
        }),
      );

    const service = await loadService();
    const out = await service.transcribe({
      filePath: '/tmp/meeting.wav',
      filename: 'meeting.wav',
      mimeType: 'audio/wav',
    });

    const [submitUrl, submitInit] = smFetch.mock.calls[0];
    expect(submitUrl).toBe(`${BASE}/jobs`);
    expect(submitInit.headers.Authorization).toBe('Bearer test-key');
    expect(String(submitInit.headers['Content-Type'])).toContain('multipart/form-data');

    expect(out.language).toBe('en');
    expect(out.source).toBe('speechmatics');
    expect(out.segments[0].text).toBe('Hello.');
  });

  it('marks a submit rejection (5xx) as a retryable provider failure', async () => {
    smFetch.mockResolvedValueOnce(jsonResponse(500, {}));
    const service = await loadService();
    await expect(
      service.transcribe({ filePath: '/tmp/x.wav', filename: 'x.wav', mimeType: 'audio/wav' }),
    ).rejects.toMatchObject({ code: 'speechmatics_reject', retryable: true });
  });

  it('treats an auth rejection (401) as unavailable rather than retryable', async () => {
    smFetch.mockResolvedValueOnce(jsonResponse(401, {}));
    const service = await loadService();
    await expect(
      service.transcribe({ filePath: '/tmp/x.wav', filename: 'x.wav', mimeType: 'audio/wav' }),
    ).rejects.toMatchObject({
      name: 'TranscriptionUnavailableError',
      retryable: false,
    });
  });

  it('fails with speechmatics_rejected when the provider rejects the audio', async () => {
    smFetch
      .mockResolvedValueOnce(jsonResponse(201, { id: 'sm-2' }))
      .mockResolvedValueOnce(jsonResponse(200, { job: { status: 'rejected' } }));
    const service = await loadService();
    await expect(
      service.transcribe({ filePath: '/tmp/x.wav', filename: 'x.wav', mimeType: 'audio/wav' }),
    ).rejects.toMatchObject({ code: 'speechmatics_rejected' });
  });

  it('cancels the remote job and times out when polling exceeds the deadline', async () => {
    vi.stubEnv('SPEECHMATICS_POLL_TIMEOUT_MS', '1');
    smFetch
      .mockResolvedValueOnce(jsonResponse(201, { id: 'sm-3' }))
      .mockResolvedValue(jsonResponse(200, { job: { status: 'running' } }));

    const service = await loadService();
    await expect(
      service.transcribe({
        filePath: '/tmp/long.wav',
        filename: 'long.wav',
        mimeType: 'audio/wav',
      }),
    ).rejects.toMatchObject({ code: 'speechmatics_timeout' });

    const [cancelUrl, cancelInit] = smFetch.mock.calls.at(-1)!;
    expect(cancelUrl).toBe(`${BASE}/jobs/sm-3?force=true`);
    expect(cancelInit.method).toBe('DELETE');
    // The timeout must not be retried by runJob's semantics.
    expect(smFetch.mock.calls.filter(([u]) => String(u).endsWith('/jobs'))).toHaveLength(1);
  });
});
