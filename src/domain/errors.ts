import { z } from 'zod'

/** Ordered so terminals and the coordinator can render stages consistently. */
export const BuildStageSchema = z.enum([
  'planner',
  'architect',
  'app_compiler',
  'artifact_verifier',
  'preview_handshake',
  'save',
])

export type BuildStage = z.infer<typeof BuildStageSchema>

export const ErrorStageSchema = z.union([BuildStageSchema, z.literal('repository')])

export type ErrorStage = z.infer<typeof ErrorStageSchema>

export const BuildErrorCodeSchema = z.enum([
  'AI_NOT_CONFIGURED',
  'AI_RATE_LIMITED',
  'AI_TIMEOUT',
  'AI_INVALID_OUTPUT',
  'PLAN_VALIDATION_FAILED',
  'SPEC_VALIDATION_FAILED',
  'BUILD_FAILED',
  'VERIFY_FAILED',
  'PREVIEW_TIMEOUT',
  'PREVIEW_RUNTIME_ERROR',
  'RUN_CANCELLED',
  'STORAGE_UNAVAILABLE',
  'STORAGE_QUOTA_EXCEEDED',
  'PROJECT_DATA_CORRUPTED',
])

export type BuildErrorCode = z.infer<typeof BuildErrorCodeSchema>

export const BuildErrorSchema = z
  .object({
    code: BuildErrorCodeSchema,
    stage: ErrorStageSchema,
    message: z.string().trim().min(1).max(500),
    retryable: z.boolean(),
  })
  .strict()

export type BuildError = z.infer<typeof BuildErrorSchema>

/**
 * A single, deliberately small source of truth for errors surfaced to users.
 * Provider-specific exception bodies must be normalized before entering this
 * contract, so secrets and implementation details never cross the boundary.
 */
export const BuildErrorDefaults: Readonly<
  Record<BuildErrorCode, Pick<BuildError, 'stage' | 'retryable'>>
> = {
  AI_NOT_CONFIGURED: { stage: 'planner', retryable: false },
  AI_RATE_LIMITED: { stage: 'planner', retryable: true },
  AI_TIMEOUT: { stage: 'planner', retryable: true },
  AI_INVALID_OUTPUT: { stage: 'planner', retryable: true },
  PLAN_VALIDATION_FAILED: { stage: 'planner', retryable: true },
  SPEC_VALIDATION_FAILED: { stage: 'architect', retryable: true },
  BUILD_FAILED: { stage: 'app_compiler', retryable: true },
  VERIFY_FAILED: { stage: 'artifact_verifier', retryable: true },
  PREVIEW_TIMEOUT: { stage: 'preview_handshake', retryable: true },
  PREVIEW_RUNTIME_ERROR: { stage: 'preview_handshake', retryable: true },
  RUN_CANCELLED: { stage: 'planner', retryable: true },
  STORAGE_UNAVAILABLE: { stage: 'repository', retryable: true },
  STORAGE_QUOTA_EXCEEDED: { stage: 'repository', retryable: false },
  PROJECT_DATA_CORRUPTED: { stage: 'repository', retryable: false },
}

export function createBuildError(
  code: BuildErrorCode,
  message: string,
  overrides: Partial<Pick<BuildError, 'stage' | 'retryable'>> = {},
): BuildError {
  const fallback = BuildErrorDefaults[code]

  return BuildErrorSchema.parse({
    code,
    message,
    stage: overrides.stage ?? fallback.stage,
    retryable: overrides.retryable ?? fallback.retryable,
  })
}
