import { useEffect, useState, type KeyboardEvent, type RefObject } from 'react'

import type { ProjectPhase } from '@/domain/project'

type StudioComposerProps = {
  phase: ProjectPhase
  disabled: boolean
  busy: boolean
  hasVersion: boolean
  versionLabel: string | null
  error: string | null
  /** 当前项目独立的本地草稿 key；失败、停止或刷新后仍可继续编辑。 */
  draftKey: string
  textareaRef: RefObject<HTMLTextAreaElement | null>
  onSubmit: (text: string) => void
}

function placeholderFor(phase: ProjectPhase, hasVersion: boolean): string {
  if (phase === 'awaiting_plan_approval') return '等待计划确认后，可继续用自然语言提出修改…'
  if (hasVersion) return '继续用自然语言修改，例如：增加费用字段，并把整体风格改为专业、紧凑…'
  return '补充或修改你的需求描述，重新生成产品计划…'
}

function noteFor(phase: ProjectPhase, versionLabel: string | null, hasVersion: boolean): string {
  switch (phase) {
    case 'awaiting_plan_approval':
      return '计划确认前输入不可用 · 可先在右侧确认计划'
    case 'planning':
    case 'building':
    case 'verifying':
    case 'preview_handshake':
    case 'saving':
    case 'retrying':
    case 'cancelling':
      return '构建进行中 · 可在右上角停止'
    case 'failed':
      return '上次构建失败 · 修正要求后重新发送，最后成功版本不受影响'
    case 'interrupted':
      return '上次构建因页面关闭中断 · 重新发送即可继续'
    case 'cancelled':
      return '构建已停止 · 修改要求后可重新发起'
    default:
      return hasVersion && versionLabel
        ? `修改将基于当前 ${versionLabel} 生成新版本 · 失败时当前版本不受影响`
        : '发送后先生成产品计划，确认后才开始构建'
  }
}

/** Studio 底部 PromptComposer（§4.3 Studio 版）：增量修改入口，运行中禁用。 */
export function StudioComposer({
  phase,
  disabled,
  busy,
  hasVersion,
  versionLabel,
  error,
  draftKey,
  textareaRef,
  onSubmit,
}: StudioComposerProps) {
  const [text, setText] = useState(() => {
    if (typeof window === 'undefined') return ''
    try {
      return window.localStorage.getItem(draftKey) ?? ''
    } catch {
      return ''
    }
  })
  const [submittedText, setSubmittedText] = useState<string | null>(null)

  useEffect(() => {
    try {
      if (text) window.localStorage.setItem(draftKey, text)
      else window.localStorage.removeItem(draftKey)
    } catch {
      // IndexedDB remains the product data source; a blocked localStorage only
      // disables composer draft recovery and must not break the build flow.
    }
  }, [draftKey, text])

  useEffect(() => {
    if (!submittedText || busy) return
    if (phase !== 'ready' && phase !== 'awaiting_plan_approval') return
    setText((current) => (current === submittedText ? '' : current))
    setSubmittedText(null)
  }, [busy, phase, submittedText])

  function submit() {
    const trimmed = text.trim()
    if (!trimmed) return
    onSubmit(trimmed)
    if (trimmed.length >= 2) setSubmittedText(trimmed)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      if (!disabled && !busy) submit()
    }
  }

  return (
    <footer className="composer-bar">
      <div className="composer-bar__inner">
        <label htmlFor="studio-prompt" className="visually-hidden">
          继续用自然语言修改应用
        </label>
        <textarea
          id="studio-prompt"
          ref={textareaRef}
          className="composer-bar__input"
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setSubmittedText(null)
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholderFor(phase, hasVersion)}
          disabled={disabled || busy}
          maxLength={2_000}
          aria-disabled={disabled || busy}
        />
        <button
          type="button"
          className="btn-send"
          disabled={disabled || busy || !text.trim()}
          onClick={submit}
        >
          {busy ? (
            <>
              <span className="spinner spinner--on-accent" aria-hidden="true" />
              构建中…
            </>
          ) : hasVersion ? (
            '发送修改'
          ) : (
            '发送'
          )}
        </button>
      </div>
      {error ? (
        <div className="composer-bar__note composer-bar__note--error" role="alert">
          {error}
        </div>
      ) : null}
      <div className="composer-bar__note">{noteFor(phase, versionLabel, hasVersion)}</div>
    </footer>
  )
}
