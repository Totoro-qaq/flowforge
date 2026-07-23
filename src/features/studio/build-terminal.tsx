import type { BuildStage } from '@/domain/errors'
import type { BuildAttempt, BuildAttemptStatus } from '@/domain/project'
import type { RunEventStatus } from '@/domain/run-event'

const STAGE_LABELS: Record<BuildStage, string> = {
  planner: 'Planner',
  architect: 'Architect',
  app_compiler: 'App Compiler',
  artifact_verifier: 'Artifact Verifier',
  preview_handshake: 'Preview Handshake',
  save: '保存版本',
}

const ATTEMPT_STATUS_LABELS: Record<BuildAttemptStatus, string> = {
  running: '运行中',
  failed: '失败',
  completed: '已完成',
  cancelled: '已取消',
  interrupted: '已中断',
}

const EVENT_STATUS_LABELS: Record<RunEventStatus, string> = {
  started: '开始',
  completed: '完成',
  failed: '失败',
  cancelled: '取消',
  interrupted: '中断',
}

type BuildTerminalProps = {
  latestAttempt: BuildAttempt | null
}

function formatDuration(durationMs: number | undefined): string {
  if (durationMs === undefined) return '未记录'
  if (durationMs < 1_000) return `${durationMs} ms`
  return `${(durationMs / 1_000).toFixed(2)} s`
}

function attemptDuration(attempt: BuildAttempt): string {
  if (!attempt.finishedAt) return '进行中'
  const durationMs = Date.parse(attempt.finishedAt) - Date.parse(attempt.startedAt)
  return Number.isFinite(durationMs) && durationMs >= 0
    ? formatDuration(durationMs)
    : '未记录'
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

/** Read-only terminal backed only by persisted BuildAttempt and RunEvent data. */
export function BuildTerminal({ latestAttempt }: BuildTerminalProps) {
  return (
    <section className="build-terminal" aria-labelledby="build-terminal-title">
      <div className="build-terminal__head">
        <h2 id="build-terminal-title" className="build-terminal__title">
          构建终端 · 程序事件
        </h2>
      </div>

      {!latestAttempt ? (
        <div className="build-terminal__empty">
          暂无构建记录。开始一次构建后，这里会显示真实程序事件。
        </div>
      ) : (
        <>
          <dl className="build-terminal__summary">
            <div className="build-terminal__metric">
              <dt>阶段</dt>
              <dd>{STAGE_LABELS[latestAttempt.stage]}</dd>
            </div>
            <div className="build-terminal__metric">
              <dt>状态</dt>
              <dd>{ATTEMPT_STATUS_LABELS[latestAttempt.status]}</dd>
            </div>
            <div className="build-terminal__metric">
              <dt>总耗时</dt>
              <dd>{attemptDuration(latestAttempt)}</dd>
            </div>
            <div className="build-terminal__metric">
              <dt>错误码</dt>
              <dd>{latestAttempt.errorCode ?? '无'}</dd>
            </div>
          </dl>

          {latestAttempt.events.length === 0 ? (
            <div className="build-terminal__empty">
              此次构建尚未记录阶段事件。
            </div>
          ) : (
            <ol className="build-terminal__events" aria-label="构建事件">
              {latestAttempt.events.map((event) => (
                <li
                  key={event.id}
                  className={`build-terminal__event build-terminal__event--${event.status}`}
                >
                  <time className="build-terminal__time" dateTime={event.createdAt}>
                    {formatTime(event.createdAt)}
                  </time>
                  <span className="build-terminal__stage">{STAGE_LABELS[event.stage]}</span>
                  <span className="build-terminal__status">
                    {EVENT_STATUS_LABELS[event.status]}
                  </span>
                  <span className="build-terminal__message">{event.summary}</span>
                  <span className="build-terminal__duration">
                    {formatDuration(event.durationMs)}
                  </span>
                  {event.errorCode ? (
                    <code className="build-terminal__error-code">{event.errorCode}</code>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  )
}
