import type { ProjectPhase } from '@/domain/project'
import { MAX_PROMPT_LENGTH, type ThemeIntent } from '@/domain/product-plan'
import { activityRegistrationPrompt } from '@/test-fixtures/activity-registration'
import { inventoryPrompt } from '@/test-fixtures/inventory'
import { taskListPrompt } from '@/test-fixtures/task-list'

/** Dashboard 输入校验：与设计文档 §4.3 invalid-input 文案保持一致。 */
export const PROMPT_MIN_LENGTH = 10
export const PROMPT_MAX_LENGTH = MAX_PROMPT_LENGTH

export const INVALID_INPUT_MESSAGE = `请输入至少 ${PROMPT_MIN_LENGTH} 个字符的具体需求`
export const TOO_LONG_INPUT_MESSAGE = `需求描述过长，请控制在 ${PROMPT_MAX_LENGTH} 字以内`

/**
 * 主题偏好（单选）。它只会传给 PlannerInput.themePreference，
 * 不代表业务模板、示例 Prompt 或预置应用类型。
 */
export const THEME_PREFERENCE_CHIPS = [
  { id: 'neutral', label: '中性' },
  { id: 'professional', label: '专业' },
  { id: 'warm', label: '暖色' },
  { id: 'playful', label: '活泼' },
] as const

export type ThemePreferenceId = (typeof THEME_PREFERENCE_CHIPS)[number]['id']

export type NewProjectComposerState = {
  prompt: string
  inputError: null
  selectedTheme: ThemePreferenceId
}

/** 新建项目入口始终回到干净的 Composer 草稿。 */
export function createNewProjectComposerState(): NewProjectComposerState {
  return {
    prompt: '',
    inputError: null,
    selectedTheme: THEME_PREFERENCE_CHIPS[0].id,
  }
}

/** 本地项目尚未加载完成或已有创建任务时，不允许再次开始新项目。 */
export function isNewProjectActionDisabled({
  creating,
  loading,
}: {
  creating: boolean
  loading: boolean
}): boolean {
  return creating || loading
}

/**
 * 主题选项 → PlannerInput.themePreference 映射。当前只提供舒适密度，
 * 与产品规格默认的 neutral / comfortable 保持一致；颜色预设由用户明确选择。
 */
export const THEME_PREFERENCES: Record<ThemePreferenceId, ThemeIntent> = {
  neutral: { preset: 'neutral', density: 'comfortable' },
  professional: { preset: 'professional', density: 'comfortable' },
  warm: { preset: 'warm', density: 'comfortable' },
  playful: { preset: 'playful', density: 'comfortable' },
}

export type ExamplePrompt = {
  icon: string
  title: string
  description: string
  prompt: string
}

/** 固定三张示例卡（§4.4；文案以 mockup dashboard-v2.html 为准）。 */
export const EXAMPLE_PROMPTS: readonly ExamplePrompt[] = [
  {
    icon: '✓',
    title: '活动报名管理',
    description: '记录姓名、手机号和参与状态，可编辑、删除、按状态筛选，并显示总人数。',
    prompt: activityRegistrationPrompt,
  },
  {
    icon: '☰',
    title: '通用任务列表',
    description: '包含标题、截止日期、优先级与完成状态，支持搜索、筛选并显示未完成数量。',
    prompt: taskListPrompt,
  },
  {
    icon: '▦',
    title: '库存清单',
    description: '管理物品名称、SKU、数量、分类和是否有货，支持搜索、筛选、编辑和删除。',
    prompt: inventoryPrompt,
  },
]

const MINUTE_MS = 60_000
const DAY_MS = 86_400_000

/** 相对时间：刚刚 / n 分钟前 / n 小时前 / 昨天 HH:MM / n 天前 / 上周 / M 月 D 日。 */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return ''

  const diffMs = now.getTime() - then.getTime()
  if (diffMs < MINUTE_MS) return '刚刚'

  const minutes = Math.floor(diffMs / MINUTE_MS)
  if (minutes < 60) return `${minutes} 分钟前`

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (then.getTime() >= startOfToday) return `${Math.floor(minutes / 60)} 小时前`

  const hhmm = `${String(then.getHours()).padStart(2, '0')}:${String(then.getMinutes()).padStart(2, '0')}`
  if (then.getTime() >= startOfToday - DAY_MS) return `昨天 ${hhmm}`

  const days = Math.floor((startOfToday - then.getTime()) / DAY_MS) + 1
  if (days < 7) return `${days} 天前`
  if (days < 14) return '上周'
  return `${then.getMonth() + 1} 月 ${then.getDate()} 日`
}

export type StatusTone = 'accent' | 'success' | 'warning' | 'danger' | 'muted'

export type StatusBadge = {
  label: string
  tone: StatusTone
  /** 进行中状态在文字前加 6px 脉冲圆点（§4.8）。 */
  pulse: boolean
}

/**
 * BuildStatus 徽章固定映射（§4.8，禁止自由发挥文案）。
 * retrying/cancelling 归入「构建中」；cancelled 无对应行，归入 idle 的「草稿」。
 */
export function statusForPhase(phase: ProjectPhase): StatusBadge {
  switch (phase) {
    case 'planning':
      return { label: '计划中', tone: 'accent', pulse: true }
    case 'building':
      return { label: '构建中', tone: 'accent', pulse: true }
    case 'verifying':
      return { label: '校验中', tone: 'accent', pulse: true }
    case 'preview_handshake':
      return { label: '预览握手中', tone: 'accent', pulse: true }
    case 'saving':
      return { label: '保存中', tone: 'accent', pulse: true }
    case 'retrying':
    case 'cancelling':
      return { label: '构建中', tone: 'accent', pulse: true }
    case 'awaiting_plan_approval':
      return { label: '计划待确认', tone: 'warning', pulse: false }
    case 'ready':
      return { label: '运行中', tone: 'success', pulse: false }
    case 'failed':
      return { label: '构建失败', tone: 'danger', pulse: false }
    case 'interrupted':
      return { label: '已中断', tone: 'warning', pulse: false }
    case 'draft':
    case 'cancelled':
      return { label: '草稿', tone: 'muted', pulse: false }
  }
}

/** 从用户 Prompt 派生一个侧边栏友好的项目标题（Planner 产物落库后会被替换）。 */
export function deriveTitleFromPrompt(prompt: string): string {
  const firstLine = prompt.trim().split(/\r?\n/, 1)[0]?.trim() ?? ''
  if (!firstLine) return '未命名应用'
  return firstLine.length > 40 ? `${firstLine.slice(0, 40)}…` : firstLine
}
