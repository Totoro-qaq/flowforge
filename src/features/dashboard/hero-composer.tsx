import type { KeyboardEvent, RefObject } from 'react'

import {
  EXAMPLE_PROMPTS,
  THEME_PREFERENCE_CHIPS,
  type ThemePreferenceId,
  PROMPT_MAX_LENGTH,
} from './dashboard-lib'

type HeroComposerProps = {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  creating: boolean
  /** invalid-input 错误文案；null 表示无错误。 */
  error: string | null
  selectedTheme: ThemePreferenceId
  onSelectTheme: (id: ThemePreferenceId) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
}

const TEXTAREA_PLACEHOLDER = `比如：${EXAMPLE_PROMPTS[0].prompt}`

/**
 * Hero + PromptComposer（§4.3）。主题偏好仅影响 PlannerInput.themePreference，
 * 不会把用户需求伪装成某个固定的业务模板。
 */
export function HeroComposer({
  value,
  onChange,
  onSubmit,
  creating,
  error,
  selectedTheme,
  onSelectTheme,
  textareaRef,
}: HeroComposerProps) {
  const composerClassName = error ? 'composer composer--invalid' : 'composer'

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // §6.3：Composer 内 Cmd/Ctrl+Enter 提交
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      onSubmit()
    }
  }

  return (
    <>
      <div className="hero">
        <h1 className="hero__slogan">
          说一句你的想法，剩下的交给 <span className="hero__brand">FlowForge</span>
        </h1>
        <p className="hero__sub">描述需求，确认计划后再开始构建。</p>
      </div>

      <section className={composerClassName} aria-label="创建新应用：描述需求并选择主题偏好">
        <label htmlFor="dashboard-prompt" className="visually-hidden">
          描述你想创建的应用功能
        </label>
        <textarea
          id="dashboard-prompt"
          ref={textareaRef}
          className="composer__textarea"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={TEXTAREA_PLACEHOLDER}
          disabled={creating}
          maxLength={PROMPT_MAX_LENGTH}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'dashboard-prompt-error' : undefined}
        />
        {error ? (
          <p id="dashboard-prompt-error" className="composer__error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="composer__foot">
          <div className="composer__chips" role="group" aria-label="主题偏好，当前为舒适密度">
            <span className="composer__chips-label">主题偏好（舒适密度）</span>
            {THEME_PREFERENCE_CHIPS.map((chip) => {
              const selected = chip.id === selectedTheme
              return (
                <button
                  key={chip.id}
                  type="button"
                  className={selected ? 'chip chip--on' : 'chip'}
                  aria-pressed={selected}
                  aria-label={`${chip.label}主题，舒适密度`}
                  disabled={creating}
                  onClick={() => onSelectTheme(chip.id)}
                >
                  {chip.label}
                </button>
              )
            })}
          </div>
          <button type="button" className="btn-create" disabled={creating} onClick={onSubmit}>
            {creating ? (
              <>
                <span className="spinner spinner--on-accent" aria-hidden="true" />
                创建中…
              </>
            ) : (
              <>
                创建项目
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </>
            )}
          </button>
        </div>
      </section>
    </>
  )
}
