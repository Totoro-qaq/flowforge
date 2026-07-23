import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

import type { NextResponse } from 'next/server'

import { readServerEnvironment } from '@/config/env'

const COOKIE_NAME = 'flowforge_session'
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30

export type AnonymousSession = {
  id: string
  expiresAt: number
  token: string
}

export function getOrCreateSession(request: Request): AnonymousSession {
  const token = readCookie(request.headers.get('cookie'), COOKIE_NAME)
  const verified = token ? verifyToken(token) : null
  return verified ?? createSession()
}

export function setSessionCookie(response: NextResponse, session: AnonymousSession): void {
  response.cookies.set({
    name: COOKIE_NAME,
    value: session.token,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.max(0, Math.floor((session.expiresAt - Date.now()) / 1000)),
  })
}

function createSession(): AnonymousSession {
  const id = randomUUID()
  const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1_000
  const payload = `${id}.${expiresAt}`
  const token = `${payload}.${sign(payload)}`
  return { id, expiresAt, token }
}

function verifyToken(token: string): AnonymousSession | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [id, expiresAtRaw, signature] = parts
  const expiresAt = Number(expiresAtRaw)
  if (!isValidSessionId(id) || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null

  const payload = `${id}.${expiresAtRaw}`
  const expected = sign(payload)
  if (!safeEqual(signature, expected)) return null
  return { id, expiresAt, token }
}

function sign(payload: string): string {
  return createHmac('sha256', getSigningSecret()).update(payload).digest('base64url')
}

function getSigningSecret(): string {
  const environment = readServerEnvironment()
  if (environment.SESSION_SIGNING_SECRET) return environment.SESSION_SIGNING_SECRET
  if (environment.NODE_ENV !== 'production') return 'development-only-flowforge-session-secret-do-not-deploy'
  throw new Error('SESSION_SIGNING_SECRET is required in production.')
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null
  for (const item of header.split(';')) {
    const [rawName, ...rawValue] = item.trim().split('=')
    if (rawName === name) return rawValue.join('=') || null
  }
  return null
}

function isValidSessionId(value: string): boolean {
  return /^[a-f0-9-]{36}$/i.test(value)
}
