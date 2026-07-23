import type { BuildError, ErrorStage } from '@/domain/errors'
import type { PlannerInput, ProductPlan } from '@/domain/product-plan'
import type { Project, Version } from '@/domain/project'

/** 简单语言判断：含汉字为主 → zh-CN；中英混合 → mixed；否则 en。 */
export function detectLocale(text: string): PlannerInput['locale'] {
  const hasHan = /[一-鿿]/.test(text)
  const latinCount = (text.match(/[a-zA-Z]/g) ?? []).length
  if (hasHan) return latinCount > 8 ? 'mixed' : 'zh-CN'
  return 'en'
}

/** 失败阶段的可读标签（§4.16 必须指明失败阶段）。 */
export const ERROR_STAGE_LABELS: Record<ErrorStage, string> = {
  planner: '计划阶段',
  architect: '应用结构生成阶段',
  app_compiler: '编译阶段',
  artifact_verifier: '校验阶段',
  preview_handshake: '预览握手阶段',
  save: '保存阶段',
  repository: '本地存储',
}

export type TimelineNodeState =
  | 'pending'
  | 'running'
  | 'current'
  | 'done'
  | 'failed'
  | 'interrupted'

export type TimelineNode = {
  id: 'planner' | 'approval' | 'architect' | 'builder' | 'verifier' | 'handshake'
  name: string
  desc: string
  state: TimelineNodeState
}

const NODE_ORDER: TimelineNode['id'][] = [
  'planner',
  'approval',
  'architect',
  'builder',
  'verifier',
  'handshake',
]

const NODE_NAMES: Record<TimelineNode['id'], string> = {
  planner: 'Planner · 生成计划',
  approval: '等待计划确认',
  architect: 'Architect · 生成 AppSpec',
  builder: 'Builder · 编译应用',
  verifier: 'Verifier · 静态校验',
  handshake: '预览握手 · 保存版本',
}

const RUNNING_DESCS: Record<TimelineNode['id'], string> = {
  planner: '正在梳理产品范围。',
  approval: '请在右侧检查并编辑计划，确认后开始构建',
  architect: '正在生成应用结构。',
  builder: '正在编译单文件 HTML…',
  verifier: '正在校验产物安全边界与功能契约。',
  handshake: '正在等待沙箱预览就绪。',
}

function planSummary(plan: ProductPlan): string {
  return `识别 1 个实体 · ${plan.primaryEntity.fields.length} 个字段 · ${plan.features.length} 项功能`
}

function artifactKb(html: string): string {
  return `${(new TextEncoder().encode(html).length / 1024).toFixed(1)} KB`
}

/**
 * AgentTimeline 由真实 Project phase / lastError / draftPlan / Version 驱动，禁止假进度。
 * 说明：architect 与 app_compiler 在持久化 phase 上同为 building，
 * 因此 building 期间 architect 节点为 running、builder 保持 pending，是忠实于可观测状态的取舍。
 */
export function deriveTimeline(project: Project, version: Version | null): TimelineNode[] {
  const plan = project.approvedPlan ?? project.draftPlan
  const nodes = new Map<TimelineNode['id'], TimelineNode>()
  for (const id of NODE_ORDER) {
    nodes.set(id, { id, name: NODE_NAMES[id], desc: '待执行', state: 'pending' })
  }
  const set = (id: TimelineNode['id'], state: TimelineNodeState, desc?: string) => {
    const node = nodes.get(id)
    if (!node) return
    node.state = state
    if (desc !== undefined) node.desc = desc
    else if (state === 'running' || state === 'current') node.desc = RUNNING_DESCS[id]
  }
  const doneBefore = (id: TimelineNode['id']) => {
    for (const candidate of NODE_ORDER) {
      if (candidate === id) break
      nodes.get(candidate)!.state = 'done'
    }
  }

  switch (project.phase) {
    case 'draft':
      set('planner', 'pending', '待开始')
      break
    case 'planning':
      set('planner', 'running')
      break
    case 'awaiting_plan_approval':
      set('planner', 'done', plan ? planSummary(plan) : undefined)
      set('approval', 'current')
      break
    case 'building':
      doneBefore('architect')
      set('planner', 'done', plan ? planSummary(plan) : undefined)
      set('approval', 'done', '计划已确认 · 已生成不可变快照')
      set('architect', 'running')
      break
    case 'verifying':
      doneBefore('verifier')
      if (plan) set('planner', 'done', planSummary(plan))
      set('approval', 'done', '计划已确认 · 已生成不可变快照')
      set('architect', 'done', 'AppSpec 已生成并通过 Schema 校验')
      set('builder', 'done', '应用产物已编译完成')
      set('verifier', 'running')
      break
    case 'preview_handshake':
      doneBefore('handshake')
      if (plan) set('planner', 'done', planSummary(plan))
      set('approval', 'done', '计划已确认 · 已生成不可变快照')
      set('architect', 'done', 'AppSpec 已生成并通过 Schema 校验')
      set('builder', 'done', '应用产物已编译完成')
      set('verifier', 'done', '静态校验已通过')
      set('handshake', 'running')
      break
    case 'saving':
      doneBefore('handshake')
      if (plan) set('planner', 'done', planSummary(plan))
      set('approval', 'done', '计划已确认 · 已生成不可变快照')
      set('architect', 'done', 'AppSpec 已生成并通过 Schema 校验')
      set('builder', 'done', '应用产物已编译完成')
      set('verifier', 'done', '静态校验已通过')
      set('handshake', 'running', '正在原子保存可用版本。')
      break
    case 'retrying':
    case 'cancelling':
      doneBefore('architect')
      set('architect', 'running')
      break
    case 'ready':
      for (const id of NODE_ORDER) nodes.get(id)!.state = 'done'
      if (plan) set('planner', 'done', planSummary(plan))
      set('approval', 'done', '计划已确认 · 已生成不可变快照')
      set('architect', 'done', 'AppSpec 已生成并通过 Schema 校验')
      if (version) {
        set('builder', 'done', `生成单文件 HTML · ${artifactKb(version.artifactHtml)}`)
        set('verifier', 'done', `${version.verification.checks.length} 项检查全部通过`)
        set('handshake', 'done', `握手成功 · 已保存为 Version ${version.number}`)
      }
      break
    case 'failed': {
      const failedNode = nodeForStage(project.lastError)
      doneBefore(failedNode)
      if (plan) set('planner', 'done', planSummary(plan))
      if (project.approvedPlan) set('approval', 'done', '计划已确认 · 已生成不可变快照')
      set(failedNode, 'failed', project.lastError?.message ?? '阶段执行失败')
      break
    }
    case 'interrupted': {
      const interruptedNode = nodeForStage(project.lastError)
      doneBefore(interruptedNode)
      if (plan) set('planner', 'done', planSummary(plan))
      if (project.approvedPlan) set('approval', 'done', '计划已确认 · 已生成不可变快照')
      set(interruptedNode, 'interrupted', '页面关闭时已中断')
      break
    }
    case 'cancelled':
      if (plan) {
        set('planner', 'done', planSummary(plan))
        set('approval', project.approvedPlan ? 'done' : 'current',
          project.approvedPlan ? '计划已确认 · 已生成不可变快照' : undefined)
      } else {
        set('planner', 'pending', '已停止 · 可在下方重新发起')
      }
      break
  }

  return NODE_ORDER.map((id) => nodes.get(id)!)
}

function nodeForStage(error: BuildError | null): TimelineNode['id'] {
  switch (error?.stage) {
    case 'planner':
      return 'planner'
    case 'artifact_verifier':
      return 'verifier'
    case 'app_compiler':
      return 'builder'
    case 'preview_handshake':
    case 'save':
    case 'repository':
      return 'handshake'
    case 'architect':
    default:
      return 'architect'
  }
}
