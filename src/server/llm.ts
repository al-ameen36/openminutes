import { config } from './config'
import { getAiTemplate } from './templates'
import type { Transcript } from '~/shared/types'

/** Raised when the OpenAI-compatible API is not configured. */
export class AiUnconfiguredError extends Error {
  constructor() {
    super('LLM minutes generation is not configured on this server.')
    this.name = 'AiUnconfiguredError'
  }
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
          : (segment.speaker ?? 'speaker')
      return `${name}: ${segment.text}`
    })
    .join('\n')
}

/** Message pair handed to the chat model: the template as system + content. */
export function buildMessages(input: {
  template: string
  title: string
  transcriptText: string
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
  ]
}

/**
 * Generates minutes for a job using the given template and the LLM provider
 * configured via OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL. Falls back to
 * a deterministic structure only if the API key is missing.
 */
export async function generateMinutes(input: {
  templateId: string
  title: string
  transcript: Transcript
  speakerNames: Record<string, string>
}): Promise<{ content: string; model: string } | null> {
  if (!config.openai.apiKey) throw new AiUnconfiguredError()

  const template = getAiTemplate(input.templateId)
  if (!template) return null

  const body = {
    model: config.openai.model,
    temperature: 0.2,
    messages: buildMessages({
      template: template.content,
      title: input.title,
      transcriptText: transcriptToText(input.transcript, input.speakerNames),
    }),
  }

  const base = config.openai.baseUrl.replace(/\/+$/, '')
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.openai.apiKey}`,
    },
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(
      `LLM request failed (${res.status})${detail ? `: ${detail.slice(0, 300)}` : ''}`,
    )
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[]
    model?: string
  }
  const content = data.choices?.[0]?.message?.content
  if (!content) {
    throw new Error('The LLM returned no content for the minutes.')
  }
  return { content, model: data.model ?? config.openai.model }
}