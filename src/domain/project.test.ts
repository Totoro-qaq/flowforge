import { describe, expect, it } from 'vitest'

import {
  BuildAttemptSchema,
  ProjectSchema,
  assertProjectPhaseTransition,
  canTransitionProjectPhase,
} from './project'
import { activityRegistrationPlan } from '../test-fixtures'

const timestamp = '2026-07-23T12:00:00.000Z'

describe('project lifecycle contracts', () => {
  it('accepts a project that is actively building with a locked attempt', () => {
    const project = {
      id: 'project_1',
      title: '活动报名管理',
      initialPrompt: '生成一个活动报名管理工具。',
      deliveryMode: 'full-ai',
      phase: 'building',
      draftPlan: activityRegistrationPlan,
      approvedPlan: activityRegistrationPlan,
      activeAttemptId: 'attempt_1',
      currentVersionId: null,
      lastSuccessfulVersionId: null,
      lastError: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    }

    expect(ProjectSchema.safeParse(project).success).toBe(true)
  })

  it('requires an active attempt for cancellable execution phases', () => {
    const project = {
      id: 'project_1',
      title: '活动报名管理',
      initialPrompt: '生成一个活动报名管理工具。',
      deliveryMode: 'full-ai',
      phase: 'cancelling',
      draftPlan: activityRegistrationPlan,
      approvedPlan: activityRegistrationPlan,
      activeAttemptId: null,
      currentVersionId: null,
      lastSuccessfulVersionId: null,
      lastError: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    }

    expect(ProjectSchema.safeParse(project).success).toBe(false)
  })

  it('allows running -> cancelling -> cancelled and interruption recovery paths', () => {
    expect(canTransitionProjectPhase('building', 'cancelling')).toBe(true)
    expect(canTransitionProjectPhase('cancelling', 'cancelled')).toBe(true)
    expect(canTransitionProjectPhase('interrupted', 'retrying')).toBe(true)
    expect(canTransitionProjectPhase('ready', 'cancelled')).toBe(false)
    expect(() => assertProjectPhaseTransition('ready', 'cancelled')).toThrow('非法项目状态迁移')
  })

  it('requires finishedAt after cancellation and preserves all audit fields', () => {
    const cancelledAttempt = {
      id: 'attempt_1',
      requestId: 'request_1',
      projectId: 'project_1',
      kind: 'initial',
      prompt: '生成一个活动报名管理工具。',
      inputHash: '1234567890abcdef',
      inputSnapshot: { prompt: '生成一个活动报名管理工具。' },
      retryOf: null,
      outputRef: null,
      stage: 'planner',
      status: 'cancelled',
      provenance: 'fixture',
      events: [
        {
          id: 'event_1',
          attemptId: 'attempt_1',
          stage: 'planner',
          status: 'cancelled',
          summary: '用户已停止生成。',
          createdAt: timestamp,
        },
      ],
      startedAt: timestamp,
      finishedAt: timestamp,
    }

    expect(BuildAttemptSchema.safeParse(cancelledAttempt).success).toBe(true)
    expect(BuildAttemptSchema.safeParse({ ...cancelledAttempt, finishedAt: undefined }).success).toBe(false)
  })
})
