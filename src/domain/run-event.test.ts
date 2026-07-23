import { describe, expect, it } from 'vitest'

import { RunEventSchema, isTerminalRunEvent } from './run-event'

const timestamp = '2026-07-23T12:00:00.000Z'

describe('RunEventSchema', () => {
  it('requires a normalized error code for a failed event', () => {
    const event = {
      id: 'event_1',
      attemptId: 'attempt_1',
      stage: 'architect',
      status: 'failed',
      summary: '结构化输出无效。',
      createdAt: timestamp,
    }

    expect(RunEventSchema.safeParse(event).success).toBe(false)
    expect(
      RunEventSchema.safeParse({ ...event, errorCode: 'AI_INVALID_OUTPUT' }).success,
    ).toBe(true)
  })

  it('distinguishes started from terminal events', () => {
    expect(isTerminalRunEvent({ status: 'started' })).toBe(false)
    expect(isTerminalRunEvent({ status: 'cancelled' })).toBe(true)
  })
})
