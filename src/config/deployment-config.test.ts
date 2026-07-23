import { describe, expect, it } from 'vitest'

import vercelConfig from '../../vercel.json'
import { maxDuration as buildSpecMaxDuration } from '../../app/api/agent/build-spec/route'
import { maxDuration as planMaxDuration } from '../../app/api/agent/plan/route'
import { maxDuration as reviseSpecMaxDuration } from '../../app/api/agent/revise-spec/route'
import {
  PROVIDER_OPERATION_TIMEOUT_MS,
  PROVIDER_TIMEOUT_MS,
} from '../agents/provider'
import { REDIS_CONCURRENCY_LEASE_SECONDS } from '../agents/rate-limit'
import { MAX_COORDINATOR_PROCESSING_MS } from '../domain/run-event'

describe('production deployment configuration', () => {
  it('fails Vercel builds before Next.js compilation when production config is invalid', () => {
    expect(vercelConfig.buildCommand).toBe(
      'npm run validate:production-env && npm run build',
    )
  })

  it('keeps every agent route within the same function duration budget', () => {
    expect(planMaxDuration).toBe(60)
    expect(buildSpecMaxDuration).toBe(planMaxDuration)
    expect(reviseSpecMaxDuration).toBe(planMaxDuration)
    expect(PROVIDER_TIMEOUT_MS).toBeLessThan(MAX_COORDINATOR_PROCESSING_MS)
    expect(PROVIDER_OPERATION_TIMEOUT_MS).toBeLessThan(MAX_COORDINATOR_PROCESSING_MS)
    expect(MAX_COORDINATOR_PROCESSING_MS).toBeLessThan(planMaxDuration * 1_000)
    expect(REDIS_CONCURRENCY_LEASE_SECONDS).toBeGreaterThan(planMaxDuration)
  })
})
