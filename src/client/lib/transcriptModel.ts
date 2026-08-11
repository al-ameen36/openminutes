import type { TranscriptSegment } from '~/shared/types'

export type Paragraph = {
  id: number
  speaker: string | null
  startMs: number
  endMs: number
  text: string
}

/** Groups consecutive segments from the same speaker into readable paragraphs. */
export function toParagraphs(segments: TranscriptSegment[]): Paragraph[] {
  const out: Paragraph[] = []
  for (const segment of segments) {
    const last = out[out.length - 1]
    if (last && last.speaker === segment.speaker) {
      last.endMs = segment.endMs
      last.text = `${last.text} ${segment.text}`.replace(/\s+/g, ' ')
    } else {
      out.push({
        id: out.length,
        speaker: segment.speaker,
        startMs: segment.startMs,
        endMs: segment.endMs,
        text: segment.text,
      })
    }
  }
  return out
}

export function fullText(paragraphs: Paragraph[]): string {
  return paragraphs.map((p) => p.text).join(' ')
}
