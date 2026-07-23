import { randomUUID } from 'node:crypto'

import { NextResponse } from 'next/server'
import { z } from 'zod'

import { assertProductionEnvironment, readServerEnvironment } from '@/config/env'

import { ProviderError } from './provider'
import { acquireRateLimit } from './rate-limit'
import { getOrCreateSession, setSessionCookie, type AnonymousSession } from './session'

export const MAX_AGENT_REQUEST_BYTES = 16 * 1024

export class AgentHttpError extends Error {
  constructor(
    public readonly code:
      | 'BAD_REQUEST'
      | 'FORBIDDEN'
      | 'RATE_LIMITED'
      | 'CONCURRENT_REQUEST'
      | 'AI_NOT_CONFIGURED'
      | 'AI_TIMEOUT'
      | 'AI_INVALID_OUTPUT'
      | 'RUN_CANCELLED'
      | 'SERVICE_UNAVAILABLE',
    message: string,
    public readonly status: number,
    public readonly retryable: boolean,
  ) {
    super(message)
    this.name = 'AgentHttpError'
  }
}

export type AgentRouteContext = {
  requestId: string
  session: AnonymousSession
  signal: AbortSignal
}

export type AgentRouteResult<T> = {
  data: T
  provenance: 'ai' | 'fixture'
}

export async function runAgentRoute<TInput, TOutput>(input: {
  request: Request
  schema: z.ZodType<TInput>
  handler: (body: TInput, context: AgentRouteContext) => Promise<AgentRouteResult<TOutput>>
}): Promise<NextResponse> {
  let session: AnonymousSession | null = null

  try {
    const environment = readServerEnvironment()
    if (environment.NODE_ENV === 'production') assertProductionEnvironment()
    assertSameOrigin(input.request)
    const body = input.schema.parse(await readJsonBody(input.request))
    session = getOrCreateSession(input.request)
    const limiter = await acquireRateLimit({ request: input.request, session })

    if (!limiter.allowed) {
      throw new AgentHttpError(
        limiter.reason === 'concurrent' ? 'CONCURRENT_REQUEST' : 'RATE_LIMITED',
        limiter.reason === 'concurrent'
          ? '当前浏览器已有生成任务正在进行。'
          : '生成请求过于频繁，请稍后重试。',
        429,
        true,
      )
    }

    const startedAt = Date.now()
    const requestId = randomUUID()
    try {
      const result = await input.handler(body, {
        requestId,
        session,
        signal: input.request.signal,
      })
      const response = NextResponse.json({
        data: result.data,
        requestId,
        provenance: result.provenance,
        durationMs: Date.now() - startedAt,
      })
      setSessionCookie(response, session)
      return response
    } finally {
      await limiter.release()
    }
  } catch (error) {
    const normalized = normalizeAgentError(error)
    const response = NextResponse.json(
      {
        error: {
          code: normalized.code,
          message: normalized.message,
          retryable: normalized.retryable,
        },
      },
      { status: normalized.status },
    )
    if (session) setSessionCookie(response, session)
    return response
  }
}

async function readJsonBody(request: Request): Promise<unknown> {
  const contentLength = request.headers.get('content-length')
  if (contentLength && Number(contentLength) > MAX_AGENT_REQUEST_BYTES) {
    throw new AgentHttpError('BAD_REQUEST', '请求内容过大。', 413, false)
  }

  const body = await request.text()
  if (new TextEncoder().encode(body).byteLength > MAX_AGENT_REQUEST_BYTES) {
    throw new AgentHttpError('BAD_REQUEST', '请求内容过大。', 413, false)
  }

  try {
    return JSON.parse(body) as unknown
  } catch {
    throw new AgentHttpError('BAD_REQUEST', '请求内容必须是合法 JSON。', 400, false)
  }
}

function assertSameOrigin(request: Request): void {
  const environment = readServerEnvironment()
  const origin = request.headers.get('origin')
  const host = request.headers.get('host')
  const expectedOrigin = environment.APP_ORIGIN ? new URL(environment.APP_ORIGIN).origin : null

  if (environment.NODE_ENV === 'production') {
    if (!expectedOrigin || !origin || origin !== expectedOrigin) {
      throw new AgentHttpError('FORBIDDEN', '当前请求来源不被允许。', 403, false)
    }
    if (!host || host !== new URL(expectedOrigin).host) {
      throw new AgentHttpError('FORBIDDEN', '当前请求主机不被允许。', 403, false)
    }
    return
  }

  if (origin && expectedOrigin && origin !== expectedOrigin) {
    throw new AgentHttpError('FORBIDDEN', '当前请求来源不被允许。', 403, false)
  }
  if (origin && host && new URL(origin).host !== host) {
    throw new AgentHttpError('FORBIDDEN', '当前请求主机不被允许。', 403, false)
  }
}

function normalizeAgentError(error: unknown): AgentHttpError {
  if (error instanceof AgentHttpError) return error

  if (error instanceof ProviderError) {
    const lookup: Record<ProviderError['kind'], AgentHttpError> = {
      'not-configured': new AgentHttpError(
        'AI_NOT_CONFIGURED',
        '当前环境尚未配置 AI 生成服务。',
        503,
        false,
      ),
      'rate-limited': new AgentHttpError(
        'RATE_LIMITED',
        'AI 生成服务繁忙，请稍后重试。',
        429,
        true,
      ),
      timeout: new AgentHttpError('AI_TIMEOUT', 'AI 请求超时，请重试。', 504, true),
      cancelled: new AgentHttpError('RUN_CANCELLED', '生成任务已取消。', 499, true),
      'invalid-output': new AgentHttpError(
        'AI_INVALID_OUTPUT',
        'AI 返回了暂不支持的应用结构，请重试或简化需求。',
        422,
        true,
      ),
      'request-failed': new AgentHttpError(
        'SERVICE_UNAVAILABLE',
        'AI 生成服务暂时不可用，请稍后重试。',
        503,
        true,
      ),
    }
    return lookup[error.kind]
  }

  if (error instanceof z.ZodError) {
    return new AgentHttpError('BAD_REQUEST', '请求结构不合法。', 400, false)
  }

  return new AgentHttpError('SERVICE_UNAVAILABLE', '生成服务暂时不可用。', 503, true)
}
