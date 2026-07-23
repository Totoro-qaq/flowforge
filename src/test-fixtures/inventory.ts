import type { AppSpec } from '../domain/app-spec'
import type { ProductPlan } from '../domain/product-plan'

export const inventoryPrompt =
  '创建一个库存清单，管理物品名称、SKU、数量、分类和是否有货，支持搜索、筛选、编辑和删除。'

export const inventoryPlan: ProductPlan = {
  schemaVersion: 1,
  title: '库存清单',
  summary: '维护商品库存、分类和可用状态。',
  targetUser: '小型店铺运营人员',
  assumptions: ['库存数量由一个运营人员手动维护。'],
  primaryEntity: {
    name: 'inventory_item',
    label: '库存物品',
    fields: [
      { key: 'item_name', label: '物品名称', type: 'text', required: true },
      { key: 'sku', label: 'SKU', type: 'text', required: true },
      { key: 'quantity', label: '数量', type: 'number', required: true },
      {
        key: 'category',
        label: '分类',
        type: 'select',
        required: true,
        options: ['耗材', '设备', '配件'],
      },
      { key: 'in_stock', label: '有货', type: 'boolean', required: true },
    ],
  },
  preferredView: 'table',
  features: ['create', 'edit', 'delete', 'search', 'filter', 'stats'],
  themeIntent: { preset: 'warm', density: 'comfortable' },
  acceptanceCriteria: ['可以按分类查找物品。', '可以更新库存数量。'],
  outOfScope: ['不包含采购工作流。'],
}

export const inventorySpec: AppSpec = {
  schemaVersion: 1,
  title: '库存清单',
  description: '维护库存物品、数量、分类和有货状态。',
  locale: 'zh-CN',
  entity: {
    id: 'inventory_item',
    singularLabel: '库存物品',
    pluralLabel: '库存物品',
    primaryFieldId: 'item_name',
    fields: [
      { id: 'item_name', label: '物品名称', type: 'text', required: true, placeholder: '输入物品名称' },
      { id: 'sku', label: 'SKU', type: 'text', required: true, placeholder: '输入 SKU' },
      { id: 'quantity', label: '数量', type: 'number', required: true, defaultValue: 0 },
      {
        id: 'category',
        label: '分类',
        type: 'select',
        required: true,
        defaultValue: 'consumable',
        options: [
          { value: 'consumable', label: '耗材' },
          { value: 'equipment', label: '设备' },
          { value: 'accessory', label: '配件' },
        ],
      },
      { id: 'in_stock', label: '有货', type: 'boolean', required: true, defaultValue: true },
    ],
  },
  view: {
    type: 'table',
    titleFieldId: 'item_name',
    subtitleFieldId: 'sku',
    visibleFieldIds: ['item_name', 'sku', 'quantity', 'category', 'in_stock'],
  },
  features: ['create', 'edit', 'delete', 'search', 'filter', 'stats'],
  stats: [{ id: 'stock_total', label: '库存物品数', operation: 'count' }],
  copy: {
    createLabel: '新增物品',
    emptyTitle: '还没有库存物品',
    emptyDescription: '新增第一件物品后将在这里显示。',
  },
  themeIntent: { preset: 'warm', density: 'comfortable' },
}

export const inventoryFixture = {
  provenance: 'fixture' as const,
  prompt: inventoryPrompt,
  plan: inventoryPlan,
  spec: inventorySpec,
}
