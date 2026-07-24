'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

import type { Project } from '@/domain/project'
import { PersistenceError } from '@/persistence/db'
import { ProjectRepository } from '@/persistence/project-repository'
import { VersionRepository } from '@/persistence/version-repository'
import { detectLocale } from '@/features/studio/studio-lib'
import {
  buildPlannerInput,
  getStudioRuntime,
  rememberPendingPlan,
} from '@/features/studio/studio-runtime'

import { BrandLogo } from './brand-logo'
import {
  INVALID_INPUT_MESSAGE,
  PROMPT_MAX_LENGTH,
  PROMPT_MIN_LENGTH,
  THEME_PREFERENCES,
  THEME_PREFERENCE_CHIPS,
  TOO_LONG_INPUT_MESSAGE,
  createNewProjectComposerState,
  deriveTitleFromPrompt,
  isNewProjectActionDisabled,
  type ThemePreferenceId,
} from './dashboard-lib'
import { ExamplePromptList } from './example-prompt-list'
import { HeroComposer } from './hero-composer'
import { ProjectCard } from './project-card'
import { SidebarNavigation } from './sidebar-navigation'

type LoadState = 'loading' | 'ready' | 'storage-error'

const STORAGE_ERROR_TITLE = '本地存储不可用'
const STORAGE_ERROR_DESC =
  '项目与历史记录暂时无法读取或保存。可以重试，或检查浏览器是否禁用了 IndexedDB；清除浏览器数据会删除本地项目。'

/**
 * Dashboard（/）— v2 氛围版。
 * 数据读取统一经由 ProjectRepository / VersionRepository（IndexedDB 只能浏览器侧访问）。
 */
export function DashboardPage() {
  const router = useRouter()

  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [projects, setProjects] = useState<Project[]>([])
  const [versionLabels, setVersionLabels] = useState<Record<string, string | null>>({})

  const [prompt, setPrompt] = useState('')
  const [selectedTheme, setSelectedTheme] = useState<ThemePreferenceId>(THEME_PREFERENCE_CHIPS[0].id)
  const [creating, setCreating] = useState(false)
  const [inputError, setInputError] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)

  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const menuButtonRef = useRef<HTMLButtonElement | null>(null)
  const restoreMenuFocusRef = useRef(true)

  const loadProjects = useCallback(async () => {
    setLoadState('loading')
    try {
      const repository = new ProjectRepository()
      // 产品规格 §3.7：应用启动时将遗留 running Attempt 原子转换为 interrupted。
      await repository.markInterrupted()
      const list = await repository.listProjects()

      const versions = new VersionRepository()
      const entries = await Promise.all(
        list.map(async (project) => {
          if (!project.currentVersionId) return [project.id, null] as const
          const version = await versions.getVersion(project.currentVersionId).catch(() => null)
          return [project.id, version ? `v${version.number}` : null] as const
        }),
      )

      setProjects(list)
      setVersionLabels(Object.fromEntries(entries))
      setLoadState('ready')
    } catch {
      setProjects([])
      setVersionLabels({})
      setLoadState('storage-error')
    }
  }, [])

  useEffect(() => {
    void loadProjects()
  }, [loadProjects])

  // 窄屏抽屉：打开后转移并约束焦点，Esc / 关闭后回到触发按钮。
  useEffect(() => {
    if (!drawerOpen) return
    const drawer = document.querySelector<HTMLElement>('.sidebar--drawer')
    const focusable = drawer
      ? Array.from(
          drawer.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        )
      : []
    focusable[0]?.focus()

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setDrawerOpen(false)
        return
      }
      if (event.key !== 'Tab' || focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (restoreMenuFocusRef.current) {
        menuButtonRef.current?.focus()
      }
      restoreMenuFocusRef.current = true
    }
  }, [drawerOpen])

  const handleNewProject = useCallback(() => {
    const nextComposer = createNewProjectComposerState()
    setPrompt(nextComposer.prompt)
    setInputError(nextComposer.inputError)
    setSelectedTheme(nextComposer.selectedTheme)
    window.scrollTo({ top: 0, behavior: 'smooth' })

    // 等待状态更新和移动端抽屉卸载完成，再把焦点交给 Composer。
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus()
    })
  }, [])

  const handlePickExample = useCallback(
    (examplePrompt: string) => {
      setPrompt(examplePrompt)
      setInputError(null)
      textareaRef.current?.focus()
    },
    [],
  )

  const handleSubmit = useCallback(async () => {
    if (creating) return

    const trimmed = prompt.trim()
    if (trimmed.length < PROMPT_MIN_LENGTH) {
      setInputError(INVALID_INPUT_MESSAGE)
      textareaRef.current?.focus()
      return
    }
    if (trimmed.length > PROMPT_MAX_LENGTH) {
      setInputError(TOO_LONG_INPUT_MESSAGE)
      textareaRef.current?.focus()
      return
    }

    setInputError(null)
    setCreating(true)
    try {
      // 经 RunCoordinator 创建 draft 项目；主题偏好映射为 PlannerInput.themePreference，
      // 暂存为 pendingPlan，跳转后由 Studio 自动发起 Planner 阶段。
      const themePreference = THEME_PREFERENCES[selectedTheme]
      const locale = detectLocale(trimmed)
      const coordinator = getStudioRuntime().coordinator
      const project = await coordinator.createProject({
        prompt: trimmed,
        locale,
        themePreference,
        title: deriveTitleFromPrompt(trimmed),
      })
      rememberPendingPlan(project.id, buildPlannerInput({ prompt: trimmed, locale, themePreference }))
      router.push(`/project/${project.id}`)
    } catch (error) {
      setCreating(false)
      if (error instanceof PersistenceError) {
        setLoadState('storage-error')
      } else {
        setInputError('创建项目失败，请重试。')
      }
    }
  }, [creating, prompt, router, selectedTheme])

  const sidebarProjects = projects.map((project) => ({
    id: project.id,
    title: project.title,
    updatedAt: project.updatedAt,
    phase: project.phase,
  }))
  const newProjectDisabled = isNewProjectActionDisabled({
    creating,
    loading: loadState === 'loading',
  })

  return (
    <>
      {/* 氛围层：暖色极光，纯装饰 */}
      <div className="aurora" aria-hidden="true">
        <div className="aurora__blob aurora__blob--1" />
        <div className="aurora__blob aurora__blob--2" />
        <div className="aurora__blob aurora__blob--3" />
        <div className="aurora__blob aurora__blob--4" />
      </div>

      {/* 窄屏顶栏（<768px 显示） */}
      <header className="topbar">
        <button
          ref={menuButtonRef}
          type="button"
          className="topbar__menu"
          aria-label="打开项目导航"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
        >
          ☰
        </button>
        <BrandLogo />
      </header>

      <SidebarNavigation
        projects={sidebarProjects}
        loading={loadState === 'loading'}
        newProjectDisabled={newProjectDisabled}
        onNewProject={handleNewProject}
      />

      {drawerOpen ? (
        <>
          <div className="drawer-overlay" onClick={() => setDrawerOpen(false)} />
          <SidebarNavigation
            projects={sidebarProjects}
            loading={loadState === 'loading'}
            newProjectDisabled={newProjectDisabled}
            onNewProject={() => {
              restoreMenuFocusRef.current = false
              setDrawerOpen(false)
              handleNewProject()
            }}
            variant="drawer"
            onNavigate={() => setDrawerOpen(false)}
          />
        </>
      ) : null}

      <main className="dashboard-main" aria-label="项目工作区" aria-hidden={drawerOpen || undefined}>
        <div className="dashboard-main__container">
          {loadState === 'storage-error' ? (
            <div className="error-banner" role="alert">
              <span className="error-banner__icon" aria-hidden="true">
                ✕
              </span>
              <div className="error-banner__body">
                <div className="error-banner__title">{STORAGE_ERROR_TITLE}</div>
                <div className="error-banner__desc">{STORAGE_ERROR_DESC}</div>
                <button type="button" className="error-banner__retry" onClick={() => void loadProjects()}>
                  重试
                </button>
              </div>
            </div>
          ) : null}

          {loadState === 'loading' ? (
            <div className="skeleton" aria-busy="true" aria-label="正在读取本地项目">
              <div className="skeleton__block skeleton__block--hero" />
              <div className="skeleton__block skeleton__block--composer" />
              <div className="skeleton__block skeleton__block--grid" />
            </div>
          ) : (
            <>
              <HeroComposer
                value={prompt}
                onChange={(value) => {
                  setPrompt(value)
                  if (inputError) setInputError(null)
                }}
                onSubmit={() => void handleSubmit()}
                creating={creating}
                error={inputError}
                selectedTheme={selectedTheme}
                onSelectTheme={setSelectedTheme}
                textareaRef={textareaRef}
              />

              <ExamplePromptList onPick={handlePickExample} />

              <h2 className="section-title">最近项目</h2>
              {loadState === 'storage-error' ? (
                <div className="empty-state">
                  <div className="empty-state__icon" aria-hidden="true">
                    ⛁
                  </div>
                  <div className="empty-state__title">项目列表暂时无法读取</div>
                  <div className="empty-state__desc">修复本地存储后点击上方「重试」。</div>
                </div>
              ) : projects.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-state__icon" aria-hidden="true">
                    ◇
                  </div>
                  <div className="empty-state__title">还没有项目</div>
                  <div className="empty-state__desc">从上方输入框开始</div>
                </div>
              ) : (
                <div className="projects">
                  {projects.map((project) => (
                    <ProjectCard
                      key={project.id}
                      project={project}
                      versionLabel={versionLabels[project.id] ?? null}
                    />
                  ))}
                </div>
              )}

            </>
          )}
        </div>
      </main>
    </>
  )
}
