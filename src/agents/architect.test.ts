import { describe, expect, it } from 'vitest'

import { decideMigration, diffAppSpecs } from './architect'
import { activityRegistrationSpec } from '@/test-fixtures'

describe('Architect deterministic migration policy', () => {
  it('rejects a destructive field removal in P0', () => {
    const next = {
      ...activityRegistrationSpec,
      entity: {
        ...activityRegistrationSpec.entity,
        fields: activityRegistrationSpec.entity.fields.filter((field) => field.id !== 'phone'),
      },
      view: {
        ...activityRegistrationSpec.view,
        visibleFieldIds: activityRegistrationSpec.view.visibleFieldIds.filter((id) => id !== 'phone'),
      },
    }

    expect(decideMigration(activityRegistrationSpec, next)).toMatchObject({ kind: 'rejected' })
  })

  it('accepts a new field with a deterministic default', () => {
    const next = {
      ...activityRegistrationSpec,
      entity: {
        ...activityRegistrationSpec.entity,
        fields: [
          ...activityRegistrationSpec.entity.fields,
          { id: 'checked_in', label: '已签到', type: 'boolean' as const, required: true, defaultValue: false },
        ],
      },
      view: {
        ...activityRegistrationSpec.view,
        visibleFieldIds: [...activityRegistrationSpec.view.visibleFieldIds, 'checked_in'],
      },
    }

    expect(decideMigration(activityRegistrationSpec, next)).toEqual({
      kind: 'safe',
      defaults: { checked_in: false },
    })
    expect(diffAppSpecs(activityRegistrationSpec, next).addedFields).toEqual(['checked_in'])
  })
})
