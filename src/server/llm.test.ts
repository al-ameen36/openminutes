import { describe, expect, it, vi } from 'vitest';

import { buildMessages, transcriptToText } from './llm';
import type { Transcript } from '~/shared/types';

vi.mock('./config', () => ({
  config: { openai: { apiKey: '', baseUrl: '', model: '' } },
}));

const transcript: Transcript = {
  id: 'job-1',
  language: 'en',
  durationMs: 1000,
  source: 'speechmatics',
  createdAt: '2026-01-01T00:00:00.000Z',
  segments: [
    { startMs: 0, endMs: 100, speaker: 'S1', text: 'Morning all.', words: [] },
    { startMs: 100, endMs: 200, speaker: 'S2', text: 'Let us begin.', words: [] },
    { startMs: 200, endMs: 300, speaker: null, text: 'The minutes are open.', words: [] },
  ],
};

describe('transcriptToText', () => {
  it('prefixes every segment with a resolved speaker name', () => {
    const text = transcriptToText(transcript, { S1: 'Ada' });
    expect(text).toBe('Ada: Morning all.\nS2: Let us begin.\nspeaker: The minutes are open.');
  });
});

describe('buildMessages', () => {
  it('embeds the template as the system prompt and the transcript as the user prompt', () => {
    const messages = buildMessages({
      template: '## Header',
      title: 'Site meeting',
      transcriptText: 'Ada: Morning.',
    });
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('## Header');
    expect(messages[1].role).toBe('user');
    expect(messages[1].content).toContain('Meeting title: Site meeting');
    expect(messages[1].content).toContain('Ada: Morning.');
  });

  it('instructs not to invent facts', () => {
    const messages = buildMessages({
      template: 'x',
      title: 't',
      transcriptText: '',
    });
    expect(messages[0].content).toContain('Do not invent facts');
  });
});

describe('generateStructuredMinutes', () => {
  it('throws AiUnconfiguredError when no API key is configured', async () => {
    const { generateStructuredMinutes, AiUnconfiguredError } = await import('./llm');
    await expect(
      generateStructuredMinutes({
        title: 'Test',
        transcript,
        speakerNames: {},
      }),
    ).rejects.toThrow(AiUnconfiguredError);
  });
});
