import Link from 'next/link'

import type { Project } from '@/domain/project'

import { formatRelativeTime, statusForPhase } from './dashboard-lib'

type ProjectCardProps = {
  project: Project
  /** 当前版本徽章文案（如 `v2`）；无版本时为 null，显示“草稿”。 */
  versionLabel: string | null
}

/** ProjectCard（§4.5）：标题、更新时间、当前版本、状态徽章；整卡可点击。 */
export function ProjectCard({ project, versionLabel }: ProjectCardProps) {
  const status = statusForPhase(project.phase)

  return (
    <Link className="project-card" href={`/project/${project.id}`}>
      <div className="project-card__title">{project.title}</div>
      <div className="project-card__time">更新于 {formatRelativeTime(project.updatedAt)}</div>
      <div className="project-card__meta">
        <span className="version-tag">{versionLabel ?? '草稿'}</span>
        <span className={`badge badge--${status.tone}`}>
          {status.pulse ? <span className="badge__dot" aria-hidden="true" /> : null}
          {status.label}
        </span>
      </div>
    </Link>
  )
}
