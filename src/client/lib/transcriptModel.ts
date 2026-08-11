import type { TranscriptSegment, TranscriptWord } from '~/shared/types'

/**
 * A pause longer than this splits a paragraph, so each paragraph carries
 * its own timestamp instead of one speaker's whole turn collapsing to 0:00.
 */
const GAP_BREAK_MS = 1500

/** A word as displayed, remembering which segment it came from so edits
 * can be written back to the underlying transcript. */
export type ParagraphWord = TranscriptWord & {
  segmentIndex: number
  wordIndex: number
}

export type Paragraph = {
  id: number
  speaker: string | null
  startMs: number
  endMs: number
  text: string
  words: ParagraphWord[]
}

/** Groups consecutive segments from the same speaker into readable paragraphs. */
export function toParagraphs(segments: TranscriptSegment[]): Paragraph[] {
  const out: Paragraph[] = []
  segments.forEach((segment, si) => {
    const words = (segment.words ?? wordsFromText(segment.text)).map(
      (word, wi) => ({ ...word, segmentIndex: si, wordIndex: wi }),
    )
    const last = out[out.length - 1]
    const gap = last ? segment.startMs - last.endMs : 0
    if (last && last.speaker === segment.speaker && gap < GAP_BREAK_MS) {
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
  })
  return out
}

/** Fallback for transcripts stored before word-level confidence existed. */
function wordsFromText(text: string): TranscriptWord[] {
  return text.split(/\s+/).map((word) => ({ text: word, confidence: null }))
}
