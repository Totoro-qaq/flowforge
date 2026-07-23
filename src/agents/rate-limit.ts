import { createHash, randomUUID } from 'node:crypto'

import { readServerEnvironment } from '@/config/env'

import type { AnonymousSession } from './session'

type RateLimitInput = {
  request: Request
  session: AnonymousSession
}

type RateLimitResult = {
  allowed: boolean
  reason?: 'quota' | 'concurrent'
  release: () => Promise<void>
}

type MemoryBucket = {
  count: number
  resetAt: number
  inFlight: boolean
}

const memoryBuckets = new Map<string, MemoryBucket>()
/** Must outlive the 60-second Agent Route budget when a function is terminated. */
export const REDIS_CONCURRENCY_LEASE_SECONDS = 65

/**
 * Development may use a process-local limiter. Production only accepts the
 * shared REST (Upstash-compatible) backend validated by config/env.ts.
 */
export async function acquireRateLimit(input: RateLimitInput): Promise<RateLimitResult> {
  const environment = readServerEnvironment()
  const key = rateLimitKey(input.request, input.session)
  if (environment.RATE_LIMIT_BACKEND === 'redis') {
    return acquireRedisRateLimit(key)
  }
  if (environment.NODE_ENV === 'production') {
    return { allowed: false, reason: 'quota', release: async () => undefined }
  }
  return acquireMemoryRateLimit(key)
}

function acquireMemoryRateLimit(key: string): RateLimitResult {
  const environment = readServerEnvironment()
  const now = Date.now()
  const windowMs = environment.RATE_LIMIT_WINDOW_SECONDS * 1_000
  const existing = memoryBuckets.get(key)
  const bucket = !existing || existing.resetAt <= now
    ? { count: 0, resetAt: now + windowMs, inFlight: false }
    : existing

  if (bucket.inFlight) {
    return { allowed: false, reason: 'concurrent', release: async () => undefined }
  }
  if (bucket.count >= environment.RATE_LIMIT_MAX) {
    return { allowed: false, reason: 'quota', release: async () => undefined }
  }

  bucket.count += 1
  bucket.inFlight = true
  memoryBuckets.set(key, bucket)
  return {
    allowed: true,
    release: async () => {
      const current = memoryBuckets.get(key)
      if (current) current.inFlight = false
    },
  }
}

async function acquireRedisRateLimit(key: string): Promise<RateLimitResult> {
  const environment = readServerEnvironment()
  if (!environment.RATE_LIMIT_STORE_URL || !environment.RATE_LIMIT_STORE_TOKEN) {
    return { allowed: false, reason: 'quota', release: async () => undefined }
  }

  const requestKey = `flowforge:requests:${key}`
  const concurrencyKey = `flowforge:concurrent:${key}`
  const lease = randomUUID()
  const lock = await redisCommand([
    'SET',
    concurrencyKey,
    lease,
    'NX',
    'EX',
    String(REDIS_CONCURRENCY_LEASE_SECONDS),
  ])
  if (lock !== 'OK') {
    return { allowed: false, reason: 'concurrent', release: async () => undefined }
  }

  try {
    const [incrementResult] = await redisPipeline([
      ['INCR', requestKey],
      ['EXPIRE', requestKey, String(environment.RATE_LIMIT_WINDOW_SECONDS), 'NX'],
    ])
    const count = Number(incrementResult)
    if (!Number.isFinite(count) || count > environment.RATE_LIMIT_MAX) {
      await redisCommand(['DEL', concurrencyKey])
      return { allowed: false, reason: 'quota', release: async () => undefined }
    }
  } catch {
    await redisCommand(['DEL', concurrencyKey]).catch(() => undefined)
    return { allowed: false, reason: 'quota', release: async () => undefined }
  }

  return {
    allowed: true,
    release: async () => {
      const owner = await redisCommand(['GET', concurrencyKey]).catch(() => null)
      if (owner === lease) await redisCommand(['DEL', concurrencyKey]).catch(() => undefined)
    },
  }
}

async function redisCommand(command: string[]): Promise<unknown> {
  const [result] = await redisPipeline([command])
  return result
}

async function redisPipeline(commands: string[][]): Promise<unknown[]> {
  const environment = readServerEnvironment()
  const response = await fetch(`${environment.RATE_LIMIT_STORE_URL?.replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${environment.RATE_LIMIT_STORE_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Rate limit store unavailable.')
  const payload = (await response.json()) as Array<{ result?: unknown; error?: string }>
  if (!Array.isArray(payload) || payload.some((item) => item.error)) {
    throw new Error('Rate limit store returned an invalid response.')
  }
  return payload.map((item) => item.result)
}

function rateLimitKey(request: Request, session: AnonymousSession): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const ip = forwarded || request.headers.get('x-real-ip') || 'unknown'
  return createHash('sha256').update(`${session.id}:${ip}`).digest('hex')
}
