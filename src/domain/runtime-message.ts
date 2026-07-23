import { z } from 'zod'

import { createSafeTextSchema, StableIdSchema } from './product-plan'

export const RuntimeNonceSchema = z.string().trim().min(16).max(256)
export const RuntimeRequestIdSchema = z.string().trim().min(1).max(128)

export const RuntimeValueSchema = z.union([
  z.string().max(500),
  z.number().finite(),
  z.boolean(),
  z.null(),
])

export type RuntimeValue = z.infer<typeof RuntimeValueSchema>

export const RuntimeValuesSchema = z.record(StableIdSchema, RuntimeValueSchema)

const ReadyMessageSchema = z
  .object({
    type: z.literal('miniapp:ready'),
    nonce: RuntimeNonceSchema,
  })
  .strict()

const ListMessageSchema = z
  .object({
    type: z.literal('miniapp:list'),
    nonce: RuntimeNonceSchema,
    requestId: RuntimeRequestIdSchema,
  })
  .strict()

const CreateMessageSchema = z
  .object({
    type: z.literal('miniapp:create'),
    nonce: RuntimeNonceSchema,
    requestId: RuntimeRequestIdSchema,
    values: RuntimeValuesSchema,
  })
  .strict()

const UpdateMessageSchema = z
  .object({
    type: z.literal('miniapp:update'),
    nonce: RuntimeNonceSchema,
    requestId: RuntimeRequestIdSchema,
    recordId: z.string().trim().min(1).max(128),
    values: RuntimeValuesSchema,
  })
  .strict()

const DeleteMessageSchema = z
  .object({
    type: z.literal('miniapp:delete'),
    nonce: RuntimeNonceSchema,
    requestId: RuntimeRequestIdSchema,
    recordId: z.string().trim().min(1).max(128),
  })
  .strict()

const RuntimeErrorMessageSchema = z
  .object({
    type: z.literal('miniapp:error'),
    nonce: RuntimeNonceSchema,
    message: createSafeTextSchema(500),
  })
  .strict()

export const IframeToParentSchema = z.discriminatedUnion('type', [
  ReadyMessageSchema,
  ListMessageSchema,
  CreateMessageSchema,
  UpdateMessageSchema,
  DeleteMessageSchema,
  RuntimeErrorMessageSchema,
])

export type IframeToParent = z.infer<typeof IframeToParentSchema>

const InitMessageSchema = z
  .object({
    type: z.literal('miniapp:init'),
    nonce: RuntimeNonceSchema,
  })
  .strict()

const SuccessResultMessageSchema = z
  .object({
    type: z.literal('miniapp:result'),
    nonce: RuntimeNonceSchema,
    requestId: RuntimeRequestIdSchema,
    ok: z.literal(true),
    data: z.unknown(),
  })
  .strict()

const FailureResultMessageSchema = z
  .object({
    type: z.literal('miniapp:result'),
    nonce: RuntimeNonceSchema,
    requestId: RuntimeRequestIdSchema,
    ok: z.literal(false),
    error: createSafeTextSchema(500),
  })
  .strict()

export const ParentToIframeSchema = z.union([
  InitMessageSchema,
  SuccessResultMessageSchema,
  FailureResultMessageSchema,
])

export type ParentToIframe = z.infer<typeof ParentToIframeSchema>

export const InspectIframeToParentSchema = z
  .object({
    type: z.literal('miniapp:element-selected'),
    nonce: RuntimeNonceSchema,
    nodeId: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z][a-z0-9_-]*$/, 'nodeId 只能包含安全字符。'),
    role: z.string().trim().min(1).max(80),
    label: createSafeTextSchema(40),
  })
  .strict()

export type InspectIframeToParent = z.infer<typeof InspectIframeToParentSchema>

export const InspectParentToIframeSchema = z
  .object({
    type: z.literal('miniapp:inspect-mode'),
    nonce: RuntimeNonceSchema,
    enabled: z.boolean(),
  })
  .strict()

export type InspectParentToIframe = z.infer<typeof InspectParentToIframeSchema>

/** All messages that can originate from a sandboxed generated app. */
export const RuntimeIframeMessageSchema = z.union([
  IframeToParentSchema,
  InspectIframeToParentSchema,
])

export type RuntimeIframeMessage = z.infer<typeof RuntimeIframeMessageSchema>

/** All messages that the host is allowed to send into the generated app. */
export const RuntimeParentMessageSchema = z.union([
  ParentToIframeSchema,
  InspectParentToIframeSchema,
])

export type RuntimeParentMessage = z.infer<typeof RuntimeParentMessageSchema>

export const RuntimeMessageSchema = z.union([
  RuntimeIframeMessageSchema,
  RuntimeParentMessageSchema,
])

export type RuntimeMessage = z.infer<typeof RuntimeMessageSchema>

export function isIframeToParentMessage(value: unknown): value is IframeToParent {
  return IframeToParentSchema.safeParse(value).success
}

export function isRuntimeIframeMessage(value: unknown): value is RuntimeIframeMessage {
  return RuntimeIframeMessageSchema.safeParse(value).success
}
