import { describe, expect, it } from 'vitest'

import {
  IframeToParentSchema,
  RuntimeIframeMessageSchema,
  isRuntimeIframeMessage,
} from './runtime-message'

const nonce = '1234567890abcdef'

describe('Runtime Message Schema', () => {
  it('accepts a ready handshake without persistent project metadata', () => {
    expect(
      IframeToParentSchema.safeParse({ type: 'miniapp:ready', nonce }).success,
    ).toBe(true)
  })

  it('rejects a sandbox message that tries to nominate a projectId', () => {
    expect(
      IframeToParentSchema.safeParse({
        type: 'miniapp:create',
        nonce,
        requestId: 'request_1',
        projectId: 'project_1',
        values: { attendee_name: 'Ada' },
      }).success,
    ).toBe(false)
  })

  it('accepts P1 inspection selection only with a valid nonce and safe node ID', () => {
    const selected = {
      type: 'miniapp:element-selected',
      nonce,
      nodeId: 'action_create',
      role: 'button',
      label: '新增报名者',
    }

    expect(RuntimeIframeMessageSchema.safeParse(selected).success).toBe(true)
    expect(isRuntimeIframeMessage({ ...selected, nodeId: 'bad node id' })).toBe(false)
  })
})
