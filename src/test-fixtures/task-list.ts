import type { AppSpec } from '../domain/app-spec'
import type { ProductPlan } from '../domain/product-plan'

export const taskListPrompt =
  '制作一个通用任务列表，支持新增、编辑、删除、搜索、按优先级筛选，并显示未完成任务数量。'

export const taskListPlan: ProductPlan = {
  schemaVersion: 1,
  title: '通用任务列表',
  summary: '记录待办任务、截止日期和完成情况。',
  targetUser: '需要管理个人待办的用户',
  assumptions: ['每条任务由当前浏览器中的单个用户维护。'],
  primaryEntity: {
    name: 'task',
    label: '任务',
    fields: [
      { key: 'task_title', label: '任务名称', type: 'text', required: true },
      { key: 'due_date', label: '截止日期', type: 'date', required: false },
      {
        key: 'priority',
        label: '优先级',
        type: 'select',
        required: true,
        options: ['低', '中', '高'],
      },
      { key: 'completed', label: '已完成', type: 'boolean', required: true },
    ],
  },
  preferredView: 'table',
  features: ['create', 'edit', 'delete', 'search', 'filter', 'stats'],
  themeIntent: { preset: 'neutral', density: 'comfortable' },
  acceptanceCriteria: ['可以快速记录任务。', '可以查看未完成数量。'],
  outOfScope: ['不包含多人协作。'],
}

export const taskListSpec: AppSpec = {
  schemaVersion: 1,
  title: '通用任务列表',
  description: '记录任务、截止日期、优先级和完成状态。',
  locale: 'zh-CN',
  entity: {
    id: 'task',
    singularLabel: '任务',
    pluralLabel: '任务',
    primaryFieldId: 'task_title',
    fields: [
      { id: 'task_title', label: '任务名称', type: 'text', required: true, placeholder: '输入任务名称' },
      { id: 'due_date', label: '截止日期', type: 'date', required: false },
      {
        id: 'priority',
        label: '优先级',
        type: 'select',
        required: true,
        defaultValue: 'medium',
        options: [
          { value: 'low', label: '低' },
          { value: 'medium', label: '中' },
          { value: 'high', label: '高' },
        ],
      },
      { id: 'completed', label: '已完成', type: 'boolean', required: true, defaultValue: false },
    ],
  },
  view: {
    type: 'table',
    titleFieldId: 'task_title',
    subtitleFieldId: 'due_date',
    visibleFieldIds: ['task_title', 'due_date', 'priority', 'completed'],
  },
  features: ['create', 'edit', 'delete', 'search', 'filter', 'stats'],
  stats: [
    {
      id: 'unfinished_total',
      label: '未完成',
      operation: 'count',
      filter: { fieldId: 'completed', equals: false },
    },
  ],
  copy: {
    createLabel: '新增任务',
    emptyTitle: '还没有任务',
    emptyDescription: '新增第一项任务后将在这里显示。',
  },
  themeIntent: { preset: 'neutral', density: 'comfortable' },
}

export const taskListFixture = {
  provenance: 'fixture' as const,
  prompt: taskListPrompt,
  plan: taskListPlan,
  spec: taskListSpec,
}
