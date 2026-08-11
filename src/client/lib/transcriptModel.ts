import type { TranscriptSegment, TranscriptWord } from '~/shared/types'

export type Paragraph = {
  id: number
  speaker: string | null
  startMs: number
  endMs: number
  text: string
  words: TranscriptWord[]
}

/** Groups consecutive segments from the same speaker into readable paragraphs. */
export function toParagraphs(segments: TranscriptSegment[]): Paragraph[] {
  const out: Paragraph[] = []
  for (const segment of segments) {
    const words = segment.words ?? wordsFromText(segment.text)
    const last = out[out.length - 1]
    if (last && last.speaker === segment.speaker) {
      last.endMs = segment.endMs
      last.text = `${last.text} ${segment.text}`.replace(/\s+/g, ' ')
      last.words = [...last.words, ...words]
    } else {
      out.push({
        id: out.length,
        speaker: segment.speaker,
        startMs: segment.startMs,
        endMs: segment.endMs,
        text: segment.text,
        words,
      })
    }
  }
  return out
}

/** Fallback for transcripts stored before word-level confidence existed. */
function wordsFromText(text: string): TranscriptWord[] {
  return text.split(/\s+/).map((word) => ({ text: word, confidence: null }))
}
