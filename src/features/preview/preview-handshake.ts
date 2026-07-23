import { createBuildError } from '@/domain/errors'
import type { PreviewHandshakeContract, PreviewHandshakeResult } from '@/domain/project'
import { RuntimeIframeMessageSchema } from '@/domain/runtime-message'

/**
 * PreviewHandshakeGate 的宿主实现（产品规格 §3.4）：
 * 在隐藏候选 iframe 中以 crypto nonce 完成 miniapp:init/ready 握手，
 * 握手成功前不得创建 Version；超时 / Runtime Error / 中止只产生失败 Attempt。
 */
export class IframePreviewHandshake implements PreviewHandshakeContract {
  private container: HTMLElement | null = null
  private frame: HTMLIFrameElement | null = null
  private cleanup: (() => void) | null = null

  /** Studio 页挂载隐藏容器后调用；候选 iframe 都挂在这里。 */
  mount(container: HTMLElement): void {
    this.container = container
  }

  disposeCandidate(): void {
    if (this.cleanup) {
      this.cleanup()
      this.cleanup = null
    }
    if (this.frame) {
      this.frame.remove()
      this.frame = null
    }
  }

  verify(input: {
    projectId: string
    attemptId: string
    artifact: { html: string }
    signal: AbortSignal
  }): Promise<PreviewHandshakeResult> {
    this.disposeCandidate()

    if (!this.container) {
      return Promise.resolve({
        ready: false,
        error: createBuildError('PREVIEW_TIMEOUT', '预览容器尚未挂载，无法完成握手。', {
          stage: 'preview_handshake',
          retryable: true,
        }),
      })
    }
    const container = this.container

    return new Promise<PreviewHandshakeResult>((resolve) => {
      const nonce = crypto.randomUUID()
      const frame = document.createElement('iframe')
      frame.setAttribute('sandbox', 'allow-scripts')
      frame.setAttribute('aria-hidden', 'true')
      frame.style.cssText =
        'position:absolute;width:16px;height:16px;border:0;opacity:0;pointer-events:none;left:-100px;top:-100px'
      this.frame = frame

      const finish = (result: PreviewHandshakeResult) => {
        if (this.cleanup) {
          this.cleanup()
          this.cleanup = null
        }
        resolve(result)
      }

      const timer = setTimeout(() => {
        finish({
          ready: false,
          error: createBuildError('PREVIEW_TIMEOUT', '沙箱预览未能在 3 秒内就绪。', {
            stage: 'preview_handshake',
            retryable: true,
          }),
        })
      }, 3_000)

      const onAbort = () => {
        finish({
          ready: false,
          error: createBuildError('RUN_CANCELLED', '预览握手已停止。', {
            stage: 'preview_handshake',
            retryable: true,
          }),
        })
      }

      const onMessage = (event: MessageEvent<unknown>) => {
        if (event.source !== frame.contentWindow) return
        const parsed = RuntimeIframeMessageSchema.safeParse(event.data)
        if (!parsed.success || parsed.data.nonce !== nonce) return
        if (parsed.data.type === 'miniapp:ready') {
          finish({ ready: true })
        } else if (parsed.data.type === 'miniapp:error') {
          finish({
            ready: false,
            error: createBuildError('PREVIEW_RUNTIME_ERROR', parsed.data.message, {
              stage: 'preview_handshake',
              retryable: true,
            }),
          })
        }
      }

      // Runtime 在收到 init 前不接受任何 CRUD；等 iframe 脚本就位后再发 init。
      const onLoad = () => {
        frame.contentWindow?.postMessage({ type: 'miniapp:init', nonce }, '*')
      }

      this.cleanup = () => {
        clearTimeout(timer)
        window.removeEventListener('message', onMessage)
        input.signal.removeEventListener('abort', onAbort)
        frame.removeEventListener('load', onLoad)
        frame.remove()
        if (this.frame === frame) this.frame = null
      }

      window.addEventListener('message', onMessage)
      input.signal.addEventListener('abort', onAbort, { once: true })
      frame.addEventListener('load', onLoad)
      // srcdoc 必须在 append 前设置，load 事件才会可靠触发。
      frame.srcdoc = input.artifact.html
      container.appendChild(frame)
    })
  }
}
