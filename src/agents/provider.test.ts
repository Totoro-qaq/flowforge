import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import {
  PROVIDER_OPERATION_TIMEOUT_MS,
  PROVIDER_TIMEOUT_MS,
  ProviderError,
  requestStructuredJson,
  requestWithSingleSchemaRepair,
} from './provider'

function configureProvider(input: {
  baseUrl: string
  model: string
  thinkingMode?: 'auto' | 'disabled' | 'enabled'
}) {
  vi.stubEnv('AI_API_KEY', 'test-provider-key')
  vi.stubEnv('AI_BASE_URL', input.baseUrl)
  vi.stubEnv('AI_MODEL', input.model)
  vi.stubEnv('AI_THINKING_MODE', input.thinkingMode ?? 'auto')
  vi.stubEnv('AI_FIXTURE_MODE', 'false')
}

function successfulProviderResponse(content = '{"ok":true}') {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  )
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('OpenAI-compatible provider adapter', () => {
  it('disables thinking for GLM-5 models on the BigModel endpoint', async () => {
    configureProvider({
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-5.2',
    })
    const fetchMock = vi.fn().mockResolvedValue(successfulProviderResponse())
    vi.stubGlobal('fetch', fetchMock)

    await requestStructuredJson({
      system: 'system contract',
      user: '{"prompt":"test"}',
      signal: new AbortController().signal,
      maxTokens: 1_400,
    })

    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(url).toBe('https://open.bigmodel.cn/api/paas/v4/chat/completions')
    expect(body).toMatchObject({
      model: 'glm-5.2',
      max_tokens: 1_400,
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
    })
  })

  it('does not send a provider-specific thinking field to other services', async () => {
    configureProvider({
      baseUrl: 'https://api.openai.com/v1/',
      model: 'gpt-test',
    })
    const fetchMock = vi.fn().mockResolvedValue(successfulProviderResponse())
    vi.stubGlobal('fetch', fetchMock)

    await requestStructuredJson({
      system: 'system contract',
      user: '{"prompt":"test"}',
      signal: new AbortController().signal,
      maxTokens: 900,
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(body).not.toHaveProperty('thinking')
  })

  it('allows GLM-5 thinking to be enabled explicitly', async () => {
    configureProvider({
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-5.2',
      thinkingMode: 'enabled',
    })
    const fetchMock = vi.fn().mockResolvedValue(successfulProviderResponse())
    vi.stubGlobal('fetch', fetchMock)

    await requestStructuredJson({
      system: 'system contract',
      user: '{"prompt":"test"}',
      signal: new AbortController().signal,
      maxTokens: 1_400,
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(body).toMatchObject({ thinking: { type: 'enabled' } })
  })

  it('aborts a stalled provider request at the configured timeout', async () => {
    vi.useFakeTimers()
    configureProvider({
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-5.2',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'))
          })
        })
      }),
    )

    const pending = requestStructuredJson({
      system: 'system contract',
      user: '{"prompt":"test"}',
      signal: new AbortController().signal,
      maxTokens: 900,
    })
    const assertion = expect(pending).rejects.toEqual(
      expect.objectContaining<Partial<ProviderError>>({ kind: 'timeout' }),
    )

    await vi.advanceTimersByTimeAsync(PROVIDER_TIMEOUT_MS)
    await assertion
  })

  it('shares one deadline across the initial response and schema repair', async () => {
    vi.useFakeTimers()
    configureProvider({
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-5.2',
    })
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            setTimeout(() => resolve(successfulProviderResponse('{"value":"wrong"}')), 30_000)
          }),
      )
      .mockImplementationOnce((_url: string, init: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'))
          })
        })
      })
    vi.stubGlobal('fetch', fetchMock)

    const pending = requestWithSingleSchemaRepair({
      system: 'system contract',
      user: '{"prompt":"test"}',
      schema: z.object({ value: z.number() }),
      signal: new AbortController().signal,
      maxTokens: 900,
    })
    const assertion = expect(pending).rejects.toEqual(
      expect.objectContaining<Partial<ProviderError>>({ kind: 'timeout' }),
    )

    await vi.advanceTimersByTimeAsync(PROVIDER_OPERATION_TIMEOUT_MS)
    await assertion
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
