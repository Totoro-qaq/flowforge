import { z } from 'zod'

import { readServerEnvironment } from '@/config/env'

/** Leaves ten seconds for request handling inside the client coordinator budget. */
export const PROVIDER_TIMEOUT_MS = 45_000
/** Shared budget for the initial response plus one optional schema repair. */
export const PROVIDER_OPERATION_TIMEOUT_MS = 50_000
const MAX_PROVIDER_OUTPUT_CHARS = 60_000

export class ProviderError extends Error {
  constructor(
    public readonly kind:
      | 'not-configured'
      | 'rate-limited'
      | 'timeout'
      | 'cancelled'
      | 'invalid-output'
      | 'request-failed',
    message: string,
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}

export type StructuredProviderRequest = {
  system: string
  user: string
  signal: AbortSignal
  maxTokens: number
}

type ProviderPayload = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>
    }
  }>
  error?: { message?: string; code?: string }
}

/**
 * Minimal OpenAI-compatible Chat Completions adapter. The application owns all
 * schemas; this adapter returns JSON only and never exposes provider bodies to
 * the client.
 */
export async function requestStructuredJson(
  request: StructuredProviderRequest,
): Promise<unknown> {
  const environment = readServerEnvironment()

  if (!environment.AI_API_KEY || !environment.AI_MODEL) {
    throw new ProviderError('not-configured', 'The AI provider has not been configured.')
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort('provider-timeout'), PROVIDER_TIMEOUT_MS)
  const onAbort = () => controller.abort(request.signal.reason ?? 'request-cancelled')
  if (request.signal.aborted) onAbort()
  else request.signal.addEventListener('abort', onAbort, { once: true })

  try {
    const response = await fetch(resolveChatCompletionsUrl(environment.AI_BASE_URL), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${environment.AI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: environment.AI_MODEL,
        temperature: 0.2,
        max_tokens: request.maxTokens,
        response_format: { type: 'json_object' },
        ...resolveThinkingPayload({
          baseUrl: environment.AI_BASE_URL,
          model: environment.AI_MODEL,
          mode: environment.AI_THINKING_MODE,
        }),
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
      }),
      signal: controller.signal,
    })

    if (response.status === 429) {
      throw new ProviderError('rate-limited', 'The AI provider is temporarily rate limited.')
    }

    if (!response.ok) {
      throw new ProviderError('request-failed', 'The AI provider request failed.')
    }

    const payload = (await response.json()) as ProviderPayload
    const content = extractMessageContent(payload)
    if (!content || content.length > MAX_PROVIDER_OUTPUT_CHARS) {
      throw new ProviderError('invalid-output', 'The AI provider returned an invalid response.')
    }

    return parseJsonObject(content)
  } catch (error) {
    if (error instanceof ProviderError) throw error

    if (request.signal.aborted) {
      throw new ProviderError('cancelled', 'The AI request was cancelled.')
    }

    if (controller.signal.aborted) {
      throw new ProviderError('timeout', 'The AI request timed out.')
    }

    throw new ProviderError('request-failed', 'The AI provider request failed.')
  } finally {
    clearTimeout(timeout)
    request.signal.removeEventListener('abort', onAbort)
  }
}

/** A single repair retry is permitted when a model emitted malformed JSON/schema. */
export async function requestWithSingleSchemaRepair<T>(input: {
  system: string
  user: string
  schema: z.ZodType<T>
  signal: AbortSignal
  maxTokens: number
}): Promise<T> {
  const operationController = new AbortController()
  let operationTimedOut = false
  const timeout = setTimeout(() => {
    operationTimedOut = true
    operationController.abort('provider-operation-timeout')
  }, PROVIDER_OPERATION_TIMEOUT_MS)
  const onAbort = () => operationController.abort(input.signal.reason ?? 'request-cancelled')
  if (input.signal.aborted) onAbort()
  else input.signal.addEventListener('abort', onAbort, { once: true })

  try {
    const first = await requestStructuredJson({
      ...input,
      signal: operationController.signal,
    })
    const firstParsed = input.schema.safeParse(first)
    if (firstParsed.success) return firstParsed.data

    const repairUser = [
      'Your previous response did not satisfy the requested JSON schema.',
      'Return one complete replacement JSON object only. Do not include markdown or commentary.',
      `Validation summary: ${summarizeZodIssues(firstParsed.error.issues)}`,
      `Previous JSON: ${JSON.stringify(first).slice(0, 12_000)}`,
    ].join('\n')

    const repaired = await requestStructuredJson({
      system: input.system,
      user: repairUser,
      signal: operationController.signal,
      maxTokens: input.maxTokens,
    })
    const repairedParsed = input.schema.safeParse(repaired)
    if (repairedParsed.success) return repairedParsed.data

    throw new ProviderError('invalid-output', 'The AI provider returned an invalid structured response.')
  } catch (error) {
    if (
      operationTimedOut &&
      error instanceof ProviderError &&
      error.kind === 'cancelled'
    ) {
      throw new ProviderError('timeout', 'The AI provider operation timed out.')
    }
    throw error
  } finally {
    clearTimeout(timeout)
    input.signal.removeEventListener('abort', onAbort)
  }
}

function resolveThinkingPayload(input: {
  baseUrl: string | undefined
  model: string
  mode: 'auto' | 'disabled' | 'enabled'
}): { thinking?: { type: 'disabled' | 'enabled' } } {
  if (!/^glm-5(?:[.-]|$)/i.test(input.model.trim())) return {}

  try {
    const hostname = new URL(input.baseUrl ?? '').hostname.toLowerCase()
    if (hostname !== 'bigmodel.cn' && !hostname.endsWith('.bigmodel.cn')) return {}
    return {
      thinking: {
        type: input.mode === 'enabled' ? 'enabled' : 'disabled',
      },
    }
  } catch {
    return {}
  }
}

function resolveChatCompletionsUrl(baseUrl?: string): string {
  const fallback = 'https://api.openai.com/v1'
  const normalized = (baseUrl ?? fallback).replace(/\/+$/, '')
  return normalized.endsWith('/chat/completions')
    ? normalized
    : `${normalized}/chat/completions`
}

function extractMessageContent(payload: ProviderPayload): string | null {
  const content = payload.choices?.[0]?.message?.content
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('')
      .trim()
  }
  return null
}

function parseJsonObject(content: string): unknown {
  const normalized = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')

  try {
    return JSON.parse(normalized) as unknown
  } catch {
    throw new ProviderError('invalid-output', 'The AI provider did not return valid JSON.')
  }
}

function summarizeZodIssues(issues: z.core.$ZodIssue[]): string {
  return issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
    .join('; ')
}
