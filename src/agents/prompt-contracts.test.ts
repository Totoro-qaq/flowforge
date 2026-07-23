import { describe, expect, it } from 'vitest'

import { architectSystemPrompt } from './architect'
import { plannerSystemPrompt } from './planner'
import {
  APP_SPEC_JSON_SCHEMA,
  APP_SPEC_OUTPUT_CONTRACT,
  PRODUCT_PLAN_JSON_SCHEMA,
  PRODUCT_PLAN_OUTPUT_CONTRACT,
} from './prompt-contracts'

type JsonSchema = {
  additionalProperties?: boolean
  required?: string[]
  properties?: Record<string, JsonSchema>
  items?: JsonSchema
  maxItems?: number
}

describe('agent output contracts', () => {
  it('derives the ProductPlan contract from the authoritative Zod schema', () => {
    const schema = JSON.parse(PRODUCT_PLAN_JSON_SCHEMA) as JsonSchema

    expect(schema.additionalProperties).toBe(false)
    expect(schema.required).toEqual(
      expect.arrayContaining([
        'schemaVersion',
        'title',
        'primaryEntity',
        'preferredView',
        'features',
        'themeIntent',
      ]),
    )
    expect(
      schema.properties?.primaryEntity?.properties?.fields?.maxItems,
    ).toBe(6)
    expect(PRODUCT_PLAN_OUTPUT_CONTRACT).toContain(PRODUCT_PLAN_JSON_SCHEMA)
    expect(plannerSystemPrompt()).toContain(PRODUCT_PLAN_JSON_SCHEMA)
  })

  it('derives the AppSpec contract and injects it into initial and revision prompts', () => {
    const schema = JSON.parse(APP_SPEC_JSON_SCHEMA) as JsonSchema

    expect(schema.additionalProperties).toBe(false)
    expect(schema.required).toEqual(
      expect.arrayContaining([
        'schemaVersion',
        'title',
        'locale',
        'entity',
        'view',
        'features',
        'stats',
        'copy',
        'themeIntent',
      ]),
    )
    expect(schema.properties?.entity?.properties?.fields?.maxItems).toBe(6)
    expect(APP_SPEC_OUTPUT_CONTRACT).toContain(APP_SPEC_JSON_SCHEMA)
    expect(architectSystemPrompt(false)).toContain(APP_SPEC_JSON_SCHEMA)
    expect(architectSystemPrompt(true)).toContain(APP_SPEC_JSON_SCHEMA)
    expect(architectSystemPrompt(true)).toContain('do not remove fields or change field types')
  })
})
