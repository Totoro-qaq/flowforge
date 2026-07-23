import { z } from 'zod'

import { BuildErrorCodeSchema, type BuildError, type BuildStage } from './errors'
import { createSafeTextSchema } from './product-plan'
import { IsoDateTimeSchema, type RunEvent } from './run-event'

export const IssueSourceSchema = z.enum([
  'agent',
  'compiler',
  'verifier',
  'preview',
  'runtime',
  'repository',
])

export type IssueSource = z.infer<typeof IssueSourceSchema>

export const IssueSeveritySchema = z.enum(['info', 'warning', 'error'])
export type IssueSeverity = z.infer<typeof IssueSeveritySchema>

export const IssueReportSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    attemptId: z.string().trim().min(1).max(128),
    source: IssueSourceSchema,
    severity: IssueSeveritySchema,
    title: createSafeTextSchema(80),
    message: createSafeTextSchema(500),
    errorCode: BuildErrorCodeSchema.optional(),
    retryable: z.boolean(),
    createdAt: IsoDateTimeSchema,
  })
  .strict()

export type IssueReport = z.infer<typeof IssueReportSchema>

export function issueSourceForStage(stage: BuildStage | 'repository'): IssueSource {
  switch (stage) {
    case 'planner':
    case 'architect':
      return 'agent'
    case 'app_compiler':
      return 'compiler'
    case 'artifact_verifier':
      return 'verifier'
    case 'preview_handshake':
      return 'preview'
    case 'save':
    case 'repository':
      return 'repository'
  }
}

export function createIssueFromBuildError(input: {
  id: string
  attemptId: string
  error: BuildError
  createdAt: string
  source?: IssueSource
}): IssueReport {
  return IssueReportSchema.parse({
    id: input.id,
    attemptId: input.attemptId,
    source: input.source ?? issueSourceForStage(input.error.stage),
    severity: 'error',
    title: input.error.code,
    message: input.error.message,
    errorCode: input.error.code,
    retryable: input.error.retryable,
    createdAt: input.createdAt,
  })
}

/** Converts real coordinator events into a read-only Issue Report timeline row. */
export function createIssueFromRunEvent(input: {
  id: string
  event: RunEvent
}): IssueReport {
  const severity: IssueSeverity = input.event.status === 'failed' ? 'error' : 'info'
  const retryable = input.event.status === 'failed' || input.event.status === 'cancelled'

  return IssueReportSchema.parse({
    id: input.id,
    attemptId: input.event.attemptId,
    source: issueSourceForStage(input.event.stage),
    severity,
    title: input.event.stage,
    message: input.event.summary,
    errorCode: input.event.errorCode,
    retryable,
    createdAt: input.event.createdAt,
  })
}
