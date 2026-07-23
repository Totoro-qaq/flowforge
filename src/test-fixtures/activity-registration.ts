import type { AppSpec } from '../domain/app-spec'
import type { ProductPlan } from '../domain/product-plan'

export const activityRegistrationPrompt =
  '生成一个活动报名管理工具，记录姓名、手机号和参与状态，可以编辑、删除、按状态筛选，并显示总人数。'

export const activityRegistrationPlan: ProductPlan = {
  schemaVersion: 1,
  title: '活动报名管理',
  summary: '管理活动报名信息并跟踪参与状态。',
  targetUser: '活动组织者',
  assumptions: ['活动由单个组织者维护。'],
  primaryEntity: {
    name: 'registration',
    label: '报名者',
    fields: [
      { key: 'attendee_name', label: '姓名', type: 'text', required: true },
      { key: 'phone', label: '手机号', type: 'text', required: true },
      {
        key: 'participation_status',
        label: '参与状态',
        type: 'select',
        required: true,
        options: ['待确认', '已确认', '已取消'],
      },
      { key: 'notes', label: '备注', type: 'text', required: false },
    ],
  },
  preferredView: 'table',
  features: ['create', 'edit', 'delete', 'search', 'filter', 'status-change', 'stats'],
  themeIntent: { preset: 'professional', density: 'compact' },
  acceptanceCriteria: ['可以创建和编辑报名者。', '可以按参与状态筛选。'],
  outOfScope: ['不包含在线支付。'],
}

export const activityRegistrationSpec: AppSpec = {
  schemaVersion: 1,
  title: '活动报名管理',
  description: '管理报名者、确认参与状态并查看报名总人数。',
  locale: 'zh-CN',
  entity: {
    id: 'registration',
    singularLabel: '报名者',
    pluralLabel: '报名者',
    primaryFieldId: 'attendee_name',
    fields: [
      {
        id: 'attendee_name',
        label: '姓名',
        type: 'text',
        required: true,
        placeholder: '输入姓名',
      },
      {
        id: 'phone',
        label: '手机号',
        type: 'text',
        required: true,
        placeholder: '输入手机号',
      },
      {
        id: 'participation_status',
        label: '参与状态',
        type: 'select',
        required: true,
        defaultValue: 'pending',
        options: [
          { value: 'pending', label: '待确认' },
          { value: 'confirmed', label: '已确认' },
          { value: 'cancelled', label: '已取消' },
        ],
      },
      {
        id: 'notes',
        label: '备注',
        type: 'text',
        required: false,
        placeholder: '可选备注',
      },
    ],
  },
  view: {
    type: 'table',
    titleFieldId: 'attendee_name',
    subtitleFieldId: 'phone',
    statusFieldId: 'participation_status',
    visibleFieldIds: ['attendee_name', 'phone', 'participation_status', 'notes'],
  },
  features: ['create', 'edit', 'delete', 'search', 'filter', 'status-change', 'stats'],
  stats: [
    { id: 'registration_total', label: '报名总数', operation: 'count' },
    {
      id: 'registration_confirmed',
      label: '已确认',
      operation: 'count',
      filter: { fieldId: 'participation_status', equals: 'confirmed' },
    },
  ],
  copy: {
    createLabel: '新增报名者',
    emptyTitle: '还没有报名者',
    emptyDescription: '新增第一位报名者后将在这里显示。',
  },
  themeIntent: { preset: 'professional', density: 'compact' },
}

export const activityRegistrationFixture = {
  provenance: 'fixture' as const,
  prompt: activityRegistrationPrompt,
  plan: activityRegistrationPlan,
  spec: activityRegistrationSpec,
}
