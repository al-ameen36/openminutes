import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildMessages, transcriptToText } from './llm';
import type { Transcript } from '~/shared/types';

const hoisted = vi.hoisted(() => ({
  config: { openai: { apiKey: '', baseUrl: '', model: 'test-model' } },
  createCompletion: vi.fn(),
}));

vi.mock('./config', () => ({ config: hoisted.config }));

vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create: hoisted.createCompletion } };
    static APIError = class extends Error {};
    static APIConnectionError = class extends Error {};
  },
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

describe('generateStructuredMinutes output handling', () => {
  beforeEach(() => {
    hoisted.config.openai.apiKey = 'test-key';
    hoisted.createCompletion.mockReset();
  });

  const generate = async () => {
    const { generateStructuredMinutes } = await import('./llm');
    return generateStructuredMinutes({ title: 'Weekly sync', transcript, speakerNames: {} });
  };

  it('maps a clean JSON response into structured minutes', async () => {
    hoisted.createCompletion.mockResolvedValue({
      model: 'test-model',
      choices: [
        {
          message: {
            content: JSON.stringify({
              date: { text: '2026-01-03' },
              participants: [{ label: 'S1', name: 'Ada' }],
              discussionPoints: [{ text: 'Budget review', speaker: 'S1', quote: 'Morning all.' }],
              decisions: [],
              actionItems: [{ task: 'Draft minutes', owner: 'Ada' }],
              conclusions: [{ text: 'Wrapped on time' }],
            }),
          },
        },
      ],
    });

    const minutes = await generate();
    expect(minutes.date).toEqual({ text: '2026-01-03', certainty: 'exact' });
    expect(minutes.participants).toEqual([{ label: 'S1', name: 'Ada' }]);
    expect(minutes.discussionPoints[0]).toMatchObject({ text: 'Budget review', speaker: 'S1' });
    expect(minutes.actionItems).toEqual([
      {
        id: 'action-0',
        task: 'Draft minutes',
        owner: 'Ada',
        speaker: null,
        refId: null,
      },
    ]);
    expect(minutes.conclusions[0].text).toBe('Wrapped on time');
  });

  it('unwraps fenced or prose-wrapped JSON from the model', async () => {
    hoisted.createCompletion.mockResolvedValue({
      model: 'test-model',
      choices: [
        {
          message: {
            content:
              'Here are the minutes:\n```json\n{"discussionPoints": [{"text": "Kickoff"}]}\n```\nLet me know.',
          },
        },
      ],
    });

    const minutes = await generate();
    expect(minutes.discussionPoints.map((p) => p.text)).toEqual(['Kickoff']);
  });

  it('degrades missing sections and sparse items to empty strings and arrays', async () => {
    hoisted.createCompletion.mockResolvedValue({
      model: 'test-model',
      choices: [
        {
          message: { content: '{"participants": [], "discussionPoints": [{}]}' },
        },
      ],
    });

    const minutes = await generate();
    expect(minutes.decisions).toEqual([]);
    expect(minutes.conclusions).toEqual([]);
    expect(minutes.discussionPoints).toEqual([
      { id: 'point-0', text: '', speaker: null, refId: null },
    ]);
  });

  it('throws the friendly unreadable-result error instead of a SyntaxError', async () => {
    hoisted.createCompletion.mockResolvedValue({
      model: 'test-model',
      choices: [{ message: { content: 'the meeting went well, no json today' } }],
    });

    await expect(generate()).rejects.toThrow(
      'The minutes service returned an unreadable result. Please try again.',
    );
  });

  it('refuses JSON that parses to null or an array', async () => {
    for (const content of ['null', '[1, 2, 3]']) {
      hoisted.createCompletion.mockResolvedValue({
        model: 'test-model',
        choices: [{ message: { content } }],
      });
      await expect(generate()).rejects.toThrow('unreadable result');
    }
  });
});
