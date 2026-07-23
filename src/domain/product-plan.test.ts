import { describe, expect, it } from 'vitest'

import { ProductPlanSchema, normalizeOutputLocale } from './product-plan'
import {
  activityRegistrationPlan,
  inventoryPlan,
  taskListPlan,
} from '../test-fixtures'

describe('ProductPlanSchema', () => {
  it('accepts each permitted development fixture', () => {
    for (const plan of [activityRegistrationPlan, taskListPlan, inventoryPlan]) {
      expect(ProductPlanSchema.safeParse(plan).success).toBe(true)
    }
  })

  it('requires the P0 CRUD and search capabilities', () => {
    const missingSearch = {
      ...taskListPlan,
      features: ['create', 'edit', 'delete'] as const,
    }

    const result = ProductPlanSchema.safeParse(missingSearch)

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.message.includes('search'))).toBe(true)
    }
  })

  it('rejects duplicated field keys and unsafe model text', () => {
    const duplicateKey = {
      ...activityRegistrationPlan,
      primaryEntity: {
        ...activityRegistrationPlan.primaryEntity,
        fields: [
          ...activityRegistrationPlan.primaryEntity.fields,
          { ...activityRegistrationPlan.primaryEntity.fields[0] },
        ],
      },
    }
    const unsafeText = { ...activityRegistrationPlan, title: '<script>alert(1)</script>' }

    expect(ProductPlanSchema.safeParse(duplicateKey).success).toBe(false)
    expect(ProductPlanSchema.safeParse(unsafeText).success).toBe(false)
  })

  it('normalizes mixed input locale to the deterministic zh-CN fallback', () => {
    expect(normalizeOutputLocale('en')).toBe('en')
    expect(normalizeOutputLocale('zh-CN')).toBe('zh-CN')
    expect(normalizeOutputLocale('mixed')).toBe('zh-CN')
  })
})
