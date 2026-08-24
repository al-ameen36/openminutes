import OpenAI from 'openai';

import { config } from './config';
import { getAiTemplate } from './templates';
import type { ActionItem, MeetingMinutes, Point, Transcript } from '~/shared/types';
import { toParagraphs, type Paragraph } from '~/shared/transcriptModel';

export class AiUnconfiguredError extends Error {
  constructor() {
    super('LLM minutes generation is not configured on this server.');
    this.name = 'AiUnconfiguredError';
  }
}

let client: OpenAI | null = null;

export function getOpenAI(): OpenAI {
  if (!config.openai.apiKey) throw new AiUnconfiguredError();
  if (!client) {
    client = new OpenAI({
      apiKey: config.openai.apiKey,
      baseURL: config.openai.baseUrl.replace(/\/+$/, ''),
    });
  }
  return client;
}

/** Normalizes SDK/network errors into a readable message for the 502 response,
 * without exposing internal endpoint URLs or raw provider errors. Logs the
 * original error first so the server operator can see the real failure reason. */
export function toLlmError(err: unknown): Error {
  if (err instanceof OpenAI.APIError) {
    console.error(
      `[llm] OpenAI API error: status=${err.status} code=${err.code} message=${err.message}`,
    );
    return new Error(
      'The minutes service could not complete the request. Please try again in a moment.',
    );
  }
  if (err instanceof OpenAI.APIConnectionError) {
    console.error('[llm] OpenAI connection error:', err.message);
    return new Error(
      'The minutes service could not complete the request. Please try again in a moment.',
    );
  }
  if (err instanceof Error) {
    console.error('[llm] unexpected error:', err.message);
    return err;
  }
  console.error('[llm] unknown error:', err);
  return new Error(
    'The minutes service could not complete the request. Please try again in a moment.',
  );
}

export type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

/** Best-effort extraction of a JSON object from model output: strips code
 * fences and surrounding prose, then parses. Returns null when nothing
 * object-shaped survives — models drift, and a raw SyntaxError here would
 * surface as an opaque 500 after the user already paid credits. */
function extractJsonObject(content: string): Record<string, unknown> | null {
  const cleaned = content
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const jsonText =
    start !== -1 && end !== -1 && end > start ? cleaned.slice(start, end + 1) : cleaned;

  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

interface RawMinutes {
  date?: { text: string; certainty?: 'exact' | 'approximate' } | null;
  participants?: { label: string; name?: string | null }[];
  discussionPoints?: { text?: string; speaker?: string | null; quote?: string }[];
  decisions?: { text?: string; speaker?: string | null; quote?: string }[];
  actionItems?: { task?: string; owner?: string | null; speaker?: string | null; quote?: string }[];
  conclusions?: { text?: string; speaker?: string | null; quote?: string }[];
}

/**
 * Renders a transcript as plain text with resolved speaker labels, e.g.
 * "S1: Good morning…" — the shape the template refers to as the source truth.
 */
export function transcriptToText(
  transcript: Transcript,
  speakerNames: Record<string, string>,
): string {
  return transcript.segments
    .map((segment) => {
      const name =
        segment.speaker && speakerNames[segment.speaker]
          ? speakerNames[segment.speaker]
          : (segment.speaker ?? 'speaker');
      return `${name}: ${segment.text}`;
    })
    .join('\n');
}

/** Message pair handed to the chat model: the template as system + content. */
export function buildMessages(input: {
  template: string;
  title: string;
  transcriptText: string;
}): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content: `You are a professional meeting-minutes secretary. Follow the template below EXACTLY. Preserve its hierarchy, numbering and table structure. Do not invent facts; if the transcript is silent on a field the template asks for, keep a placeholder or leave it blank rather than guessing.\n\n${input.template}`,
    },
    {
      role: 'user',
      content: `Meeting title: ${input.title}\n\nTranscript:\n${input.transcriptText}`,
    },
  ];
}

/**
 * Generates minutes for a job using the given template and the LLM provider
 * configured via OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL. Falls back to
 * a deterministic structure only if the API key is missing.
 */
export async function generateMinutes(input: {
  templateId: string;
  title: string;
  transcript: Transcript;
  speakerNames: Record<string, string>;
}): Promise<{ content: string; model: string } | null> {
  if (!config.openai.apiKey) throw new AiUnconfiguredError();

  const template = getAiTemplate(input.templateId);
  if (!template) return null;

  try {
    const completion = await getOpenAI().chat.completions.create({
      model: config.openai.model,
      temperature: 0.2,
      messages: buildMessages({
        template: template.content,
        title: input.title,
        transcriptText: transcriptToText(input.transcript, input.speakerNames),
      }) as ChatMessage[],
    });
    const content = completion.choices[0]?.message?.content;
    if (!content) {
      throw new Error('The minutes service returned an empty result. Please try again.');
    }
    return { content, model: completion.model ?? config.openai.model };
  } catch (err) {
    throw toLlmError(err);
  }
}

function findParagraphRefId(
  quote: string | undefined,
  text: string | undefined,
  paragraphs: Paragraph[],
): number | null {
  const target = (quote || text || '').toLowerCase().trim();
  if (!target) return null;

  for (const p of paragraphs) {
    if (p.text.toLowerCase().includes(target)) {
      return p.id;
    }
  }

  const targetWords = target.split(/\s+/).filter((w) => w.length > 3);
  if (targetWords.length === 0) return null;

  let bestMatchId: number | null = null;
  let maxScore = 0;

  for (const p of paragraphs) {
    const pText = p.text.toLowerCase();
    let score = 0;
    for (const w of targetWords) {
      if (pText.includes(w)) score++;
    }
    if (score > maxScore && score >= Math.min(2, targetWords.length)) {
      maxScore = score;
      bestMatchId = p.id;
    }
  }

  return bestMatchId;
}

/**
 * Uses LLM to extract structured MeetingMinutes (discussion points, decisions,
 * action items, conclusions, participants, date) from a transcript.
 */
export async function generateStructuredMinutes(input: {
  title: string;
  transcript: Transcript;
  speakerNames: Record<string, string>;
}): Promise<MeetingMinutes> {
  if (!config.openai.apiKey) throw new AiUnconfiguredError();

  const paragraphs = toParagraphs(input.transcript.segments);
  const transcriptText = transcriptToText(input.transcript, input.speakerNames);

  const systemPrompt = `You are an executive meeting secretary. Analyze the transcript below and extract structured meeting minutes.
Identify key discussion points, decisions made, action items (with responsible owner), and overall conclusions.

Return ONLY a valid JSON object matching this structure (no markdown formatting, no code block wrapping):
{
  "date": { "text": "date string if mentioned in meeting", "certainty": "exact" },
  "participants": [
    { "label": "S1", "name": "Name if known" }
  ],
  "discussionPoints": [
    { "text": "Clear summary of point discussed", "speaker": "S1", "quote": "exact phrase from transcript" }
  ],
  "decisions": [
    { "text": "Clear description of decision made", "speaker": "S1", "quote": "exact phrase from transcript" }
  ],
  "actionItems": [
    { "task": "Description of action item task", "owner": "Person name or speaker responsible", "speaker": "S1", "quote": "exact phrase from transcript" }
  ],
  "conclusions": [
    { "text": "Conclusion or wrap-up statement", "speaker": "S1", "quote": "exact phrase from transcript" }
  ]
}`;

  const userPrompt = `Meeting Title: ${input.title}\n\nTranscript:\n${transcriptText}`;

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  let content: string | undefined;
  try {
    const completion = await getOpenAI().chat.completions.create({
      model: config.openai.model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages,
    });
    content = completion.choices[0]?.message?.content ?? undefined;
  } catch (err) {
    // Fallback for providers that don't support the response_format param.
    if (err instanceof OpenAI.APIError && err.status === 400) {
      try {
        const completion = await getOpenAI().chat.completions.create({
          model: config.openai.model,
          temperature: 0.2,
          messages,
        });
        content = completion.choices[0]?.message?.content ?? undefined;
      } catch (fallbackErr) {
        throw toLlmError(fallbackErr);
      }
    } else {
      throw toLlmError(err);
    }
  }

  if (!content) throw new Error('The minutes service returned an empty result. Please try again.');

  const rawParsed = extractJsonObject(content);
  if (!rawParsed) {
    console.error('[llm] structured minutes: model returned unparseable output');
    throw new Error('The minutes service returned an unreadable result. Please try again.');
  }

  const minutes = rawParsed as RawMinutes;

  const discussionPoints: Point[] = (minutes.discussionPoints ?? []).map((item, i) => ({
    id: `point-${i}`,
    text: item.text ?? '',
    speaker: item.speaker ?? null,
    refId: findParagraphRefId(item.quote, item.text, paragraphs),
  }));

  const decisions: Point[] = (minutes.decisions ?? []).map((item, i) => ({
    id: `dec-${i}`,
    text: item.text ?? '',
    speaker: item.speaker ?? null,
    refId: findParagraphRefId(item.quote, item.text, paragraphs),
  }));

  const actionItems: ActionItem[] = (minutes.actionItems ?? []).map((item, i) => ({
    id: `action-${i}`,
    task: item.task ?? '',
    owner: item.owner ?? null,
    speaker: item.speaker ?? null,
    refId: findParagraphRefId(item.quote, item.task, paragraphs),
  }));

  const conclusions: Point[] = (minutes.conclusions ?? []).map((item, i) => ({
    id: `conc-${i}`,
    text: item.text ?? '',
    speaker: item.speaker ?? null,
    refId: findParagraphRefId(item.quote, item.text, paragraphs),
  }));

  const participants = (minutes.participants ?? []).map((p) => ({
    label: p.label || 'S1',
    name: p.name ?? null,
  }));

  return {
    title: input.title,
    date: minutes.date
      ? {
          text: minutes.date.text ?? '',
          certainty: minutes.date.certainty ?? 'exact',
        }
      : null,
    durationMs: input.transcript.durationMs,
    language: input.transcript.language,
    participants,
    discussionPoints,
    decisions,
    actionItems,
    conclusions,
  };
}
