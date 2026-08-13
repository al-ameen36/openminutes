import type { TranscriptSegment, TranscriptWord } from '~/shared/types';

/**
 * A pause longer than this splits a paragraph, so each paragraph carries
 * its own timestamp instead of one speaker's whole turn collapsing to 0:00.
 */
const GAP_BREAK_MS = 1500;

/**
 * A same-speaker paragraph longer than this is cut at sentence boundaries,
 * so one speaker's long turn stays readable as several smaller paragraphs.
 */
const MAX_PARAGRAPH_WORDS = 120;

/**
 * A sentence end only starts a new paragraph once the running paragraph has
 * grown past this many words, keeping short sentences grouped together.
 */
const MIN_PARAGRAPH_WORDS = 40;

/** A word as displayed, remembering which segment it came from so edits
 * can be written back to the underlying transcript. */
export type ParagraphWord = TranscriptWord & {
  segmentIndex: number;
  wordIndex: number;
};

export type Paragraph = {
  id: number;
  speaker: string | null;
  startMs: number;
  endMs: number;
  text: string;
  words: ParagraphWord[];
};

/** Joins word text with its trailing punctuation, matching displayed text. */
function wordsToText(words: ParagraphWord[]): string {
  return words.map((w) => w.text + (w.punctuation ?? '')).join(' ');
}

/** Groups consecutive segments from the same speaker into readable paragraphs. */
export function toParagraphs(segments: TranscriptSegment[]): Paragraph[] {
  const merged: Paragraph[] = [];
  segments.forEach((segment, si) => {
    const words = (segment.words ?? wordsFromText(segment.text)).map((word, wi) => ({
      ...word,
      segmentIndex: si,
      wordIndex: wi,
    }));
    const last = merged[merged.length - 1];
    const gap = last ? segment.startMs - last.endMs : 0;
    if (last && last.speaker === segment.speaker && gap < GAP_BREAK_MS) {
      last.endMs = segment.endMs;
      last.text = `${last.text} ${segment.text}`.replace(/\s+/g, ' ');
      last.words = [...last.words, ...words];
    } else {
      merged.push({
        id: merged.length,
        speaker: segment.speaker,
        startMs: segment.startMs,
        endMs: segment.endMs,
        text: segment.text,
        words,
      });
    }
  });
  return merged
    .flatMap((paragraph) => splitLongParagraph(paragraph, segments))
    .map((paragraph, i) => ({ ...paragraph, id: i }));
}

/** Cuts a single long speech at sentence boundaries into several paragraphs. */
function splitLongParagraph(paragraph: Paragraph, segments: TranscriptSegment[]): Paragraph[] {
  const { words } = paragraph;
  if (words.length <= MAX_PARAGRAPH_WORDS) return [paragraph];

  const chunks: ParagraphWord[][] = [];
  let chunk: ParagraphWord[] = [];
  let sentenceEndAt = -1;

  const flush = (cutAt: number) => {
    chunks.push(chunk.slice(0, cutAt + 1));
    chunk = chunk.slice(cutAt + 1);
    sentenceEndAt = -1;
  };

  words.forEach((word) => {
    chunk.push(word);
    if (isSentenceEnd(word.text)) {
      sentenceEndAt = chunk.length - 1;
      if (chunk.length >= MIN_PARAGRAPH_WORDS) flush(chunk.length - 1);
    } else if (chunk.length >= MAX_PARAGRAPH_WORDS) {
      flush(sentenceEndAt >= 0 ? sentenceEndAt : chunk.length - 1);
    }
  });
  if (chunk.length > 0) chunks.push(chunk);

  return chunks.map((part) => ({
    id: 0,
    speaker: paragraph.speaker,
    startMs: segments[part[0].segmentIndex].startMs,
    endMs: segments[part[part.length - 1].segmentIndex].endMs,
    text: wordsToText(part),
    words: part,
  }));
}

function isSentenceEnd(text: string): boolean {
  return /[.!?]$/.test(text);
}

/** Fallback for transcripts stored before word-level confidence existed. */
function wordsFromText(text: string): TranscriptWord[] {
  return text.split(/\s+/).map((word) => ({
    text: word,
    confidence: null,
    punctuation: null,
  }));
}
