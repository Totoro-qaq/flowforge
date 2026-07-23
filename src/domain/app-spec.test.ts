import { describe, expect, it } from 'vitest'

import { AppSpecSchema, BuildArtifactSchema, VerificationResultSchema } from './app-spec'
import {
  activityRegistrationSpec,
  duplicateFieldIdSpec,
  inventorySpec,
  kanbanViewSpec,
  scriptInjectionSpec,
  taskListSpec,
  tooManyFieldsSpec,
} from '../test-fixtures'

describe('AppSpecSchema', () => {
  it('accepts the three permitted development fixtures', () => {
    for (const spec of [activityRegistrationSpec, taskListSpec, inventorySpec]) {
      expect(AppSpecSchema.safeParse(spec).success).toBe(true)
    }
  })

  it('rejects P0-invalid views, duplicated fields, excess fields, and script text', () => {
    for (const invalidSpec of [
      tooManyFieldsSpec,
      duplicateFieldIdSpec,
      kanbanViewSpec,
      scriptInjectionSpec,
    ]) {
      expect(AppSpecSchema.safeParse(invalidSpec).success).toBe(false)
    }
  })

  it('requires filter to have a selectable or boolean field', () => {
    const noFilterableField = {
      ...activityRegistrationSpec,
      entity: {
        ...activityRegistrationSpec.entity,
        fields: activityRegistrationSpec.entity.fields.map((field) =>
          field.id === 'participation_status'
            ? { id: 'participation_status', label: '参与状态', type: 'text', required: true }
            : field,
        ),
      },
      view: {
        ...activityRegistrationSpec.view,
        statusFieldId: undefined,
      },
      features: ['create', 'edit', 'delete', 'search', 'filter'],
      stats: [{ id: 'registration_total', label: '报名总数', operation: 'count' }],
    }

    expect(AppSpecSchema.safeParse(noFilterableField).success).toBe(false)
  })
})

describe('artifact and verifier contracts', () => {
  it('requires stable and unique inspect node IDs', () => {
    const artifact = {
      html: '<!doctype html><html><body>demo</body></html>',
      sizeBytes: 48,
      specHash: '1234567890abcdef',
      buildWarnings: [],
      nodeManifest: [
        { nodeId: 'app_root', role: 'application', label: '报名管理' },
        { nodeId: 'app_root', role: 'heading', label: '报名管理' },
      ],
    }

    expect(BuildArtifactSchema.safeParse(artifact).success).toBe(false)
  })

  it('does not permit a passing result with a failed check', () => {
    expect(
      VerificationResultSchema.safeParse({
        passed: true,
        checks: [{ id: 'artifact_schema', passed: false, message: 'schema failed' }],
      }).success,
    ).toBe(false)
  })
})
