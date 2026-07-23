import { z } from 'zod'

import {
  AppSpecSchema,
  ArchitectInputSchema,
  RevisionResultSchema,
  type AppSpec,
  type ArchitectInput,
  type RevisionResult,
} from '@/domain/app-spec'
import {
  PlannerInputSchema,
  ProductPlanSchema,
  type PlannerInput,
  type ProductPlan,
} from '@/domain/product-plan'
import type { AgentApiContract, AgentRequestOptions, AgentResponse } from '@/domain/project'

const AgentEnvelopeSchema = z
  .object({
    data: z.unknown(),
    requestId: z.string().min(1),
    provenance: z.enum(['ai', 'fixture']),
    durationMs: z.number().int().nonnegative(),
  })
  .strict()

const AgentFailureSchema = z
  .object({
    error: z
      .object({
        code: z.string().min(1),
        message: z.string().min(1),
        retryable: z.boolean(),
      })
      .strict(),
  })
  .strict()

export class AgentApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message)
    this.name = 'AgentApiClientError'
  }
}

export class AgentApiClient implements AgentApiContract {
  async plan(input: PlannerInput, options: AgentRequestOptions): Promise<AgentResponse<ProductPlan>> {
    return this.post('/api/agent/plan', PlannerInputSchema.parse(input), ProductPlanSchema, options)
  }

  async buildSpec(input: ArchitectInput, options: AgentRequestOptions): Promise<AgentResponse<AppSpec>> {
    return this.post('/api/agent/build-spec', ArchitectInputSchema.parse(input), AppSpecSchema, options)
  }

  async reviseSpec(input: ArchitectInput, options: AgentRequestOptions): Promise<AgentResponse<RevisionResult>> {
    return this.post('/api/agent/revise-spec', ArchitectInputSchema.parse(input), RevisionResultSchema, options)
  }

  private async post<TInput, TOutput>(
    endpoint: string,
    body: TInput,
    schema: z.ZodType<TOutput>,
    options: AgentRequestOptions,
  ): Promise<AgentResponse<TOutput>> {
    let response: Response
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-FlowForge-Request-Id': options.requestId,
        },
        body: JSON.stringify(body),
        signal: options.signal,
      })
    } catch (error) {
      if (options.signal.aborted) {
        throw new AgentApiClientError('RUN_CANCELLED', '生成已停止。', true)
      }
      throw new AgentApiClientError('SERVICE_UNAVAILABLE', '生成服务暂时不可用。', true)
    }

    const payload = await readJson(response)
    if (!response.ok) {
      const failure = AgentFailureSchema.safeParse(payload)
      if (failure.success) {
        throw new AgentApiClientError(
          failure.data.error.code,
          failure.data.error.message,
          failure.data.error.retryable,
        )
      }
      throw new AgentApiClientError('SERVICE_UNAVAILABLE', '生成服务暂时不可用。', true)
    }

    const envelope = AgentEnvelopeSchema.safeParse(payload)
    if (!envelope.success) {
      throw new AgentApiClientError('AI_INVALID_OUTPUT', '生成服务返回了无效结果。', true)
    }
    const data = schema.safeParse(envelope.data.data)
    if (!data.success) {
      throw new AgentApiClientError('AI_INVALID_OUTPUT', '生成服务返回了不受支持的结构。', true)
    }
    return {
      data: data.data,
      requestId: envelope.data.requestId,
      provenance: envelope.data.provenance,
      durationMs: envelope.data.durationMs,
    }
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown
  } catch {
    return null
  }
}
