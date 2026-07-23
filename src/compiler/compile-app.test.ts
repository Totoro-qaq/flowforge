import { describe, expect, it } from 'vitest'

import {
  activityRegistrationSpec,
  inventorySpec,
  taskListSpec,
} from '@/test-fixtures'

import { compileApp } from './compile-app'
import { safeJsonForHtml, stableHash } from './safe-serialize'
import { getRuntimeClientSource } from './runtime-client'
import { verifyArtifact } from './verifier'

describe('trusted App Compiler', () => {
  it('compiles valid fixtures into distinct, verifiable embedded artifacts', () => {
    const activityArtifact = compileApp(activityRegistrationSpec)
    const inventoryArtifact = compileApp(inventorySpec)
    const taskArtifact = compileApp(taskListSpec)

    for (const [spec, artifact] of [
      [activityRegistrationSpec, activityArtifact],
      [inventorySpec, inventoryArtifact],
      [taskListSpec, taskArtifact],
    ] as const) {
      const verification = verifyArtifact(spec, artifact)
      expect(verification.passed).toBe(true)
      expect(verification.checks.every((check) => check.passed)).toBe(true)
      expect(artifact.html).toContain("default-src 'none'")
      expect(artifact.html).toContain('data-node-id="app-root"')
      expect(artifact.html).toContain('miniapp:ready')
      expect(artifact.html).not.toMatch(/<script\b[^>]*\bsrc=/i)
      expect(artifact.html).not.toMatch(/<iframe\b/i)
    }

    expect(activityArtifact.html).not.toBe(inventoryArtifact.html)
    expect(inventoryArtifact.html).not.toBe(taskArtifact.html)
    expect(activityArtifact.html).toContain('参与状态')
    expect(inventoryArtifact.html).toContain('库存物品')
    expect(taskArtifact.html).toContain('优先级')
  })

  it('is deterministic for an identical AppSpec, including stable node ids', () => {
    const first = compileApp(activityRegistrationSpec)
    const second = compileApp(activityRegistrationSpec)

    expect(first.html).toBe(second.html)
    expect(first.specHash).toBe(second.specHash)
    expect(first.nodeManifest).toEqual(second.nodeManifest)
    expect(first.specHash.length).toBeGreaterThanOrEqual(16)
    expect(first.nodeManifest.map((entry) => entry.nodeId)).toContain('field-participation_status')
    expect(first.nodeManifest.map((entry) => entry.nodeId)).toContain('filter-participation_status')
  })

  it('can compile the P1 standalone adapter without introducing external resources', () => {
    const artifact = compileApp(inventorySpec, {
      target: 'standalone',
      storageKey: 'exported-inventory-v1',
    })

    expect(artifact.html).toContain('"target":"standalone"')
    expect(artifact.html).toContain('exported-inventory-v1')
    expect(artifact.html).toContain('localStorage')
    expect(verifyArtifact(inventorySpec, artifact).passed).toBe(true)
  })

  it('serializes hostile text as data instead of markup or executable source', () => {
    const hostileText = '</script><img src=x onerror=alert(1)>'
    const serialized = safeJsonForHtml({ hostileText })
    const artifact = compileApp({
      ...taskListSpec,
      title: hostileText,
      description: hostileText,
    })

    expect(serialized).not.toContain('<')
    expect(JSON.parse(serialized)).toEqual({ hostileText })
    expect(artifact.html).not.toContain('</script><img')
    expect(artifact.html).toContain('&lt;/script&gt;&lt;img')
    expect(artifact.html).not.toMatch(/\beval\s*\(|\bnew\s+Function\s*\(/i)
  })

  it('reports a real static verification failure for a tampered artifact', () => {
    const artifact = compileApp(taskListSpec)
    const tampered = {
      ...artifact,
      html: artifact.html.replace('miniapp:ready', 'miniapp:not-ready'),
    }

    const verification = verifyArtifact(taskListSpec, tampered)
    expect(verification.passed).toBe(false)
    expect(verification.checks.find((check) => check.id === 'runtime_bridge')?.passed).toBe(false)
  })
})

describe('trusted runtime source', () => {
  it('contains the required bridge messages and no network client', () => {
    const source = getRuntimeClientSource()

    expect(source).toContain('miniapp:init')
    expect(source).toContain('miniapp:result')
    expect(source).toContain('miniapp:element-selected')
    expect(source).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource/)
  })

  it('uses a content-sensitive stable hash', () => {
    expect(stableHash(taskListSpec)).toBe(stableHash(taskListSpec))
    expect(stableHash(taskListSpec)).not.toBe(stableHash(inventorySpec))
  })
})
