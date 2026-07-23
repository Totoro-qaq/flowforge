import type { BuildAttempt } from '@/domain/project'

import { BuildTerminal } from './build-terminal'
import type { TimelineNode } from './studio-lib'

const NODE_GLYPHS: Record<TimelineNode['state'], string> = {
  pending: '',
  running: '',
  current: '',
  done: '✓',
  failed: '✕',
  interrupted: '⏸',
}

type AgentTimelineProps = {
  nodes: TimelineNode[]
  /** ready 时显示的完成条（真实数据：版本号）。 */
  doneSummary: string | null
  latestAttempt: BuildAttempt | null
}

const NODE_KIND_LABELS: Record<TimelineNode['id'], string> = {
  planner: 'AI Agent - Planner',
  approval: '人工确认',
  architect: 'AI Agent - Architect',
  builder: '程序阶段 - Compiler',
  verifier: '程序阶段 - Verifier',
  handshake: '程序阶段 - Preview Handshake',
}

/** 构建流水线（§4.7）：颜色 + 图标 + 文字三重表达，由真实状态驱动。 */
export function AgentTimeline({ nodes, doneSummary, latestAttempt }: AgentTimelineProps) {
  return (
    <aside className="activity" aria-label="构建流水线">
      <div className="activity__title">构建流水线</div>
      <ol className="timeline">
        {nodes.map((node) => (
          <li
            key={node.id}
            className={`timeline__item timeline__item--${node.state}`}
            aria-live={node.state === 'running' || node.state === 'current' ? 'polite' : undefined}
          >
            <span className={`timeline__node timeline__node--${node.state}`} aria-hidden="true">
              {NODE_GLYPHS[node.state]}
            </span>
            <div className="timeline__name">{node.name}</div>
            <div className="timeline__desc">
              {NODE_KIND_LABELS[node.id]}：{node.desc}
            </div>
          </li>
        ))}
      </ol>
      {doneSummary ? <div className="activity__done">✓ {doneSummary}</div> : null}
      <BuildTerminal latestAttempt={latestAttempt} />
    </aside>
  )
}
