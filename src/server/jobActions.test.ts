import { afterEach, describe, expect, it, vi } from 'vitest';

const chargeAiRun = vi.hoisted(() => vi.fn());
const refundAiRun = vi.hoisted(() => vi.fn());
const generateStructuredMinutes = vi.hoisted(() => vi.fn());

vi.mock('./billing', () => ({
  chargeAiRun,
  refundAiRun,
  billingEnabled: () => true,
}));

vi.mock('./llm', () => ({
  generateStructuredMinutes,
  AiUnconfiguredError: class AiUnconfiguredError extends Error {},
}));

import { runStructuredMinutes } from './jobActions';
import type { StoredJob } from './jobs';
import type { MeetingMinutes } from '~/shared/types';

const mockJob = (fields: Partial<StoredJob> = {}): StoredJob =>
  ({
    id: 'job-123',
    ownerId: 'user-1',
    title: 'Test Meeting',
    status: 'completed',
    audios: [],
    transcript: {
      id: 'job-123',
      language: 'en',
      durationMs: 10000,
      source: 'speechmatics',
      createdAt: '2026-01-01T00:00:00.000Z',
      segments: [],
    },
    originalTranscript: null,
    transcriptEdits: [],
    notes: [],
    structuredMinutes: null,
    structuredMinutesStale: false,
    shareToken: null,
    sharePasswordHash: null,
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...fields,
  }) as StoredJob;

const mockMinutes: MeetingMinutes = {
  title: 'Test Meeting',
  date: null,
  durationMs: 10000,
  language: 'en',
  participants: [],
  discussionPoints: [],
  decisions: [],
  actionItems: [],
  conclusions: [],
};

afterEach(() => {
  vi.resetAllMocks();
});

describe('runStructuredMinutes', () => {
  it('serves cached structured minutes directly without charging if not regenerating', async () => {
    const job = mockJob({
      structuredMinutes: mockMinutes,
    });

    const res = await runStructuredMinutes({
      job,
      regenerate: false,
      payerId: 'user-1',
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(mockMinutes);
    expect(chargeAiRun).not.toHaveBeenCalled();
    expect(generateStructuredMinutes).not.toHaveBeenCalled();
  });

  it('charges, runs generation, persists and returns JSON on success', async () => {
    const job = mockJob();
    const persistMock = vi.fn();

    chargeAiRun.mockResolvedValue({
      ok: true,
      ownerId: 'user-1',
      reference: 'ai:job-123:ref',
    });
    generateStructuredMinutes.mockResolvedValue(mockMinutes);

    const res = await runStructuredMinutes({
      job,
      regenerate: true,
      payerId: 'user-1',
      persist: persistMock,
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(mockMinutes);
    expect(chargeAiRun).toHaveBeenCalledWith('user-1', 'job-123');
    expect(generateStructuredMinutes).toHaveBeenCalled();
    expect(persistMock).toHaveBeenCalledWith(mockMinutes);
    expect(refundAiRun).not.toHaveBeenCalled();
  });

  it('refunds and returns API error when generation fails', async () => {
    const job = mockJob();

    chargeAiRun.mockResolvedValue({
      ok: true,
      ownerId: 'user-1',
      reference: 'ai:job-123:ref',
    });
    generateStructuredMinutes.mockRejectedValue(new Error('LLM Rate Limit'));

    const res = await runStructuredMinutes({
      job,
      regenerate: true,
      payerId: 'user-1',
    });

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({
      error: { code: 'ai_failed', message: 'LLM Rate Limit' },
    });
    expect(refundAiRun).toHaveBeenCalledWith('user-1', 'ai:job-123:ref');
  });

  it('refunds and propagates when structuredMinutesForJob throws unexpectedly', async () => {
    const job = mockJob();

    chargeAiRun.mockResolvedValue({
      ok: true,
      ownerId: 'user-1',
      reference: 'ai:job-123:ref',
    });
    // Simulating unexpected non-Error or critical throw inside structuredMinutesForJob
    generateStructuredMinutes.mockImplementation(() => {
      throw 'string error';
    });

    const res = await runStructuredMinutes({
      job,
      regenerate: true,
      payerId: 'user-1',
    });

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({
      error: { code: 'ai_failed', message: 'string error' },
    });
    expect(refundAiRun).toHaveBeenCalledWith('user-1', 'ai:job-123:ref');
  });
});
