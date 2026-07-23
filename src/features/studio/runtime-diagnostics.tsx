import type { BuildError } from '@/domain/errors'
import type { BuildAttempt, Version } from '@/domain/project'

export type RuntimeErrorEntry = {
  id: string
  message: string
  createdAt: string
}

type RuntimeDiagnosticsProps = {
  attempt: BuildAttempt | null
  version: Version | null
  buildError: BuildError | null
  runtimeErrors: readonly RuntimeErrorEntry[]
  onRetry?: () => void
  retrying?: boolean
}

function formatTime(timestamp: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(timestamp))
}

/**
 * P0 read-only diagnostics. It reports persisted checks and errors, and never
 * claims that an agent resolved an issue.
 */
export function RuntimeDiagnostics({
  attempt,
  version,
  buildError,
  runtimeErrors,
  onRetry,
  retrying = false,
}: RuntimeDiagnosticsProps) {
  const failedEvents = attempt?.events.filter((event) => event.status === 'failed') ?? []
  const canRetry = Boolean(buildError?.retryable && onRetry)
  const hasFailure = Boolean(buildError || failedEvents.length > 0 || runtimeErrors.length > 0)

  return (
    <section className="diagnostics" aria-labelledby="diagnostics-title">
      <div className="diagnostics__head">
        <div>
          <h2 id="diagnostics-title" className="diagnostics__title">
            问题报告 / 运行控制台
          </h2>
          <p className="diagnostics__subtitle">真实校验结果、失败事件与运行时错误</p>
        </div>
        {canRetry ? (
          <button
            type="button"
            className="diagnostics__retry"
            disabled={retrying}
            onClick={onRetry}
          >
            {retrying ? '正在重试…' : '重试本次构建'}
          </button>
        ) : null}
      </div>

      {buildError ? (
        <div className="diagnostics__current-error" role="alert">
          <div className="diagnostics__error-heading">
            <code>{buildError.code}</code>
            <span>{buildError.retryable ? '可重试' : '不可重试'}</span>
          </div>
          <p>{buildError.message}</p>
          <div className="diagnostics__meta">失败阶段：{buildError.stage}</div>
        </div>
      ) : null}

      <div className="diagnostics__section">
        <h3 className="diagnostics__section-title">ArtifactVerifier 检查</h3>
        {!version ? (
          <p className="diagnostics__empty">暂无已保存版本，因此没有可展示的校验结果。</p>
        ) : (
          <ul className="diagnostics__checks">
            {version.verification.checks.map((check) => (
              <li
                key={check.id}
                className={`diagnostics__check diagnostics__check--${check.passed ? 'passed' : 'failed'}`}
              >
                <span className="diagnostics__check-status">
                  {check.passed ? '通过' : '失败'}
                </span>
                <code className="diagnostics__check-id">{check.id}</code>
                <span className="diagnostics__check-message">{check.message}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="diagnostics__section">
        <h3 className="diagnostics__section-title">失败事件</h3>
        {failedEvents.length === 0 ? (
          <p className="diagnostics__empty">当前 Attempt 没有记录失败事件。</p>
        ) : (
          <ul className="diagnostics__issues">
            {failedEvents.map((event) => (
              <li key={event.id} className="diagnostics__issue diagnostics__issue--failed">
                <time dateTime={event.createdAt}>{formatTime(event.createdAt)}</time>
                <code>{event.errorCode}</code>
                <span>{event.stage}</span>
                <p>{event.summary}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="diagnostics__section">
        <h3 className="diagnostics__section-title">运行时错误</h3>
        {runtimeErrors.length === 0 ? (
          <p className="diagnostics__empty">尚未收到运行时错误。</p>
        ) : (
          <ul className="diagnostics__issues">
            {runtimeErrors.map((error) => (
              <li key={error.id} className="diagnostics__issue diagnostics__issue--runtime">
                <time dateTime={error.createdAt}>{formatTime(error.createdAt)}</time>
                <p>{error.message}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!hasFailure ? (
        <p className="diagnostics__healthy" role="status">
          当前没有记录失败事件或运行时错误。
        </p>
      ) : null}
    </section>
  )
}
