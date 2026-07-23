import { z } from 'zod'

import { BuildErrorCodeSchema, BuildStageSchema } from './errors'

/** The combined synchronous pipeline budget; plan approval time is excluded. */
export const MAX_COORDINATOR_PROCESSING_MS = 55_000

export const RunEventStatusSchema = z.enum([
  'started',
  'completed',
  'failed',
  'cancelled',
  'interrupted',
])

export type RunEventStatus = z.infer<typeof RunEventStatusSchema>

export const IsoDateTimeSchema = z
  .string()
  .datetime({ offset: true })

export const RunEventSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    attemptId: z.string().trim().min(1).max(128),
    stage: BuildStageSchema,
    status: RunEventStatusSchema,
    summary: z.string().trim().min(1).max(500),
    durationMs: z.number().int().nonnegative().max(MAX_COORDINATOR_PROCESSING_MS).optional(),
    errorCode: BuildErrorCodeSchema.optional(),
    createdAt: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((event, context) => {
    if (event.status === 'failed' && !event.errorCode) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['errorCode'],
        message: '失败事件必须带归一化错误码。',
      })
    }

    if (event.status !== 'failed' && event.errorCode) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['errorCode'],
        message: '只有失败事件可以带错误码。',
      })
    }
  })

export type RunEvent = z.infer<typeof RunEventSchema>

export function isTerminalRunEvent(event: Pick<RunEvent, 'status'>): boolean {
  return event.status !== 'started'
}
