import {
  MAX_ARTIFACT_HTML_BYTES,
  type AppSpec,
  type BuildArtifact,
  type CompileTarget,
  type NodeManifestEntry,
} from '@/domain/app-spec'

import {
  byteLength,
  escapeHtml,
  safeJsonForHtml,
  stableHash,
} from './safe-serialize'
import { getRuntimeClientSource } from './runtime-client'

export const MAX_ARTIFACT_BYTES = MAX_ARTIFACT_HTML_BYTES

export type CompileOptions = {
  target?: CompileTarget
  /** A caller-controlled namespace for P1 standalone exports. */
  storageKey?: string
}

type ThemeTokens = {
  background: string
  surface: string
  surfaceMuted: string
  text: string
  textMuted: string
  border: string
  accent: string
  accentContrast: string
  danger: string
  radius: string
  controlHeight: string
  spacing: string
}

const BASE_THEMES: Record<AppSpec['themeIntent']['preset'], Omit<ThemeTokens, 'radius' | 'controlHeight' | 'spacing'>> = {
  neutral: {
    background: '#f7f8fa',
    surface: '#ffffff',
    surfaceMuted: '#f0f2f5',
    text: '#1f2937',
    textMuted: '#667085',
    border: '#d9dee7',
    accent: '#2563eb',
    accentContrast: '#ffffff',
    danger: '#b42318',
  },
  professional: {
    background: '#f3f6fb',
    surface: '#ffffff',
    surfaceMuted: '#e9eef8',
    text: '#14213d',
    textMuted: '#52627e',
    border: '#cbd5e1',
    accent: '#1d4ed8',
    accentContrast: '#ffffff',
    danger: '#b42318',
  },
  warm: {
    background: '#fffaf5',
    surface: '#fffdf9',
    surfaceMuted: '#f9ede1',
    text: '#3b2f2f',
    textMuted: '#7a6760',
    border: '#ead8c6',
    accent: '#b45309',
    accentContrast: '#ffffff',
    danger: '#b42318',
  },
  playful: {
    background: '#f7f5ff',
    surface: '#ffffff',
    surfaceMuted: '#eeeafd',
    text: '#2d2453',
    textMuted: '#6b618f',
    border: '#d9d3f3',
    accent: '#7c3aed',
    accentContrast: '#ffffff',
    danger: '#b42318',
  },
}

const DENSITY_TOKENS: Record<AppSpec['themeIntent']['density'], Pick<ThemeTokens, 'radius' | 'controlHeight' | 'spacing'>> = {
  comfortable: {
    radius: '14px',
    controlHeight: '42px',
    spacing: '16px',
  },
  compact: {
    radius: '10px',
    controlHeight: '34px',
    spacing: '10px',
  },
}

const TRUSTED_STYLES = `
:root {
  color-scheme: light;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--app-background); color: var(--app-text); }
button, input, select { font: inherit; }
button { cursor: pointer; }
[hidden] { display: none !important; }
.miniapp-shell { min-height: 100vh; padding: calc(var(--app-spacing) * 1.5); }
.miniapp-app { max-width: 1120px; margin: 0 auto; }
.miniapp-header { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--app-spacing); margin-bottom: calc(var(--app-spacing) * 1.25); }
.miniapp-eyebrow { color: var(--app-accent); font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.miniapp-title { margin: 4px 0 0; font-size: clamp(24px, 5vw, 36px); letter-spacing: -.035em; }
.miniapp-description { max-width: 680px; margin: 8px 0 0; color: var(--app-text-muted); line-height: 1.55; }
.miniapp-card { background: var(--app-surface); border: 1px solid var(--app-border); border-radius: var(--app-radius); box-shadow: 0 8px 28px rgba(15, 23, 42, .05); }
.miniapp-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: var(--app-spacing); margin-bottom: var(--app-spacing); }
.miniapp-stat { padding: var(--app-spacing); }
.miniapp-stat-label { color: var(--app-text-muted); display: block; font-size: 13px; }
.miniapp-stat-value { display: block; font-size: 28px; font-weight: 760; margin-top: 8px; }
.miniapp-form { display: grid; gap: var(--app-spacing); padding: calc(var(--app-spacing) * 1.25); margin-bottom: var(--app-spacing); }
.miniapp-form-title { font-size: 16px; font-weight: 720; margin: 0; }
.miniapp-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: var(--app-spacing); }
.miniapp-field { display: grid; gap: 7px; min-width: 0; }
.miniapp-field-label { color: var(--app-text-muted); font-size: 13px; font-weight: 650; }
.miniapp-control { background: var(--app-surface); border: 1px solid var(--app-border); border-radius: calc(var(--app-radius) - 4px); color: var(--app-text); min-height: var(--app-control-height); padding: 0 11px; width: 100%; }
.miniapp-checkbox { align-items: center; display: flex; gap: 9px; min-height: var(--app-control-height); }
.miniapp-checkbox input { accent-color: var(--app-accent); height: 17px; width: 17px; }
.miniapp-form-actions { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; }
.miniapp-primary, .miniapp-secondary, .miniapp-action { border-radius: calc(var(--app-radius) - 4px); border: 1px solid transparent; min-height: var(--app-control-height); padding: 0 13px; }
.miniapp-primary { background: var(--app-accent); color: var(--app-accent-contrast); font-weight: 700; }
.miniapp-secondary, .miniapp-action { background: var(--app-surface); border-color: var(--app-border); color: var(--app-text); }
.miniapp-action { min-height: 30px; padding: 0 9px; }
.miniapp-action-danger { color: var(--app-danger); }
.miniapp-workspace { overflow: hidden; }
.miniapp-toolbar { align-items: center; border-bottom: 1px solid var(--app-border); display: flex; flex-wrap: wrap; gap: 9px; padding: var(--app-spacing); }
.miniapp-search, .miniapp-filter { flex: 1 1 180px; }
.miniapp-table-wrap { overflow-x: auto; }
.miniapp-table { border-collapse: collapse; min-width: 680px; width: 100%; }
.miniapp-table th, .miniapp-table td { border-bottom: 1px solid var(--app-border); padding: 12px var(--app-spacing); text-align: left; vertical-align: middle; }
.miniapp-table th { background: var(--app-surface-muted); color: var(--app-text-muted); font-size: 12px; letter-spacing: .03em; text-transform: uppercase; }
.miniapp-row-actions { display: flex; gap: 7px; justify-content: flex-end; white-space: nowrap; }
.miniapp-empty { padding: calc(var(--app-spacing) * 3); text-align: center; }
.miniapp-empty h2 { font-size: 18px; margin: 0; }
.miniapp-empty p { color: var(--app-text-muted); margin: 8px auto 0; max-width: 440px; }
.miniapp-status { color: var(--app-text-muted); font-size: 13px; min-height: 18px; padding: 0 var(--app-spacing); }
.miniapp-status[data-kind="error"] { color: var(--app-danger); }
.miniapp-inspect-mode [data-node-id] { outline: 2px dashed var(--app-accent); outline-offset: 2px; }
@media (max-width: 640px) { .miniapp-shell { padding: var(--app-spacing); } .miniapp-header { display: block; } .miniapp-table { min-width: 560px; } }
`

type RuntimeConfig = {
  target: CompileTarget
  storageKey: string
  locale: AppSpec['locale']
  fields: AppSpec['entity']['fields']
  visibleFieldIds: string[]
  stats: AppSpec['stats']
  copy: AppSpec['copy']
  nodeManifest: NodeManifestEntry[]
  labels: Record<string, string>
}

export function compileApp(spec: AppSpec, options: CompileOptions = {}): BuildArtifact {
  const target: CompileTarget = options.target === 'standalone' ? 'standalone' : 'embedded'
  const tokens = getThemeTokens(spec)
  const nodeManifest = createNodeManifest(spec)
  const labels = getLabels(spec.locale)
  const warnings = getWarnings(spec)
  const specHash = stableHash(spec)
  const runtimeConfig: RuntimeConfig = {
    target,
    storageKey: options.storageKey?.slice(0, 200) || `flowforge:${specHash}`,
    locale: spec.locale,
    fields: spec.entity.fields,
    visibleFieldIds: spec.view.visibleFieldIds,
    stats: spec.stats,
    copy: spec.copy,
    nodeManifest,
    labels,
  }

  const html = renderDocument(spec, tokens, nodeManifest, runtimeConfig, labels)
  const sizeBytes = byteLength(html)
  if (sizeBytes > MAX_ARTIFACT_BYTES) {
    warnings.push(`Compiled HTML exceeds the ${MAX_ARTIFACT_BYTES}-byte artifact budget.`)
  }

  return {
    html,
    sizeBytes,
    specHash,
    buildWarnings: warnings,
    nodeManifest,
  }
}

/** Adapter shape consumed by the client-side RunCoordinator. */
export const trustedAppCompiler = {
  compile(input: { spec: AppSpec; target: CompileTarget }): BuildArtifact {
    return compileApp(input.spec, { target: input.target })
  },
}

export function createNodeManifest(spec: AppSpec): NodeManifestEntry[] {
  const nodes: NodeManifestEntry[] = [
    node('app-root', 'application', spec.title),
    node('page-title', 'heading', spec.title),
    node('page-description', 'description', spec.description),
    node('record-form', 'form', spec.copy.createLabel),
    node('action-create', 'button', spec.copy.createLabel),
    node('action-cancel', 'button', getLabels(spec.locale).cancelLabel),
    node('workspace', 'workspace', spec.entity.pluralLabel),
    node('data-table', 'table', spec.entity.pluralLabel),
    node('action-edit', 'button', getLabels(spec.locale).editLabel),
    node('action-delete', 'button', getLabels(spec.locale).deleteLabel),
    node('empty-state', 'empty-state', spec.copy.emptyTitle),
  ]

  if (spec.features.includes('search')) {
    nodes.push(node('search', 'search', getLabels(spec.locale).searchLabel))
  }

  if (spec.stats.length > 0) {
    nodes.push(node('stats', 'stats', getLabels(spec.locale).statsLabel))
    for (const stat of spec.stats) {
      nodes.push(node(nodeId('stat', stat.id), 'stat', stat.label))
    }
  }

  for (const field of spec.entity.fields) {
    nodes.push(node(nodeId('field', field.id), 'field', field.label))
  }

  for (const fieldId of spec.view.visibleFieldIds) {
    const field = spec.entity.fields.find((candidate) => candidate.id === fieldId)
    if (field) nodes.push(node(nodeId('column', field.id), 'column', field.label))
  }

  if (spec.features.includes('filter')) {
    for (const field of getFilterableFields(spec)) {
      nodes.push(node(nodeId('filter', field.id), 'filter', field.label))
    }
  }

  return nodes
}

function renderDocument(
  spec: AppSpec,
  tokens: ThemeTokens,
  nodeManifest: NodeManifestEntry[],
  runtimeConfig: RuntimeConfig,
  labels: Record<string, string>,
): string {
  const filterableFields = getFilterableFields(spec)
  const visibleFields = spec.view.visibleFieldIds
    .map((fieldId) => spec.entity.fields.find((field) => field.id === fieldId))
    .filter((field): field is AppSpec['entity']['fields'][number] => Boolean(field))

  const statsMarkup = spec.stats.length > 0
    ? `<section class="miniapp-stats" data-node-id="stats" aria-label="${escapeHtml(labels.statsLabel)}">
        ${spec.stats.map((stat) => `<article class="miniapp-card miniapp-stat" data-node-id="${nodeId('stat', stat.id)}">
          <span class="miniapp-stat-label">${escapeHtml(stat.label)}</span>
          <strong class="miniapp-stat-value" data-stat-value="${escapeHtml(stat.id)}">0</strong>
        </article>`).join('')}
      </section>`
    : ''

  const searchMarkup = spec.features.includes('search')
    ? `<input id="miniapp-search" class="miniapp-control miniapp-search" data-node-id="search" type="search" autocomplete="off" placeholder="${escapeHtml(labels.searchPlaceholder)}" aria-label="${escapeHtml(labels.searchLabel)}">`
    : ''

  const filterMarkup = spec.features.includes('filter')
    ? filterableFields.map((field) => renderFilter(field, labels)).join('')
    : ''

  const tableHeaders = visibleFields.map((field) => `<th data-node-id="${nodeId('column', field.id)}" data-column-id="${escapeHtml(field.id)}" scope="col">${escapeHtml(field.label)}</th>`).join('')

  return `<!doctype html>
<html lang="${escapeHtml(spec.locale)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; connect-src 'none'; font-src 'none'; form-action 'none'; frame-src 'none'; img-src 'none'; media-src 'none'; object-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
  <title>${escapeHtml(spec.title)}</title>
  <style>
    :root { ${toCssVariables(tokens)} }
    ${TRUSTED_STYLES}
  </style>
</head>
<body>
  <main class="miniapp-shell" data-miniapp-root data-node-id="app-root">
    <div class="miniapp-app">
      <header class="miniapp-header">
        <div>
          <span class="miniapp-eyebrow">${escapeHtml(spec.entity.pluralLabel)}</span>
          <h1 class="miniapp-title" data-node-id="page-title">${escapeHtml(spec.title)}</h1>
          <p class="miniapp-description" data-node-id="page-description">${escapeHtml(spec.description)}</p>
        </div>
      </header>
      ${statsMarkup}
      <form id="miniapp-form" class="miniapp-card miniapp-form" data-node-id="record-form">
        <h2 class="miniapp-form-title">${escapeHtml(spec.copy.createLabel)}</h2>
        <div class="miniapp-fields">
          ${spec.entity.fields.map((field) => renderField(field)).join('')}
        </div>
        <div class="miniapp-form-actions">
          <button id="miniapp-submit" class="miniapp-primary" data-node-id="action-create" data-action="create" type="submit">${escapeHtml(spec.copy.createLabel)}</button>
          <button id="miniapp-cancel" class="miniapp-secondary" data-node-id="action-cancel" data-action="cancel-edit" type="button" hidden>${escapeHtml(labels.cancelLabel)}</button>
        </div>
      </form>
      <section class="miniapp-card miniapp-workspace" data-node-id="workspace" aria-label="${escapeHtml(spec.entity.pluralLabel)}">
        <div class="miniapp-toolbar">
          ${searchMarkup}
          ${filterMarkup}
        </div>
        <p id="miniapp-status" class="miniapp-status" role="status" aria-live="polite"></p>
        <div id="miniapp-empty" class="miniapp-empty" data-node-id="empty-state">
          <h2>${escapeHtml(spec.copy.emptyTitle)}</h2>
          <p>${escapeHtml(spec.copy.emptyDescription)}</p>
        </div>
        <div class="miniapp-table-wrap">
          <table id="miniapp-table" class="miniapp-table" data-node-id="data-table" hidden>
            <thead><tr>${tableHeaders}<th scope="col">${escapeHtml(labels.actionsLabel)}</th></tr></thead>
            <tbody id="miniapp-table-body"></tbody>
          </table>
        </div>
        <template id="miniapp-row-actions-template"><button data-node-id="action-edit" data-action="edit" type="button">${escapeHtml(labels.editLabel)}</button><button data-node-id="action-delete" data-action="delete" type="button">${escapeHtml(labels.deleteLabel)}</button></template>
      </section>
    </div>
  </main>
  <script id="miniapp-config" type="application/json">${safeJsonForHtml(runtimeConfig)}</script>
  <script>${getRuntimeClientSource()}</script>
</body>
</html>`
}

function renderField(field: AppSpec['entity']['fields'][number]): string {
  const fieldId = escapeHtml(field.id)
  const label = escapeHtml(field.label)
  const required = field.required ? ' required' : ''
  const placeholder = field.placeholder ? ` placeholder="${escapeHtml(field.placeholder)}"` : ''
  const node = nodeId('field', field.id)

  if (field.type === 'boolean') {
    const checked = field.defaultValue === true ? ' checked' : ''
    return `<label class="miniapp-field" data-node-id="${node}">
      <span class="miniapp-field-label">${label}</span>
      <span class="miniapp-checkbox"><input data-field-id="${fieldId}" type="checkbox"${checked}><span>${label}</span></span>
    </label>`
  }

  if (field.type === 'select') {
    const options = (field.options ?? []).map((option) => {
      const selected = field.defaultValue === option.value ? ' selected' : ''
      return `<option value="${escapeHtml(option.value)}"${selected}>${escapeHtml(option.label)}</option>`
    }).join('')
    return `<label class="miniapp-field" data-node-id="${node}">
      <span class="miniapp-field-label">${label}${field.required ? ' *' : ''}</span>
      <select class="miniapp-control" data-field-id="${fieldId}"${required}>${options}</select>
    </label>`
  }

  const inputType = field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'
  const defaultValue = field.defaultValue === null || field.defaultValue === undefined ? '' : ` value="${escapeHtml(field.defaultValue)}"`
  const numberStep = field.type === 'number' ? ' step="any"' : ''
  return `<label class="miniapp-field" data-node-id="${node}">
    <span class="miniapp-field-label">${label}${field.required ? ' *' : ''}</span>
    <input class="miniapp-control" data-field-id="${fieldId}" type="${inputType}"${numberStep}${placeholder}${defaultValue}${required}>
  </label>`
}

function renderFilter(field: AppSpec['entity']['fields'][number], labels: Record<string, string>): string {
  const options = field.type === 'boolean'
    ? `<option value="">${escapeHtml(labels.allLabel)} ${escapeHtml(field.label)}</option><option value="true">${escapeHtml(labels.trueLabel)}</option><option value="false">${escapeHtml(labels.falseLabel)}</option>`
    : `<option value="">${escapeHtml(labels.allLabel)} ${escapeHtml(field.label)}</option>${(field.options ?? []).map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join('')}`

  return `<select class="miniapp-control miniapp-filter" data-node-id="${nodeId('filter', field.id)}" data-filter-field-id="${escapeHtml(field.id)}" aria-label="${escapeHtml(field.label)}">${options}</select>`
}

function getFilterableFields(spec: AppSpec): AppSpec['entity']['fields'][number][] {
  return spec.entity.fields.filter((field) => field.type === 'select' || field.type === 'boolean')
}

function getThemeTokens(spec: AppSpec): ThemeTokens {
  return {
    ...BASE_THEMES[spec.themeIntent.preset],
    ...DENSITY_TOKENS[spec.themeIntent.density],
  }
}

function toCssVariables(tokens: ThemeTokens): string {
  return [
    `--app-background:${tokens.background};`,
    `--app-surface:${tokens.surface};`,
    `--app-surface-muted:${tokens.surfaceMuted};`,
    `--app-text:${tokens.text};`,
    `--app-text-muted:${tokens.textMuted};`,
    `--app-border:${tokens.border};`,
    `--app-accent:${tokens.accent};`,
    `--app-accent-contrast:${tokens.accentContrast};`,
    `--app-danger:${tokens.danger};`,
    `--app-radius:${tokens.radius};`,
    `--app-control-height:${tokens.controlHeight};`,
    `--app-spacing:${tokens.spacing};`,
  ].join('')
}

function getLabels(locale: AppSpec['locale']): Record<string, string> {
  if (locale === 'zh-CN') {
    return {
      actionsLabel: '操作',
      allLabel: '全部',
      cancelLabel: '取消编辑',
      createLabel: '新增',
      deleteLabel: '删除',
      editLabel: '编辑',
      genericError: '操作失败，请重试。',
      recordMissing: '记录已不存在。',
      saveLabel: '保存修改',
      searchLabel: '搜索记录',
      searchPlaceholder: '搜索记录…',
      statsLabel: '统计',
      trueLabel: '是',
      falseLabel: '否',
      waitingForPreview: '正在等待预览连接…',
    }
  }

  return {
    actionsLabel: 'Actions',
    allLabel: 'All',
    cancelLabel: 'Cancel edit',
    createLabel: 'Create',
    deleteLabel: 'Delete',
    editLabel: 'Edit',
    genericError: 'The operation failed. Please try again.',
    recordMissing: 'The record no longer exists.',
    saveLabel: 'Save changes',
    searchLabel: 'Search records',
    searchPlaceholder: 'Search records…',
    statsLabel: 'Statistics',
    trueLabel: 'Yes',
    falseLabel: 'No',
    waitingForPreview: 'Waiting for the preview connection…',
  }
}

function getWarnings(spec: AppSpec): string[] {
  const warnings: string[] = []
  if (spec.features.includes('filter') && getFilterableFields(spec).length === 0) {
    warnings.push('Filter was requested but no select or boolean field can be rendered as a filter.')
  }
  if (spec.features.includes('status-change') && !spec.view.statusFieldId) {
    warnings.push('Status change was requested but the view has no status field.')
  }
  return warnings
}

function node(nodeIdValue: string, role: string, label: string): NodeManifestEntry {
  return { nodeId: nodeIdValue, role, label: label.slice(0, 40).trim() }
}

function nodeId(prefix: string, suffix?: string): string {
  if (!suffix) return prefix
  return `${prefix}-${suffix.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}
