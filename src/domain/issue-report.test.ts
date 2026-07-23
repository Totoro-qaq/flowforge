import { describe, expect, it } from 'vitest'

import { createIssueFromBuildError, createIssueFromRunEvent, issueSourceForStage } from './issue-report'
import { createBuildError } from './errors'

const timestamp = '2026-07-23T12:00:00.000Z'

describe('Issue Report contracts', () => {
  it('maps a normalized build error into a retryable diagnostic', () => {
    const error = createBuildError('AI_TIMEOUT', '模型请求超时。', { stage: 'architect' })
    const issue = createIssueFromBuildError({
      id: 'issue_1',
      attemptId: 'attempt_1',
      error,
      createdAt: timestamp,
    })

    expect(issue.source).toBe('agent')
    expect(issue.severity).toBe('error')
    expect(issue.retryable).toBe(true)
  })

  it('keeps coordinator events as evidence instead of claiming an AI repair', () => {
    const issue = createIssueFromRunEvent({
      id: 'issue_2',
      event: {
        id: 'event_1',
        attemptId: 'attempt_1',
        stage: 'artifact_verifier',
        status: 'failed',
        summary: '静态校验未通过。',
        errorCode: 'VERIFY_FAILED',
        createdAt: timestamp,
      },
    })

    expect(issue.source).toBe('verifier')
    expect(issue.errorCode).toBe('VERIFY_FAILED')
    expect(issue.retryable).toBe(true)
    expect(issueSourceForStage('preview_handshake')).toBe('preview')
  })
})
