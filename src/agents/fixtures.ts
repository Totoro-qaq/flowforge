import type { AppSpec, RevisionResult } from '@/domain/app-spec'
import type { ProductPlan } from '@/domain/product-plan'
import {
  activityRegistrationFixture,
  inventoryFixture,
  taskListFixture,
} from '@/test-fixtures'

const fixtures = [activityRegistrationFixture, taskListFixture, inventoryFixture] as const

export type SupportedFixture = (typeof fixtures)[number]

/**
 * Fixture mode exists solely for deterministic local demos and automated tests.
 * It deliberately matches the complete known prompt; it never pretends to
 * generate an answer for arbitrary user input.
 */
export function getFixtureForPrompt(prompt: string): SupportedFixture | null {
  const normalized = normalizePrompt(prompt)
  return fixtures.find((fixture) => normalizePrompt(fixture.prompt) === normalized) ?? null
}

export function getFixtureForPlan(plan: ProductPlan): SupportedFixture | null {
  const signature = planSignature(plan)
  return fixtures.find((fixture) => planSignature(fixture.plan) === signature) ?? null
}

export function createFixtureRevision(spec: AppSpec): RevisionResult | null {
  // There is intentionally no fixture revision path. A revision must either
  // use a real provider or be added as a fully reviewed deterministic fixture.
  void spec
  return null
}

function normalizePrompt(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

function planSignature(plan: ProductPlan): string {
  const { themeIntent: _themeIntent, ...semanticPlan } = plan
  return JSON.stringify(semanticPlan)
}
