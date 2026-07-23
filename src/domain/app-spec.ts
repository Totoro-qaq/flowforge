import { z } from 'zod'

import {
  createSafeTextSchema,
  FeatureSchema,
  FieldTypeSchema,
  MAX_DESCRIPTION_LENGTH,
  MAX_FIELDS,
  MAX_LABEL_LENGTH,
  MAX_TITLE_LENGTH,
  ProductPlanSchema,
  StableIdSchema,
  ThemeIntentSchema,
} from './product-plan'

/** 200 KiB: the concrete byte budget used by the compiler and verifier. */
export const MAX_ARTIFACT_HTML_BYTES = 200 * 1024

export const FieldOptionSchema = z
  .object({
    value: z.string().trim().min(1).max(MAX_LABEL_LENGTH),
    label: createSafeTextSchema(MAX_LABEL_LENGTH),
  })
  .strict()

export type FieldOption = z.infer<typeof FieldOptionSchema>

export const FieldDefaultValueSchema = z.union([
  z.string().max(MAX_DESCRIPTION_LENGTH),
  z.number().finite(),
  z.boolean(),
  z.null(),
])

export type FieldDefaultValue = z.infer<typeof FieldDefaultValueSchema>

export const AppFieldSchema = z
  .object({
    id: StableIdSchema,
    label: createSafeTextSchema(MAX_LABEL_LENGTH),
    type: FieldTypeSchema,
    required: z.boolean(),
    placeholder: createSafeTextSchema(MAX_DESCRIPTION_LENGTH).optional(),
    defaultValue: FieldDefaultValueSchema.optional(),
    options: z.array(FieldOptionSchema).min(1).max(20).optional(),
  })
  .strict()
  .superRefine((field, context) => {
    if (field.type === 'select' && !field.options) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'select 字段必须提供至少一个选项。',
      })
    }

    if (field.type !== 'select' && field.options) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: '只有 select 字段可以提供 options。',
      })
    }

    if (field.defaultValue === undefined || field.defaultValue === null) {
      return
    }

    const typeMatches =
      (field.type === 'text' || field.type === 'date' || field.type === 'select'
        ? typeof field.defaultValue === 'string'
        : field.type === 'number'
          ? typeof field.defaultValue === 'number'
          : typeof field.defaultValue === 'boolean')

    if (!typeMatches) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultValue'],
        message: 'defaultValue 必须与字段类型一致。',
      })
    }

    if (
      field.type === 'select' &&
      typeof field.defaultValue === 'string' &&
      field.options &&
      !field.options.some((option) => option.value === field.defaultValue)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultValue'],
        message: 'select 默认值必须是 options 中的 value。',
      })
    }
  })

export type AppField = z.infer<typeof AppFieldSchema>

export const EntitySchema = z
  .object({
    id: StableIdSchema,
    singularLabel: createSafeTextSchema(MAX_LABEL_LENGTH),
    pluralLabel: createSafeTextSchema(MAX_LABEL_LENGTH),
    primaryFieldId: StableIdSchema,
    fields: z.array(AppFieldSchema).min(2).max(MAX_FIELDS),
  })
  .strict()

export type Entity = z.infer<typeof EntitySchema>

export const AppViewSchema = z
  .object({
    type: z.literal('table'),
    titleFieldId: StableIdSchema,
    subtitleFieldId: StableIdSchema.optional(),
    statusFieldId: StableIdSchema.optional(),
    visibleFieldIds: z.array(StableIdSchema).min(1).max(MAX_FIELDS),
  })
  .strict()

export type AppView = z.infer<typeof AppViewSchema>

export const StatFilterSchema = z
  .object({
    fieldId: StableIdSchema,
    equals: z.union([z.string().max(MAX_DESCRIPTION_LENGTH), z.number().finite(), z.boolean()]),
  })
  .strict()

export const AppStatSchema = z
  .object({
    id: StableIdSchema,
    label: createSafeTextSchema(MAX_LABEL_LENGTH),
    operation: z.literal('count'),
    filter: StatFilterSchema.optional(),
  })
  .strict()

export type AppStat = z.infer<typeof AppStatSchema>

export const AppCopySchema = z
  .object({
    createLabel: createSafeTextSchema(MAX_LABEL_LENGTH),
    emptyTitle: createSafeTextSchema(MAX_TITLE_LENGTH),
    emptyDescription: createSafeTextSchema(MAX_DESCRIPTION_LENGTH),
  })
  .strict()

export type AppCopy = z.infer<typeof AppCopySchema>

const AppSpecBaseSchema = z
  .object({
    schemaVersion: z.literal(1),
    title: createSafeTextSchema(MAX_TITLE_LENGTH),
    description: createSafeTextSchema(MAX_DESCRIPTION_LENGTH),
    locale: z.enum(['zh-CN', 'en']),
    entity: EntitySchema,
    view: AppViewSchema,
    features: z.array(FeatureSchema).min(4).max(7),
    stats: z.array(AppStatSchema).max(2),
    copy: AppCopySchema,
    themeIntent: ThemeIntentSchema,
  })
  .strict()

export const AppSpecSchema = AppSpecBaseSchema.superRefine((spec, context) => {
  const fieldById = new Map<string, AppField>()
  const statIds = new Set<string>()
  const featureSet = new Set<string>()
  const visibleFieldIds = new Set<string>()

  for (const [index, field] of spec.entity.fields.entries()) {
    if (fieldById.has(field.id)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['entity', 'fields', index, 'id'],
        message: '字段 ID 必须唯一。',
      })
    }
    fieldById.set(field.id, field)
  }

  if (!fieldById.has(spec.entity.primaryFieldId)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['entity', 'primaryFieldId'],
      message: 'primaryFieldId 必须引用已有字段。',
    })
  }

  const viewReferences = ['titleFieldId', 'subtitleFieldId', 'statusFieldId'] as const
  for (const key of viewReferences) {
    const fieldId = spec.view[key]
    if (fieldId && !fieldById.has(fieldId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['view', key],
        message: `${key} 必须引用已有字段。`,
      })
    }
  }

  for (const [index, fieldId] of spec.view.visibleFieldIds.entries()) {
    if (!fieldById.has(fieldId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['view', 'visibleFieldIds', index],
        message: 'visibleFieldIds 必须引用已有字段。',
      })
    }
    if (visibleFieldIds.has(fieldId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['view', 'visibleFieldIds', index],
        message: 'visibleFieldIds 不能重复。',
      })
    }
    visibleFieldIds.add(fieldId)
  }

  if (!visibleFieldIds.has(spec.view.titleFieldId)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['view', 'visibleFieldIds'],
      message: '主标题字段必须出现在 visibleFieldIds 中。',
    })
  }

  for (const [index, feature] of spec.features.entries()) {
    if (featureSet.has(feature)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['features', index],
        message: 'features 不能重复。',
      })
    }
    featureSet.add(feature)
  }

  for (const feature of ['create', 'edit', 'delete', 'search'] as const) {
    if (!featureSet.has(feature)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['features'],
        message: `P0 必须包含 ${feature} 功能。`,
      })
    }
  }

  if (
    featureSet.has('filter') &&
    !spec.entity.fields.some((field) => field.type === 'select' || field.type === 'boolean')
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['features'],
      message: 'filter 功能需要至少一个 select 或 boolean 字段。',
    })
  }

  const statusField = spec.view.statusFieldId ? fieldById.get(spec.view.statusFieldId) : undefined
  if (featureSet.has('status-change') && (!statusField || statusField.type !== 'select')) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['view', 'statusFieldId'],
      message: 'status-change 功能必须引用一个 select 类型的 statusFieldId。',
    })
  }

  for (const [index, stat] of spec.stats.entries()) {
    if (statIds.has(stat.id)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['stats', index, 'id'],
        message: '统计 ID 必须唯一。',
      })
    }
    statIds.add(stat.id)

    if (!stat.filter) {
      continue
    }

    const filterField = fieldById.get(stat.filter.fieldId)
    if (!filterField) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['stats', index, 'filter', 'fieldId'],
        message: '统计筛选必须引用已有字段。',
      })
      continue
    }

    const valueMatches =
      (filterField.type === 'text' || filterField.type === 'date' || filterField.type === 'select'
        ? typeof stat.filter.equals === 'string'
        : filterField.type === 'number'
          ? typeof stat.filter.equals === 'number'
          : typeof stat.filter.equals === 'boolean')
    if (!valueMatches) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['stats', index, 'filter', 'equals'],
        message: '统计筛选值必须与字段类型一致。',
      })
    }

    if (
      filterField.type === 'select' &&
      typeof stat.filter.equals === 'string' &&
      filterField.options &&
      !filterField.options.some((option) => option.value === stat.filter?.equals)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['stats', index, 'filter', 'equals'],
        message: 'select 统计筛选值必须来自字段 options。',
      })
    }
  }
})

export type AppSpec = z.infer<typeof AppSpecSchema>

export const ChangeSetSchema = z
  .object({
    addedFields: z.array(StableIdSchema),
    removedFields: z.array(StableIdSchema),
    changedFields: z.array(StableIdSchema),
    copyChanged: z.boolean(),
    themeChanged: z.boolean(),
  })
  .strict()
  .superRefine((changeSet, context) => {
    const seen = new Map<string, string>()
    for (const [bucket, ids] of Object.entries({
      addedFields: changeSet.addedFields,
      removedFields: changeSet.removedFields,
      changedFields: changeSet.changedFields,
    })) {
      for (const [index, id] of ids.entries()) {
        if (seen.has(id)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [bucket, index],
            message: `字段 ${id} 不能同时出现在 ${seen.get(id)} 与 ${bucket}。`,
          })
        }
        seen.set(id, bucket)
      }
    }
  })

export type ChangeSet = z.infer<typeof ChangeSetSchema>

const MigrationDefaultSchema = z.union([
  z.string().max(MAX_DESCRIPTION_LENGTH),
  z.number().finite(),
  z.boolean(),
  z.null(),
])

export const MigrationDecisionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('safe'),
      defaults: z.record(StableIdSchema, MigrationDefaultSchema),
    })
    .strict(),
  z
    .object({
      kind: z.literal('rejected'),
      reasons: z.array(createSafeTextSchema(MAX_DESCRIPTION_LENGTH)).min(1).max(8),
    })
    .strict(),
])

export type MigrationDecision = z.infer<typeof MigrationDecisionSchema>

export const RevisionResultSchema = z
  .object({
    spec: AppSpecSchema,
    migrationDecision: MigrationDecisionSchema,
  })
  .strict()

export type RevisionResult = z.infer<typeof RevisionResultSchema>

export const NodeManifestEntrySchema = z
  .object({
    nodeId: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z][a-z0-9_-]*$/, 'nodeId 只能包含安全字符。'),
    role: z.string().trim().min(1).max(80),
    label: createSafeTextSchema(MAX_LABEL_LENGTH),
  })
  .strict()

export type NodeManifestEntry = z.infer<typeof NodeManifestEntrySchema>

export const BuildArtifactSchema = z
  .object({
    html: z.string().min(1).max(MAX_ARTIFACT_HTML_BYTES),
    sizeBytes: z.number().int().positive().max(MAX_ARTIFACT_HTML_BYTES),
    specHash: z.string().trim().min(16).max(128),
    buildWarnings: z.array(createSafeTextSchema(MAX_DESCRIPTION_LENGTH)).max(20),
    nodeManifest: z.array(NodeManifestEntrySchema).min(1).max(100),
  })
  .strict()
  .superRefine((artifact, context) => {
    const seenNodeIds = new Set<string>()
    for (const [index, node] of artifact.nodeManifest.entries()) {
      if (seenNodeIds.has(node.nodeId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['nodeManifest', index, 'nodeId'],
          message: 'nodeManifest 中的 nodeId 必须唯一。',
        })
      }
      seenNodeIds.add(node.nodeId)
    }
  })

export type BuildArtifact = z.infer<typeof BuildArtifactSchema>

export const VerificationCheckSchema = z
  .object({
    id: StableIdSchema,
    passed: z.boolean(),
    message: createSafeTextSchema(MAX_DESCRIPTION_LENGTH),
  })
  .strict()

export type VerificationCheck = z.infer<typeof VerificationCheckSchema>

export const VerificationResultSchema = z
  .object({
    passed: z.boolean(),
    checks: z.array(VerificationCheckSchema).min(1).max(20),
  })
  .strict()
  .superRefine((result, context) => {
    const allChecksPassed = result.checks.every((check) => check.passed)
    if (result.passed !== allChecksPassed) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['passed'],
        message: 'passed 必须与所有检查项的结果一致。',
      })
    }
  })

export type VerificationResult = z.infer<typeof VerificationResultSchema>

export const CompileTargetSchema = z.enum(['embedded', 'standalone'])
export type CompileTarget = z.infer<typeof CompileTargetSchema>

export const ArchitectInputSchema = z
  .object({
    approvedPlan: ProductPlanSchema,
    currentSpec: AppSpecSchema.optional(),
    revisionPrompt: createSafeTextSchema(2_000).optional(),
    baseVersionId: z.string().trim().min(1).max(128).optional(),
    selectedNode: NodeManifestEntrySchema.optional(),
  })
  .strict()
  .superRefine((input, context) => {
    const isRevision = Boolean(input.currentSpec || input.revisionPrompt || input.baseVersionId || input.selectedNode)
    if (isRevision && (!input.currentSpec || !input.revisionPrompt || !input.baseVersionId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['revisionPrompt'],
        message: '修订请求必须同时提供 currentSpec、revisionPrompt 与 baseVersionId。',
      })
    }
  })

export type ArchitectInput = z.infer<typeof ArchitectInputSchema>
