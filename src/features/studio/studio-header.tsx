import { useEffect, useState } from 'react'
import Link from 'next/link'

import type { ProjectPhase } from '@/domain/project'
import { statusForPhase } from '@/features/dashboard/dashboard-lib'

const STOPPABLE_PHASES: ReadonlySet<ProjectPhase> = new Set([
  'planning',
  'building',
  'preview_handshake',
])

type StudioHeaderProps = {
  title: string
  phase: ProjectPhase
  versionLabel: string
  stopping: boolean
  onStop: () => void
}

/** StudioHeader（§4.6）：项目标识 + 全局状态 + Stop + 存储说明入口。 */
export function StudioHeader({ title, phase, versionLabel, stopping, onStop }: StudioHeaderProps) {
  const status = statusForPhase(phase)
  const [storageOpen, setStorageOpen] = useState(false)

  useEffect(() => {
    if (!storageOpen) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setStorageOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [storageOpen])

  return (
    <header className="studio-header">
      <Link className="icon-btn" href="/" aria-label="返回项目列表">
        ←
      </Link>
      <span className="studio-header__name">{title}</span>
      <span className="version-tag">{versionLabel}</span>
      <span className={`badge badge--${status.tone}`}>
        {status.pulse ? <span className="badge__dot" aria-hidden="true" /> : null}
        {status.label}
      </span>
      <div className="studio-header__right">
        {STOPPABLE_PHASES.has(phase) ? (
          <button
            type="button"
            className="btn-secondary btn-secondary--danger"
            disabled={stopping}
            onClick={onStop}
          >
            {stopping ? '正在停止…' : '停止'}
          </button>
        ) : null}
        <button
          type="button"
          className="icon-btn"
          aria-label="了解数据存储方式"
          aria-expanded={storageOpen}
          onClick={() => setStorageOpen((open) => !open)}
        >
          ⛁
        </button>
      </div>
      {storageOpen ? (
        <>
          <div className="popover-overlay" onClick={() => setStorageOpen(false)} />
          <div className="storage-popover" role="note">
            项目、版本与应用数据仅保存在当前浏览器的 IndexedDB
            中；清除浏览器数据会删除它们。已生成的应用和本地数据可在当前浏览器离线操作；创建或修改应用仍需要连接 AI 服务。
          </div>
        </>
      ) : null}
    </header>
  )
}
