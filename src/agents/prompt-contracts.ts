import { z } from 'zod'

import { AppSpecSchema } from '@/domain/app-spec'
import { ProductPlanSchema } from '@/domain/product-plan'

/**
 * Zod remains the single source of truth. JSON Schema describes the exact
 * object shape, while the adjacent rules cover cross-field refinements that
 * JSON Schema cannot express completely.
 */
export const PRODUCT_PLAN_JSON_SCHEMA = JSON.stringify(
  z.toJSONSchema(ProductPlanSchema),
)

export const APP_SPEC_JSON_SCHEMA = JSON.stringify(z.toJSONSchema(AppSpecSchema))

export const PRODUCT_PLAN_OUTPUT_CONTRACT = [
  'The following JSON Schema is authoritative for object shape, required keys, primitive types, enum values, array limits, and additionalProperties.',
  `PRODUCT PLAN JSON SCHEMA:\n${PRODUCT_PLAN_JSON_SCHEMA}`,
  'Additional cross-field rules:',
  '- Localize all user-facing text to input.locale. Use zh-CN for mixed input.',
  '- primaryEntity field keys must be unique.',
  '- features must be unique and include create, edit, delete, and search.',
  '- Every select field must include options; every non-select field must omit options.',
  '- Add filter only when at least one field is select or boolean.',
  '- Derive all content from the request. Do not reuse example or unrelated business content.',
].join('\n')

export const APP_SPEC_OUTPUT_CONTRACT = [
  'The following JSON Schema is authoritative for object shape, required keys, primitive types, enum values, array limits, and additionalProperties.',
  `APP SPEC JSON SCHEMA:\n${APP_SPEC_JSON_SCHEMA}`,
  'Additional cross-field rules:',
  '- Derive the initial specification only from approvedPlan and preserve its field IDs, features, theme, and locale intent.',
  '- For revisions, preserve every field and behavior the revision request does not explicitly change.',
  '- Field IDs, stat IDs, features, and visibleFieldIds must be unique.',
  '- entity.primaryFieldId and every view field ID must reference an existing field; titleFieldId must appear in visibleFieldIds.',
  '- features must include create, edit, delete, and search.',
  '- Every select field must include options; every non-select field must omit options.',
  '- defaultValue must match its field type; a select defaultValue must equal one option.value.',
  '- filter needs a select or boolean field; status-change needs statusFieldId referencing a select field.',
  '- A stat filter must reference an existing field, and equals must match that field type and select options.',
].join('\n')
