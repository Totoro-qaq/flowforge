import { beforeEach, describe, expect, it, vi } from 'vitest'

import { BuildAttemptSchema, type BuildAttempt } from '@/domain/project'

const dbMocks = vi.hoisted(() => ({
  getAllByIndex: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('./db', () => ({
  PersistenceError: class PersistenceError extends Error {
    constructor(
      public readonly code: string,
      message: string,
      public readonly cause?: unknown,
    ) {
      super(message)
    }
  },
  getAllByIndex: dbMocks.getAllByIndex,
  getAllValues: vi.fn(),
  getValue: vi.fn(),
  putValue: vi.fn(),
  withTransaction: dbMocks.withTransaction,
}))

import { ProjectRepository } from './project-repository'

const timestamp = '2026-07-23T12:00:00.000Z'

function makeAttempt(
  id: string,
  startedAt: string,
  projectId = 'project_1',
): BuildAttempt {
  return BuildAttemptSchema.parse({
    id,
    requestId: `request_${id}`,
    projectId,
    kind: 'initial',
    prompt: '生成一个活动报名管理应用',
    inputHash: '0123456789abcdef',
    inputSnapshot: {},
    retryOf: null,
    outputRef: `version_${id}`,
    stage: 'save',
    status: 'completed',
    provenance: 'fixture',
    events: [],
    startedAt,
    finishedAt: timestamp,
  })
}

describe('ProjectRepository.listBuildAttempts', () => {
  beforeEach(() => {
    dbMocks.getAllByIndex.mockReset()
    dbMocks.withTransaction.mockReset()
    dbMocks.withTransaction.mockImplementation(
      async (
        _stores: string[],
        _mode: IDBTransactionMode,
        operation: (stores: { buildAttempts: IDBObjectStore }) => Promise<unknown>,
      ) => operation({ buildAttempts: {} as IDBObjectStore }),
    )
  })

  it('reads the project index in a readonly transaction and returns newest attempts first', async () => {
    const oldest = makeAttempt('attempt_oldest', '2026-07-23T09:00:00.000Z')
    const newest = makeAttempt('attempt_newest', '2026-07-23T11:00:00.000Z')
    const middle = makeAttempt('attempt_middle', '2026-07-23T10:00:00.000Z')
    dbMocks.getAllByIndex.mockResolvedValue([oldest, newest, middle])

    const repository = new ProjectRepository()
    const attempts = await repository.listBuildAttempts('project_1')

    expect(dbMocks.withTransaction).toHaveBeenCalledWith(
      ['buildAttempts'],
      'readonly',
      expect.any(Function),
    )
    expect(dbMocks.getAllByIndex).toHaveBeenCalledWith(
      expect.anything(),
      'projectId',
      'project_1',
    )
    expect(attempts.map((attempt) => attempt.id)).toEqual([
      'attempt_newest',
      'attempt_middle',
      'attempt_oldest',
    ])
  })
})
