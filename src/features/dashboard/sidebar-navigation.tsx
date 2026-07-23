import Link from 'next/link'

import type { ProjectPhase } from '@/domain/project'

import { BrandLogo } from './brand-logo'
import { formatRelativeTime, statusForPhase } from './dashboard-lib'

export type SidebarProject = {
  id: string
  title: string
  updatedAt: string
  phase: ProjectPhase
}

type SidebarNavigationProps = {
  projects: SidebarProject[]
  loading: boolean
  /** creating 期间禁用新建入口，避免重复提交。 */
  newProjectDisabled: boolean
  onNewProject: () => void
  /** fixed = 常规侧边栏；drawer = 窄屏顶栏菜单点开的抽屉浮层。 */
  variant?: 'fixed' | 'drawer'
  /** 抽屉模式下点击任意导航后关闭抽屉。 */
  onNavigate?: () => void
}

/** SidebarNavigation（§4.2）：品牌入口、新建项目、项目列表导航。 */
export function SidebarNavigation({
  projects,
  loading,
  newProjectDisabled,
  onNewProject,
  variant = 'fixed',
  onNavigate,
}: SidebarNavigationProps) {
  const className = variant === 'drawer' ? 'sidebar sidebar--drawer' : 'sidebar'

  return (
    <aside
      className={className}
      role={variant === 'drawer' ? 'dialog' : undefined}
      aria-modal={variant === 'drawer' ? true : undefined}
      aria-label={variant === 'drawer' ? '项目导航' : undefined}
    >
      <BrandLogo />
      <button
        type="button"
        className="btn-primary sidebar__new-button"
        aria-label="新建项目"
        disabled={newProjectDisabled}
        onClick={onNewProject}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        <span className="sidebar__new-text">新建项目</span>
      </button>
      <div className="sidebar__label">项目</div>
      <nav aria-label="项目导航" style={{ display: 'contents' }}>
        <ul className="sidebar__list">
          {!loading && projects.length === 0 ? (
            <li className="sidebar__empty">还没有项目</li>
          ) : (
            projects.map((project) => (
              <li key={project.id}>
                <Link
                  className="sidebar__link"
                  href={`/project/${project.id}`}
                  onClick={onNavigate}
                >
                  <span className="sidebar__name">{project.title}</span>
                  <span className="sidebar__time">{formatRelativeTime(project.updatedAt)}</span>
                </Link>
              </li>
            ))
          )}
        </ul>
      </nav>
      {/* 平板折叠态（768–1023px）仅显示状态点，hover/focus 展开完整列表 */}
      <div className="sidebar__dots" aria-hidden="true">
        {projects.map((project) => (
          <span
            key={project.id}
            className={`sidebar__dot sidebar__dot--${statusForPhase(project.phase).tone}`}
          />
        ))}
      </div>
      <div className="sidebar__foot">数据仅保存在当前浏览器</div>
    </aside>
  )
}
