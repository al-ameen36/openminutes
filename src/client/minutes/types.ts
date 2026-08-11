export type SpeakerInfo = {
  label: string
  name: string | null
}

export type Point = {
  id: string
  text: string
  speaker: string | null
  /** Paragraph id in the transcript this point was drawn from, if any. */
  refId: number | null
}

export type ActionItem = {
  id: string
  task: string
  owner: string | null
  speaker: string | null
  refId: number | null
}

export type MeetingMinutes = {
  title: string
  date: { text: string; certainty: 'exact' | 'approximate' } | null
  durationMs: number | null
  language: string | null
  participants: SpeakerInfo[]
  overview: string[]
  discussionPoints: Point[]
  decisions: Point[]
  actionItems: ActionItem[]
  conclusions: Point[]
  generatedWith: string
}

export interface MinutesService {
  readonly id: string
  generate(
    transcript: {
      segments: { startMs: number; endMs: number; speaker: string | null; text: string }[]
      durationMs: number | null
      language: string | null
    },
    options: { title: string },
  ): Promise<MeetingMinutes>
}
