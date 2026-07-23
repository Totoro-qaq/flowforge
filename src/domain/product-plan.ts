import { z } from 'zod'

export const MAX_PROMPT_LENGTH = 2_000
export const MAX_TITLE_LENGTH = 80
export const MAX_LABEL_LENGTH = 40
export const MAX_DESCRIPTION_LENGTH = 500
export const MAX_FIELDS = 6

/** Stable identifiers are safe to place in generated DOM attributes. */
export const StableIdSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[a-z][a-z0-9_]*$/, 'ID 必须以小写字母开头，只能包含小写字母、数字和下划线。')

export type StableId = z.infer<typeof StableIdSchema>

const UNSAFE_TEXT_PATTERN = /<\s*\/?\s*(?:script|style|iframe|object|embed|svg|img|a)\b|(?:java|vb)script\s*:|data\s*:\s*text\/html/i

/** Text remains plain text; the compiler is still responsible for HTML escaping. */
export function createSafeTextSchema(maxLength = MAX_DESCRIPTION_LENGTH) {
  return z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .refine((value) => !UNSAFE_TEXT_PATTERN.test(value), '文本不能包含 HTML、脚本或危险 URL 协议。')
}

export const SafeTextSchema = createSafeTextSchema()

export const FieldTypeSchema = z.enum(['text', 'number', 'date', 'boolean', 'select'])

export type FieldType = z.infer<typeof FieldTypeSchema>

export const FeatureSchema = z.enum([
  'create',
  'edit',
  'delete',
  'search',
  'filter',
  'status-change',
  'stats',
])

export type Feature = z.infer<typeof FeatureSchema>

export const ThemePresetSchema = z.enum(['neutral', 'professional', 'warm', 'playful'])
export const ThemeDensitySchema = z.enum(['compact', 'comfortable'])

export const ThemeIntentSchema = z
  .object({
    preset: ThemePresetSchema,
    density: ThemeDensitySchema,
  })
  .strict()

export type ThemeIntent = z.infer<typeof ThemeIntentSchema>

export const DEFAULT_THEME_INTENT: ThemeIntent = {
  preset: 'neutral',
  density: 'comfortable',
}

export const PlannerFieldSchema = z
  .object({
    key: StableIdSchema,
    label: createSafeTextSchema(MAX_LABEL_LENGTH),
    type: FieldTypeSchema,
    required: z.boolean(),
    options: z.array(createSafeTextSchema(MAX_LABEL_LENGTH)).min(1).max(20).optional(),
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
  })

export type PlannerField = z.infer<typeof PlannerFieldSchema>

export const ProductPlanSchema = z
  .object({
    schemaVersion: z.literal(1),
    title: createSafeTextSchema(MAX_TITLE_LENGTH),
    summary: SafeTextSchema,
    targetUser: createSafeTextSchema(MAX_TITLE_LENGTH),
    assumptions: z.array(createSafeTextSchema(MAX_DESCRIPTION_LENGTH)).max(8),
    primaryEntity: z
      .object({
        name: StableIdSchema,
        label: createSafeTextSchema(MAX_LABEL_LENGTH),
        fields: z.array(PlannerFieldSchema).min(2).max(MAX_FIELDS),
      })
      .strict(),
    preferredView: z.literal('table'),
    features: z.array(FeatureSchema).min(4).max(7),
    themeIntent: ThemeIntentSchema,
    acceptanceCriteria: z.array(SafeTextSchema).min(1).max(8),
    outOfScope: z.array(SafeTextSchema).max(8),
  })
  .strict()
  .superRefine((plan, context) => {
    const requiredFeatures: Feature[] = ['create', 'edit', 'delete', 'search']
    const seenKeys = new Set<string>()
    const seenFeatures = new Set<string>()

    for (const [index, field] of plan.primaryEntity.fields.entries()) {
      if (seenKeys.has(field.key)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['primaryEntity', 'fields', index, 'key'],
          message: '字段 key 必须唯一。',
        })
      }
      seenKeys.add(field.key)
    }

    for (const [index, feature] of plan.features.entries()) {
      if (seenFeatures.has(feature)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['features', index],
          message: 'features 不能重复。',
        })
      }
      seenFeatures.add(feature)
    }

    for (const feature of requiredFeatures) {
      if (!seenFeatures.has(feature)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['features'],
          message: `P0 必须包含 ${feature} 功能。`,
        })
      }
    }
  })

export type ProductPlan = z.infer<typeof ProductPlanSchema>

export const PlannerInputSchema = z
  .object({
    prompt: createSafeTextSchema(MAX_PROMPT_LENGTH),
    locale: z.enum(['zh-CN', 'en', 'mixed']),
    themePreference: ThemeIntentSchema.optional(),
    generationLimits: z
      .object({
        maxFields: z.literal(MAX_FIELDS),
        allowedViews: z.tuple([z.literal('table')]),
      })
      .strict(),
  })
  .strict()

export type PlannerInput = z.infer<typeof PlannerInputSchema>

/**
 * Locale normalization is intentionally deterministic. `mixed` belongs only
 * to the input boundary; all persisted plans/specs use zh-CN or en.
 */
export function normalizeOutputLocale(locale: z.infer<typeof PlannerInputSchema>['locale']): 'zh-CN' | 'en' {
  return locale === 'en' ? 'en' : 'zh-CN'
}
