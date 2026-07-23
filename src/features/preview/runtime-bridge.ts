import type { AppSpec } from '../../domain/app-spec'
import {
  ParentToIframeSchema,
  RuntimeIframeMessageSchema,
  type IframeToParent,
  type RuntimeIframeMessage,
} from '../../domain/runtime-message'
import type { BusinessRecord } from '../../domain/project'
import { RecordRepository } from '../../persistence/record-repository'

export type RuntimeBridgeCallbacks = {
  onReady?: () => void
  onRuntimeError?: (message: string) => void
  onInspectSelection?: (selection: { nodeId: string; role: string; label: string }) => void
}

export type PreviewHandshake = {
  ready: boolean
  error?: string
}

function createNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  throw new Error('浏览器无法生成安全的预览会话 nonce。')
}

/**
 * Host-side bridge for generated sandbox iframes. The iframe has no same
 * origin privilege, so source-window identity + a short-lived nonce are the
 * authority boundary rather than an origin string.
 */
export class RuntimeBridge {
  private frame: HTMLIFrameElement | null = null
  private frameWindow: Window | null = null
  private nonce: string | null = null
  private disposed = false
  private readyResolver: ((result: PreviewHandshake) => void) | null = null
  private readyTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly input: {
      projectId: string
      spec: AppSpec
      records: RecordRepository
      callbacks?: RuntimeBridgeCallbacks
    },
  ) {}

  attach(frame: HTMLIFrameElement): string {
    this.dispose()
    this.disposed = false
    this.frame = frame
    this.frameWindow = frame.contentWindow
    this.nonce = createNonce()
    window.addEventListener('message', this.handleMessage)
    return this.nonce
  }

  initialize(): void {
    if (!this.frameWindow || !this.nonce) {
      throw new Error('预览 iframe 尚未挂载。')
    }
    this.post({ type: 'miniapp:init', nonce: this.nonce })
  }

  waitForReady(signal?: AbortSignal, timeoutMs = 3_000): Promise<PreviewHandshake> {
    if (!this.frameWindow || !this.nonce) {
      return Promise.resolve({ ready: false, error: '预览 iframe 尚未挂载。' })
    }

    return new Promise<PreviewHandshake>((resolve) => {
      const finish = (result: PreviewHandshake) => {
        if (this.readyTimer) clearTimeout(this.readyTimer)
        this.readyTimer = null
        this.readyResolver = null
        signal?.removeEventListener('abort', abort)
        resolve(result)
      }
      const abort = () => {
        this.disposeCandidate()
        finish({ ready: false, error: '预览握手已取消。' })
      }

      this.readyResolver = finish
      this.readyTimer = setTimeout(() => finish({ ready: false, error: '预览握手超时。' }), timeoutMs)
      signal?.addEventListener('abort', abort, { once: true })
      this.initialize()
    })
  }

  disposeCandidate(): void {
    if (this.frame) {
      this.frame.srcdoc = ''
    }
    this.resolveReady({ ready: false, error: '预览候选已释放。' })
  }

  dispose(): void {
    window.removeEventListener('message', this.handleMessage)
    if (this.readyTimer) clearTimeout(this.readyTimer)
    this.readyTimer = null
    this.readyResolver = null
    this.frame = null
    this.frameWindow = null
    this.nonce = null
    this.disposed = true
  }

  private readonly handleMessage = (event: MessageEvent<unknown>): void => {
    if (this.disposed || !this.frameWindow || event.source !== this.frameWindow) {
      return
    }

    const parsed = RuntimeIframeMessageSchema.safeParse(event.data)
    if (!parsed.success || parsed.data.nonce !== this.nonce) {
      return
    }

    void this.consumeMessage(parsed.data)
  }

  private async consumeMessage(message: RuntimeIframeMessage): Promise<void> {
    if (message.type === 'miniapp:ready') {
      this.input.callbacks?.onReady?.()
      this.resolveReady({ ready: true })
      return
    }

    if (message.type === 'miniapp:error') {
      this.input.callbacks?.onRuntimeError?.(message.message)
      return
    }

    if (message.type === 'miniapp:element-selected') {
      this.input.callbacks?.onInspectSelection?.({
        nodeId: message.nodeId,
        role: message.role,
        label: message.label,
      })
      return
    }

    await this.handleDataRequest(message)
  }

  private async handleDataRequest(message: IframeToParent): Promise<void> {
    if (!('requestId' in message) || !this.nonce) return

    try {
      let records: BusinessRecord[]
      switch (message.type) {
        case 'miniapp:list':
          records = await this.input.records.list(this.input.projectId, this.input.spec)
          break
        case 'miniapp:create':
          records = await this.input.records.create(this.input.projectId, this.input.spec, message.values)
          break
        case 'miniapp:update':
          records = await this.input.records.update(
            this.input.projectId,
            this.input.spec,
            message.recordId,
            message.values,
          )
          break
        case 'miniapp:delete':
          records = await this.input.records.delete(this.input.projectId, this.input.spec, message.recordId)
          break
        default:
          return
      }

      this.post({
        type: 'miniapp:result',
        nonce: this.nonce,
        requestId: message.requestId,
        ok: true,
        data: { records },
      })
    } catch (_error) {
      // Generated-app consumers only receive a safe, user-actionable message.
      this.post({
        type: 'miniapp:result',
        nonce: this.nonce,
        requestId: message.requestId,
        ok: false,
        error: '数据操作未完成，请检查字段内容后重试。',
      })
    }
  }

  private post(message: unknown): void {
    if (!this.frameWindow) return
    const parsed = ParentToIframeSchema.parse(message)
    // A sandboxed srcDoc iframe has an opaque origin, so the nonce is required.
    this.frameWindow.postMessage(parsed, '*')
  }

  private resolveReady(result: PreviewHandshake): void {
    const resolver = this.readyResolver
    if (resolver) resolver(result)
  }
}
