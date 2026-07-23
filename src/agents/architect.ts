import {
  AppSpecSchema,
  ArchitectInputSchema,
  RevisionResultSchema,
  type AppSpec,
  type ArchitectInput,
  type ChangeSet,
  type MigrationDecision,
  type RevisionResult,
} from '@/domain/app-spec'
import { createSafeTextSchema } from '@/domain/product-plan'

import { getFixtureForPlan } from './fixtures'
import { APP_SPEC_OUTPUT_CONTRACT } from './prompt-contracts'
import { ProviderError, requestWithSingleSchemaRepair } from './provider'

export type ArchitectResult<T> = {
  data: T
  provenance: 'ai' | 'fixture'
}

export async function generateAppSpec(
  input: ArchitectInput,
  signal: AbortSignal,
): Promise<ArchitectResult<AppSpec>> {
  const parsed = ArchitectInputSchema.parse(input)
  if (isRevision(parsed)) {
    throw new ProviderError('invalid-output', 'A revision input must use reviseAppSpec.')
  }

  if (process.env.NODE_ENV !== 'production' && process.env.AI_FIXTURE_MODE === 'true') {
    const fixture = getFixtureForPlan(parsed.approvedPlan)
    if (!fixture) {
      throw new ProviderError('not-configured', 'Fixture mode only supports reviewed local demo plans.')
    }
    return {
      data: AppSpecSchema.parse({
        ...fixture.spec,
        themeIntent: parsed.approvedPlan.themeIntent,
      }),
      provenance: 'fixture',
    }
  }

  const data = await requestWithSingleSchemaRepair({
    system: architectSystemPrompt(false),
    user: JSON.stringify(parsed),
    schema: AppSpecSchema,
    signal,
    maxTokens: 1_800,
  })
  return { data, provenance: 'ai' }
}

export async function reviseAppSpec(
  input: ArchitectInput,
  signal: AbortSignal,
): Promise<ArchitectResult<RevisionResult>> {
  const parsed = ArchitectInputSchema.parse(input)
  if (!isRevision(parsed) || !parsed.currentSpec) {
    throw new ProviderError('invalid-output', 'A revision requires the current app specification and a request.')
  }

  if (process.env.NODE_ENV !== 'production' && process.env.AI_FIXTURE_MODE === 'true') {
    throw new ProviderError('not-configured', 'Fixture mode does not support unreviewed revisions.')
  }

  const candidate = await requestWithSingleSchemaRepair({
    system: architectSystemPrompt(true),
    user: JSON.stringify(parsed),
    schema: AppSpecSchema,
    signal,
    maxTokens: 1_800,
  })
  const migrationDecision = decideMigration(parsed.currentSpec, candidate)
  return {
    data: RevisionResultSchema.parse({ spec: candidate, migrationDecision }),
    provenance: 'ai',
  }
}

export function diffAppSpecs(previous: AppSpec, next: AppSpec): ChangeSet {
  const previousFields = new Map(previous.entity.fields.map((field) => [field.id, field]))
  const nextFields = new Map(next.entity.fields.map((field) => [field.id, field]))
  const addedFields = [...nextFields.keys()].filter((fieldId) => !previousFields.has(fieldId))
  const removedFields = [...previousFields.keys()].filter((fieldId) => !nextFields.has(fieldId))
  const changedFields = [...nextFields.keys()].filter((fieldId) => {
    const oldField = previousFields.get(fieldId)
    const newField = nextFields.get(fieldId)
    return Boolean(oldField && newField && JSON.stringify(oldField) !== JSON.stringify(newField))
  })

  return {
    addedFields,
    removedFields,
    changedFields,
    copyChanged: JSON.stringify(previous.copy) !== JSON.stringify(next.copy),
    themeChanged: JSON.stringify(previous.themeIntent) !== JSON.stringify(next.themeIntent),
  }
}

export function decideMigration(previous: AppSpec, next: AppSpec): MigrationDecision {
  const diff = diffAppSpecs(previous, next)
  const oldFields = new Map(previous.entity.fields.map((field) => [field.id, field]))
  const newFields = new Map(next.entity.fields.map((field) => [field.id, field]))
  const destructiveReasons: string[] = []

  if (diff.removedFields.length > 0) {
    destructiveReasons.push(`P0 不允许删除已有字段：${diff.removedFields.join('、')}。`)
  }

  for (const fieldId of diff.changedFields) {
    const oldField = oldFields.get(fieldId)
    const newField = newFields.get(fieldId)
    if (oldField && newField && oldField.type !== newField.type) {
      destructiveReasons.push(`P0 不允许修改字段 ${fieldId} 的类型。`)
    }
  }

  if (destructiveReasons.length > 0) {
    return {
      kind: 'rejected',
      reasons: destructiveReasons.map((reason) => createSafeTextSchema(500).parse(reason)),
    }
  }

  const defaults: Record<string, string | number | boolean | null> = {}
  for (const fieldId of diff.addedFields) {
    const field = newFields.get(fieldId)
    if (field) defaults[fieldId] = field.defaultValue ?? null
  }
  return { kind: 'safe', defaults }
}

function isRevision(input: ArchitectInput): boolean {
  return Boolean(input.currentSpec || input.revisionPrompt || input.baseVersionId || input.selectedNode)
}

export function architectSystemPrompt(isRevisionRequest: boolean): string {
  return [
    'You are Architect in a constrained mini-app generator.',
    'Return only one JSON object and no code, HTML, JavaScript, markdown, or extra keys.',
    'The output must be an AppSpec with one entity, two to six supported fields, and a table view.',
    'Preserve existing field IDs whenever possible. Never introduce arbitrary executable content.',
    'Ensure create, edit, delete, and search are present. Only use filter with a select or boolean field.',
    isRevisionRequest
      ? 'This is a P0 revision: do not remove fields or change field types; add only safe fields with defaults when required.'
      : 'This is the initial app specification derived only from the approved plan.',
    APP_SPEC_OUTPUT_CONTRACT,
  ].join(' ')
}
