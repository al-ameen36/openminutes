import type { Paragraph } from '~/client/lib/transcriptModel'
import { toParagraphs } from '~/client/lib/transcriptModel'
import { formatMs, languageLabel } from '~/client/lib/format'
import type {
  ActionItem,
  MeetingMinutes,
  Point,
  SpeakerInfo,
} from './types'

const MONTHS =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'

const DATE_RE = new RegExp(
  `(?:(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:,\\s*)?\\s+)?(?:${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\b\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}\\b`,
  'gi',
)

const APPROX_DATE_RE = /\b(next week|this week|next month|this month|tomorrow|yesterday|today)\b/i

const NAME_PREFIX_RE = /\b(?:i'?m|i am|my name is|this is|it'?s)\s+/gi

function findNamesIn(text: string): string[] {
  const names: string[] = []
  for (const m of text.matchAll(NAME_PREFIX_RE)) {
    const rest = text.slice((m.index ?? 0) + m[0].length)
    const name = rest.match(/^\p{Lu}\p{Ll}{1,20}(?:\s+\p{Lu}\p{Ll}{1,20})?/u)
    if (name) names.push(name[0])
  }
  return names
}

const DECISION_RE =
  /\b(decided(?: on| to)?|have decided|agreed(?: to)?|approved|voted (?:to|for)|settled on|settled with|going with|we'?ll go with|confirmed (?:that|we)|we will proceed|committed to|concluded (?:that|to))\b/i

const ACTION_RE =
  /\b(?:i'?ll|we'?ll|i will|we will|i'?m going to|we'?re going to|i am going to|we are going to|we should|i should|\p{Lu}\p{Ll}{1,20}(?:\s+\p{Lu}\p{Ll}{1,20})?\s+(?:will|to|should|can)\s)\b/u

const CONCLUSION_RE =
  /\b(in summary|to summarize|to sum up|summing up|wrapping up|to wrap up|bottom line|so overall|overall,|in short|to recap|to recap,|as a recap)\b/i

const FILLER_RE =
  /^(thanks|great|perfect|okay|ok|got it|alright|awesome|sure|yeah|right|welcome|good|fine|sounds good|agreed|no problem|no worries|absolutely)[.!]*$/i

const SOCIAL_RE =
  /\b(my name is|i'?m|this is|welcome|thanks|thank you|hello|hi |hey|good morning|good afternoon|everyone)\b/i

const OWNER_STOP = new Set([
  'And', 'But', 'So', 'Then', 'Also', 'If', 'We', 'You', 'He', 'She',
  'They', 'It', 'That', 'The', 'This', 'However', 'Meanwhile', 'Finally',
  'First', 'Second', 'Next', 'Now', 'Later', 'Once',
])

const TOPIC_WORDS = [
  'discuss', 'question', 'issue', 'problem', 'concern', 'plan', 'planning',
  'timeline', 'schedule', 'budget', 'cost', 'pricing', 'launch', 'release',
  'ship', 'roadmap', 'phase', 'milestone', 'deadline', 'customer', 'client',
  'user', 'feedback', 'review', 'decision', 'need', 'needs', 'option',
  'options', 'proposal', 'proposed', 'approach', 'risk', 'next', 'goal',
  'target', 'metric', 'design', 'update', 'progress', 'blocked', 'blocker',
  'assign', 'follow up', 'follow-up',
]

type Sentence = {
  text: string
  speaker: string | null
  paraId: number
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

function sentencesFrom(paragraphs: Paragraph[]): Sentence[] {
  const out: Sentence[] = []
  for (const p of paragraphs) {
    for (const s of splitSentences(p.text)) {
      out.push({ text: s, speaker: p.speaker, paraId: p.id })
    }
  }
  return out
}

function detectNames(paragraphs: Paragraph[]): Map<string, string> {
  const names = new Map<string, string>()
  for (const p of paragraphs) {
    if (!p.speaker) continue
    if (names.has(p.speaker)) continue
    const found = findNamesIn(p.text)
    if (found.length > 0) names.set(p.speaker, found[0])
  }
  return names
}

function detectParticipants(
  paragraphs: Paragraph[],
  names: Map<string, string>,
): SpeakerInfo[] {
  const seen = new Set<string>()
  const out: SpeakerInfo[] = []
  for (const p of paragraphs) {
    if (!p.speaker || seen.has(p.speaker)) continue
    seen.add(p.speaker)
    out.push({ label: p.speaker, name: names.get(p.speaker) ?? null })
  }
  return out
}

function detectDate(text: string): MeetingMinutes['date'] {
  const m = text.match(DATE_RE)
  if (m) return { text: m[0], certainty: 'exact' }
  const approx = text.match(APPROX_DATE_RE)
  if (approx) return { text: approx[1], certainty: 'approximate' }
  return null
}

function speakerName(speaker: string | null, names: Map<string, string>): string | null {
  if (!speaker) return null
  return names.get(speaker) ?? null
}

function ownerFor(
  sentence: string,
  speaker: string | null,
  names: Map<string, string>,
): string | null {
  const m = sentence.match(
    /\b(\p{Lu}\p{Ll}{1,20}(?:\s+\p{Lu}\p{Ll}{1,20})?)\s+(?:will|to|should|can)\s+/u,
  )
  if (m && !OWNER_STOP.has(m[1])) return m[1]
  return speakerName(speaker, names)
}

function wordCount(text: string): number {
  return text.split(/\s+/).length
}

function pick(
  sentences: Sentence[],
  test: (sentence: string) => boolean,
): Sentence[] {
  return sentences.filter((s) => wordCount(s.text) >= 5 && test(s.text))
}

function topDiscussionPoints(
  sentences: Sentence[],
  used: Set<string>,
): Point[] {
  const scored = sentences
    .map((s) => {
      const lower = s.text.toLowerCase()
      let score = 0
      for (const word of TOPIC_WORDS) {
        if (lower.includes(word)) score += 2
      }
      if (s.text.trim().endsWith('?')) score += 1
      const wc = wordCount(s.text)
      if (wc >= 8 && wc <= 30) score += 1
      return { s, score }
    })
    .filter(
      ({ s, score }) =>
        score > 0 &&
        !FILLER_RE.test(s.text.trim()) &&
        !SOCIAL_RE.test(s.text) &&
        wordCount(s.text) >= 5,
    )
    .sort((a, b) => b.score - a.score)

  const result: Point[] = []
  const seen = new Set<string>()
  const pushIfNew = (text: string, s: Sentence) => {
    const key = text.toLowerCase().replace(/[^a-z0-9]/g, '')
    if (seen.has(key) || used.has(key) || result.length >= 4) return
    seen.add(key)
    result.push({
      id: `point-${result.length}`,
      text: s.text,
      speaker: s.speaker,
      refId: s.paraId,
    })
  }

  for (const { s } of scored) pushIfNew(s.text, s)

  // Fall back to the most substantial remaining sentences if keyword
  // scoring found too little, so quiet meetings still surface content.
  if (result.length < 2) {
    const fallback = sentences
      .filter(
        (s) =>
          wordCount(s.text) >= 8 &&
          !FILLER_RE.test(s.text.trim()) &&
          !SOCIAL_RE.test(s.text),
      )
      .sort((a, b) => wordCount(b.text) - wordCount(a.text))
    for (const s of fallback) {
      if (result.length >= 4) break
      pushIfNew(s.text, s)
    }
  }
  return result
}

function toPoints(sentences: Sentence[]): Point[] {
  return sentences.map((s, i) => ({
    id: `p-${i}`,
    text: s.text,
    speaker: s.speaker,
    refId: s.paraId,
  }))
}

export function buildMinutes(
  transcript: {
    segments: { startMs: number; endMs: number; speaker: string | null; text: string }[]
    durationMs: number | null
    language: string | null
  },
  title: string,
): MeetingMinutes {
  const paragraphs = toParagraphs(transcript.segments)
  const sentences = sentencesFrom(paragraphs)
  const names = detectNames(paragraphs)
  const participants = detectParticipants(paragraphs, names)
  const full = paragraphs.map((p) => p.text).join(' ')

  const decisions = toPoints(
    pick(sentences, (s) => DECISION_RE.test(s) && !CONCLUSION_RE.test(s)),
  )
  const conclusions = toPoints(pick(sentences, (s) => CONCLUSION_RE.test(s)))
  const actions = pick(
    sentences,
    (s) =>
      ACTION_RE.test(s) &&
      !DECISION_RE.test(s) &&
      !CONCLUSION_RE.test(s),
  ).map<ActionItem>(
    (s, i) => ({
      id: `action-${i}`,
      task: s.text,
      owner: ownerFor(s.text, s.speaker, names),
      speaker: s.speaker,
      refId: s.paraId,
    }),
  )

  const used = new Set<string>()
  for (const s of [...decisions, ...conclusions]) {
    used.add(s.text.toLowerCase().replace(/[^a-z0-9]/g, ''))
  }
  for (const a of actions) {
    used.add(a.task.toLowerCase().replace(/[^a-z0-9]/g, ''))
  }
  const discussionPoints = topDiscussionPoints(sentences, used)

  const overview: string[] = []
  if (transcript.durationMs != null)
    overview.push(`${formatMs(transcript.durationMs)} of audio`)
  if (participants.length > 0)
    overview.push(
      participants.length === 1
        ? 'One speaker'
        : `${participants.length} speakers`,
    )
  const lang = languageLabel(transcript.language)
  if (lang) overview.push(`Transcribed in ${lang}`)
  if (
    discussionPoints.length === 0 &&
    decisions.length === 0 &&
    actions.length === 0
  ) {
    overview.push(
      'No discussion points, decisions or action items could be reliably identified in this recording.',
    )
  }

  return {
    title,
    date: detectDate(full),
    durationMs: transcript.durationMs,
    language: transcript.language,
    participants,
    overview,
    discussionPoints,
    decisions,
    actionItems: actions,
    conclusions,
    generatedWith: 'heuristic-extractor-v1',
  }
}
