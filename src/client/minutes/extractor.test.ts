import { describe, expect, it } from 'vitest'

import { buildMinutes } from './extractor'
import type { TranscriptSegment } from '~/shared/types'

function segment(
  startMs: number,
  endMs: number,
  speaker: string | null,
  text: string,
): TranscriptSegment {
  return {
    startMs,
    endMs,
    speaker,
    text,
    words: text.split(/\s+/).map((t) => ({ text: t, confidence: 1 })),
  }
}

describe('buildMinutes', () => {
  it('extracts decisions and action items with owners', () => {
    const minutes = buildMinutes(
      {
        segments: [
          segment(0, 2000, 'S1', 'We decided to approve the budget for the new office.'),
          segment(
            2200,
            5000,
            'S1',
            'Sarah will send the report to the client by Friday.',
          ),
        ],
        durationMs: 5000,
        language: 'en',
      },
      'Standup',
    )

    expect(minutes.decisions.length).toBeGreaterThan(0)
    expect(minutes.decisions[0].text).toMatch(/approve the budget/)
    expect(minutes.actionItems.length).toBeGreaterThan(0)
    expect(minutes.actionItems[0].owner).toBe('Sarah')
    expect(minutes.participants).toHaveLength(1)
    expect(minutes.language).toBe('en')
  })

  it('returns an empty-but-valid result for contentless audio', () => {
    const minutes = buildMinutes(
      {
        segments: [segment(0, 1000, null, 'Okay.')],
        durationMs: 1000,
        language: null,
      },
      'Quiet call',
    )
    expect(minutes.decisions).toEqual([])
    expect(minutes.actionItems).toEqual([])
    expect(minutes.overview.some((line) => line.includes('No discussion'))).toBe(true)
  })
})