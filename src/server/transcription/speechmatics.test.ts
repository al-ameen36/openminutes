import { describe, expect, it } from 'vitest'

import { normaliseSegments } from './speechmatics'

type Result = {
  type?: string
  start_time?: number
  end_time?: number
  is_eos?: boolean
  speaker?: string
  alternatives?: { content?: string; confidence?: number; speaker?: string }[]
}

function word(content: string, speaker?: string, extra: Partial<Result> = {}): Result {
  return {
    type: 'word',
    start_time: 0,
    end_time: 1,
    alternatives: [{ content, confidence: 1, speaker }],
    ...extra,
  }
}

function punct(content: string, extra: Partial<Result> = {}): Result {
  return {
    type: 'punctuation',
    start_time: 1,
    end_time: 1,
    alternatives: [{ content }],
    ...extra,
  }
}

describe('normaliseSegments', () => {
  it("reads the speaker label from the first alternative", () => {
    const out = normaliseSegments([
      word('Hello', 'S1'),
      word('world', 'S2'),
    ])
    expect(out).toHaveLength(2)
    expect(out[0].speaker).toBe('S1')
    expect(out[1].speaker).toBe('S2')
  })

  it('keeps punctuation on the word instead of gluing it to the text', () => {
    const out = normaliseSegments([
      word('Thank'),
      word('you'),
      word('much'),
      punct('.', { is_eos: true }),
    ])
    expect(out).toHaveLength(1)
    expect(out[0].words[2].text).toBe('much')
    expect(out[0].words[2].punctuation).toBe('.')
    expect(out[0].text).toBe('Thank you much.')
  })

  it('splits segments on speaker changes', () => {
    const out = normaliseSegments([
      word('one', 'S1'),
      word('two', 'S1'),
      word('three', 'S2'),
    ])
    expect(out).toHaveLength(2)
    expect(out[0].text).toBe('one two')
    expect(out[1].text).toBe('three')
  })

  it('splits segments at end-of-sentence markers', () => {
    const out = normaliseSegments([
      word('Done'),
      punct('.', { is_eos: true }),
      word('Next'),
    ])
    expect(out).toHaveLength(2)
    expect(out[0].text).toBe('Done.')
    expect(out[1].text).toBe('Next')
  })

  it('never leaks the internal finished marker', () => {
    const out = normaliseSegments([
      word('Only'),
      punct('.', { is_eos: true }),
    ])
    expect(out[0]).not.toHaveProperty('finished')
  })

  it('drops empty results', () => {
    const out = normaliseSegments([])
    expect(out).toEqual([])
  })
})