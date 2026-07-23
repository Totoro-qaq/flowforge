import { describe, expect, it } from 'vitest'

import { assertProductionEnvironment, readServerEnvironment } from './env'

describe('production environment validation', () => {
  it('supports automatic, disabled, and enabled provider thinking modes', () => {
    expect(readServerEnvironment({ NODE_ENV: 'development' }).AI_THINKING_MODE).toBe('auto')
    expect(
      readServerEnvironment({ NODE_ENV: 'development', AI_THINKING_MODE: 'disabled' })
        .AI_THINKING_MODE,
    ).toBe('disabled')
    expect(
      readServerEnvironment({ NODE_ENV: 'development', AI_THINKING_MODE: 'enabled' })
        .AI_THINKING_MODE,
    ).toBe('enabled')
  })

  it('refuses an incomplete or fixture-enabled production configuration', () => {
    expect(() => assertProductionEnvironment({ NODE_ENV: 'production', AI_FIXTURE_MODE: 'true' })).toThrow(
      'Production environment validation failed',
    )
  })

  it('accepts a fully configured shared-rate-limit environment', () => {
    expect(
      assertProductionEnvironment({
        NODE_ENV: 'production',
        AI_API_KEY: 'test-provider-key',
        AI_MODEL: 'test-model',
        APP_ORIGIN: 'https://demo.example.com',
        SESSION_SIGNING_SECRET: 'a-very-long-test-only-session-signing-secret',
        RATE_LIMIT_BACKEND: 'redis',
        RATE_LIMIT_STORE_URL: 'https://rate-limit.example.com',
        RATE_LIMIT_STORE_TOKEN: 'test-token',
      }).RATE_LIMIT_BACKEND,
    ).toBe('redis')
  })
})
