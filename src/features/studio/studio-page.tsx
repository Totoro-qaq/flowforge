'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'

import type { ProductPlan } from '@/domain/product-plan'
import type { BuildAttempt, Project, Version } from '@/domain/project'

import { AgentTimeline } from './agent-timeline'
import { AppViewer } from './app-viewer'
import { PlanReviewPanel } from './plan-review-panel'
import { StudioComposer } from './studio-composer'
import { StudioHeader } from './studio-header'
import { ERROR_STAGE_LABELS, deriveTimeline, detectLocale } from './studio-lib'
import { buildPlannerInput, getStudioRuntime, takePendingPlan } from './studio-runtime'

type LoadState = 'loading' | 'ready' | 'not-found' | 'storage-error'

const ACTIVE_PHASES: ReadonlySet<Project['phase']> = new Set([
  'planning',
  'building',
  'verifying',
  'preview_handshake',
  'saving',
  'retrying',
  'cancelling',
])

type NarrowTab = 'activity' | 'stage' | 'code'

export function StudioPage({ projectId }: { projectId: string }) {
  const [runtime] = useState(() => getStudioRuntime())

  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [project, setProject] = useState<Project | null>(null)
  const [version, setVersion] = useState<Version | null>(null)
  const [latestAttempt, setLatestAttempt] = useState<BuildAttempt | null>(null)
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [composerError, setComposerError] = useState<string | null>(null)
  const [narrowTab, setNarrowTab] = useState<NarrowTab>('stage')

  const autoStartedRef = useRef(false)
  const lastRevisionRef = useRef<string | null>(null)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)

  const refresh = useCallback(async () => {
    try {
      const nextProject = await runtime.projects.getProject(projectId)
      if (!nextProject) {
        setProject(null)
        setVersion(null)
        setLatestAttempt(null)
        setLoadState('not-found')
        return
      }
      const [nextVersion, attempts] = await Promise.all([
        nextProject.currentVersionId
          ? runtime.versions.getVersion(nextProject.currentVersionId).catch(() => null)
          : Promise.resolve(null),
        runtime.projects.listBuildAttempts(projectId),
      ])
      const nextAttempt = attempts[0] ?? null
      setProject(nextProject)
      setVersion(nextVersion)
      setLatestAttempt(nextAttempt)
      if (nextAttempt?.kind === 'revision') {
        lastRevisionRef.current = nextAttempt.prompt
      }
      setLoadState('ready')
    } catch {
      setLoadState('storage-error')
    }
  }, [projectId, runtime])

  const runAction = useCallback(
    async (action: () => Promise<unknown>) => {
      setRunning(true)
      try {
        await action()
      } catch {
        // BuildError 已由 RunCoordinator 原子持久化（failAttempt/cancelAttempt），
        // refresh 后以 failed/cancelled 阶段呈现，不在此处另造错误文案。
      } finally {
        setRunning(false)
        void refresh()
      }
    },
    [refresh],
  )

  // 启动：恢复遗留 interrupted → 初次加载
  useEffect(() => {
    void (async () => {
      try {
        await runtime.coordinator.markInterrupted()
      } catch {
        // 存储问题由 refresh 的 storage-error 态呈现
      }
      await refresh()
    })()
  }, [projectId, runtime, refresh])

  // draft 项目自动发起 Planner 阶段（Dashboard 创建后跳转来的正常路径）
  useEffect(() => {
    if (loadState !== 'ready' || !project || project.phase !== 'draft') return
    if (autoStartedRef.current) return
    autoStartedRef.current = true
    const pending = takePendingPlan(projectId)
    const input =
      pending ??
      buildPlannerInput({ prompt: project.initialPrompt, locale: detectLocale(project.initialPrompt) })
    void runAction(() => runtime.coordinator.planProject(projectId, input))
  }, [loadState, project, projectId, runtime, runAction])

  // 构建期间轮询持久化 phase，驱动 AgentTimeline 真实进度
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => {
      void refresh()
    }, 900)
    return () => clearInterval(timer)
  }, [running, refresh])

  const startPlanningWith = useCallback(
    (prompt: string) =>
      runAction(() =>
        runtime.coordinator.planProject(
          projectId,
          buildPlannerInput({ prompt, locale: detectLocale(prompt) }),
        ),
      ),
    [projectId, runtime, runAction],
  )

  const handleApprovePlan = useCallback(
    (plan: ProductPlan) =>
      runAction(async () => {
        await runtime.coordinator.approvePlan(projectId, plan)
        await runtime.coordinator.buildApprovedPlan(projectId)
      }),
    [projectId, runtime, runAction],
  )

  const handleComposerSubmit = useCallback(
    (text: string) => {
      if (!project || running) return
      const trimmed = text.trim()
      if (trimmed.length < 2) {
        setComposerError('请输入具体需求。')
        return
      }
      setComposerError(null)
      if (project.currentVersionId) {
        lastRevisionRef.current = trimmed
        void runAction(() =>
          runtime.coordinator.reviseCurrentVersion({ projectId, revisionPrompt: trimmed }),
        )
      } else if (project.approvedPlan) {
        void runAction(() => runtime.coordinator.buildApprovedPlan(projectId))
      } else {
        void startPlanningWith(trimmed)
      }
    },
    [project, running, projectId, runtime, runAction, startPlanningWith],
  )

  const handleRetry = useCallback(() => {
    if (!project || running) return
    if (project.currentVersionId) {
      const prompt = lastRevisionRef.current
      if (!prompt) {
        setComposerError('请在下方输入框补充修改要求后重新发送。')
        composerRef.current?.focus()
        return
      }
      void runAction(() => runtime.coordinator.reviseCurrentVersion({ projectId, revisionPrompt: prompt }))
    } else if (project.approvedPlan) {
      void runAction(() => runtime.coordinator.buildApprovedPlan(projectId))
    } else {
      void startPlanningWith(project.initialPrompt)
    }
  }, [project, running, projectId, runtime, runAction, startPlanningWith])

  const handleStop = useCallback(() => {
    setStopping(true)
    void runtime.coordinator.stop(projectId).finally(() => {
      setStopping(false)
      void refresh()
    })
  }, [projectId, runtime, refresh])

  /* ---------- 加载/异常态 ---------- */

  if (loadState === 'loading') {
    return (
      <div className="studio-shell">
        <div className="studio-loading" aria-busy="true">
          <span className="spinner spinner--page" aria-hidden="true" />
          <span>正在读取项目…</span>
        </div>
      </div>
    )
  }

  if (loadState === 'not-found') {
    return (
      <div className="studio-shell">
        <div className="empty-state">
          <div className="empty-state__icon" aria-hidden="true">
            ◇
          </div>
          <div className="empty-state__title">项目不存在或已被清除</div>
          <div className="empty-state__desc">本地数据仅保存在当前浏览器。</div>
          <Link className="btn-secondary" href="/" style={{ marginTop: 16, display: 'inline-flex', alignItems: 'center' }}>
            返回项目列表
          </Link>
        </div>
      </div>
    )
  }

  if (loadState === 'storage-error' || !project) {
    return (
      <div className="studio-shell">
        <div className="studio-shell__stage-pad">
          <div className="error-banner" role="alert">
            <span className="error-banner__icon" aria-hidden="true">
              ✕
            </span>
            <div className="error-banner__body">
              <div className="error-banner__title">本地存储不可用</div>
              <div className="error-banner__desc">
                项目暂时无法读取。可以重试，或检查浏览器是否禁用了 IndexedDB。
              </div>
              <button type="button" className="error-banner__retry" onClick={() => void refresh()}>
                重试
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  /* ---------- 正常态 ---------- */

  const phase = project.phase
  const versionLabel = version ? `v${version.number}` : '草稿'
  const timeline = deriveTimeline(project, version)
  const composerDisabled =
    running || stopping || ACTIVE_PHASES.has(phase) || phase === 'awaiting_plan_approval'

  const stageLabel = ERROR_STAGE_LABELS[project.lastError?.stage ?? 'architect']
  const showFailure = phase === 'failed' && project.lastError
  const showInterrupted = phase === 'interrupted'
  const showCancelled = phase === 'cancelled'

  const middleTabLabel = phase === 'awaiting_plan_approval' ? '计划' : '预览'
  const requestedPane = narrowTab === 'code' ? 'code' : narrowTab === 'stage' ? 'preview' : undefined

  return (
    <div className="studio-shell" data-tab={narrowTab}>
      <StudioHeader
        title={project.title}
        phase={phase}
        versionLabel={versionLabel}
        stopping={stopping}
        onStop={handleStop}
      />

      <nav className="narrow-tabs" aria-label="面板切换">
        <button
          type="button"
          className={narrowTab === 'activity' ? 'narrow-tabs__btn narrow-tabs__btn--on' : 'narrow-tabs__btn'}
          aria-pressed={narrowTab === 'activity'}
          onClick={() => setNarrowTab('activity')}
        >
          动态
        </button>
        <button
          type="button"
          className={narrowTab === 'stage' ? 'narrow-tabs__btn narrow-tabs__btn--on' : 'narrow-tabs__btn'}
          aria-pressed={narrowTab === 'stage'}
          onClick={() => setNarrowTab('stage')}
        >
          {middleTabLabel}
        </button>
        <button
          type="button"
          className={narrowTab === 'code' ? 'narrow-tabs__btn narrow-tabs__btn--on' : 'narrow-tabs__btn'}
          aria-pressed={narrowTab === 'code'}
          disabled={!version}
          onClick={() => setNarrowTab('code')}
        >
          代码
        </button>
      </nav>

      <div className="studio-shell__body">
        <AgentTimeline
          nodes={timeline}
          doneSummary={phase === 'ready' && version ? `构建完成 · 当前 Version ${version.number}` : null}
          latestAttempt={latestAttempt}
        />

        <main className="stage" aria-label="项目工作区">
          {phase === 'awaiting_plan_approval' && project.draftPlan ? (
            <PlanReviewPanel
              plan={project.draftPlan}
              approving={running}
              onApprove={(plan) => void handleApprovePlan(plan)}
            />
          ) : ACTIVE_PHASES.has(phase) || phase === 'draft' ? (
            <div className="stage-loading">
              <span className="spinner spinner--lg" aria-hidden="true" />
              <span className="stage-loading__text">
                {phase === 'planning' || phase === 'draft' ? '正在生成产品计划…' : '正在构建应用…'}
              </span>
              <span className="stage-loading__hint">各阶段进度见左侧构建流水线</span>
            </div>
          ) : (
            <div className="stage__viewer-wrap">
              {showFailure ? (
                <div className="error-state" role="alert">
                  <span className="error-state__icon" aria-hidden="true">
                    ✕
                  </span>
                  <div className="error-state__body">
                    <div className="error-state__title">构建在{stageLabel}失败</div>
                    <div className="error-state__detail">{project.lastError!.message}</div>
                    <div className="error-state__actions">
                      {project.lastError!.retryable ? (
                        <button type="button" className="btn-primary" disabled={running} onClick={handleRetry}>
                          重试
                        </button>
                      ) : null}
                      {version ? (
                        <span className="error-state__note">当前 {versionLabel} 仍可正常使用</span>
                      ) : (
                        <span className="error-state__note">可在下方修改需求后重新发送</span>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
              {showInterrupted ? (
                <div className="notice-banner">
                  ⏸ 上一次构建因页面关闭而中断。
                  <button type="button" className="notice-banner__action" disabled={running} onClick={handleRetry}>
                    继续构建
                  </button>
                </div>
              ) : null}
              {showCancelled ? (
                <div className="notice-banner">■ 构建已停止。可在下方修改要求后重新发起。</div>
              ) : null}
              <AppViewer
                projectId={projectId}
                version={version}
                records={runtime.records}
                requestedPane={requestedPane}
                attempt={latestAttempt}
                buildError={project.lastError}
                onRetry={project.lastError?.retryable ? handleRetry : undefined}
                retrying={running}
              />
            </div>
          )}
        </main>
      </div>

      <StudioComposer
        phase={phase}
        disabled={composerDisabled}
        busy={running}
        hasVersion={Boolean(version)}
        versionLabel={version ? versionLabel : null}
        error={composerError}
        draftKey={`flowforge:composer-draft:${projectId}`}
        textareaRef={composerRef}
        onSubmit={handleComposerSubmit}
      />

      {/* PreviewHandshakeGate 的隐藏候选 iframe 容器；callback ref 保证正常态分支挂载后再登记 */}
      <div
        ref={(element) => {
          if (element) runtime.previewHandshake.mount(element)
        }}
        aria-hidden="true"
        style={{ display: 'contents' }}
      />
    </div>
  )
}
