import { useEffect, useMemo, useRef, useState } from 'react'

import type {
  Feature,
  FieldType,
  PlannerField,
  ProductPlan,
  ThemeIntent,
} from '@/domain/product-plan'
import { ProductPlanSchema } from '@/domain/product-plan'

const FIELD_TYPE_OPTIONS: readonly { value: FieldType; label: string }[] = [
  { value: 'text', label: 'text' },
  { value: 'number', label: 'number' },
  { value: 'date', label: 'date' },
  { value: 'boolean', label: 'boolean' },
  { value: 'select', label: 'select' },
]

const FEATURE_LABELS: readonly { value: Feature; label: string; required: boolean }[] = [
  { value: 'create', label: '新增记录（表单录入）', required: true },
  { value: 'edit', label: '编辑记录', required: true },
  { value: 'delete', label: '删除记录', required: true },
  { value: 'search', label: '搜索', required: true },
  { value: 'filter', label: '条件筛选', required: false },
  { value: 'status-change', label: '状态切换', required: false },
  { value: 'stats', label: '统计摘要', required: false },
]

const MIN_FIELDS = 2
const MAX_FIELDS = 6
const MAX_ASSUMPTIONS = 8

const THEME_PRESET_OPTIONS: readonly { value: ThemeIntent['preset']; label: string }[] = [
  { value: 'neutral', label: '中性清晰' },
  { value: 'professional', label: '专业稳重' },
  { value: 'warm', label: '暖色亲和' },
  { value: 'playful', label: '轻快活泼' },
]

const THEME_DENSITY_OPTIONS: readonly { value: ThemeIntent['density']; label: string }[] = [
  { value: 'comfortable', label: '舒适' },
  { value: 'compact', label: '紧凑' },
]

type PlanReviewPanelProps = {
  plan: ProductPlan
  approving: boolean
  onApprove: (plan: ProductPlan) => void
}

function createFieldKey(existing: Set<string>): string {
  let key = ''
  do {
    key = `f_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`
  } while (existing.has(key))
  return key
}

/** PlanReviewPanel（§4.9）：展示并编辑 Planner 产物，批准后产生不可变快照。 */
export function PlanReviewPanel({ plan, approving, onApprove }: PlanReviewPanelProps) {
  const [title, setTitle] = useState(plan.title)
  const [targetUser, setTargetUser] = useState(plan.targetUser)
  const [fields, setFields] = useState<PlannerField[]>(plan.primaryEntity.fields)
  const [features, setFeatures] = useState<Feature[]>(plan.features)
  const [assumptions, setAssumptions] = useState<string[]>(plan.assumptions)
  const [themePreset, setThemePreset] = useState<ThemeIntent['preset']>(plan.themeIntent.preset)
  const [themeDensity, setThemeDensity] = useState<ThemeIntent['density']>(plan.themeIntent.density)
  const [validationError, setValidationError] = useState<string | null>(null)

  // 仅在 plan 内容真正变化（新一轮 Planner 输出）时重置本地编辑，避免轮询引用变化冲掉输入。
  const planSignature = useMemo(() => JSON.stringify(plan), [plan])
  const signatureRef = useRef(planSignature)
  useEffect(() => {
    if (signatureRef.current === planSignature) return
    signatureRef.current = planSignature
    setTitle(plan.title)
    setTargetUser(plan.targetUser)
    setFields(plan.primaryEntity.fields)
    setFeatures(plan.features)
    setAssumptions(plan.assumptions)
    setThemePreset(plan.themeIntent.preset)
    setThemeDensity(plan.themeIntent.density)
    setValidationError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planSignature])

  const dirty =
    title !== plan.title ||
    targetUser !== plan.targetUser ||
    JSON.stringify(fields) !== JSON.stringify(plan.primaryEntity.fields) ||
    JSON.stringify(features) !== JSON.stringify(plan.features) ||
    JSON.stringify(assumptions) !== JSON.stringify(plan.assumptions) ||
    themePreset !== plan.themeIntent.preset ||
    themeDensity !== plan.themeIntent.density

  useEffect(() => {
    if (!dirty) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [dirty])

  function resetPlanEdits() {
    setTitle(plan.title)
    setTargetUser(plan.targetUser)
    setFields(plan.primaryEntity.fields)
    setFeatures(plan.features)
    setAssumptions(plan.assumptions)
    setThemePreset(plan.themeIntent.preset)
    setThemeDensity(plan.themeIntent.density)
    setValidationError(null)
  }

  function updateField(index: number, patch: Partial<PlannerField>) {
    setFields((current) =>
      current.map((field, position) => {
        if (position !== index) return field
        const next = { ...field, ...patch }
        if (patch.type && patch.type !== field.type) {
          if (patch.type === 'select' && !next.options?.length) {
            next.options = ['选项一', '选项二']
          }
          if (patch.type !== 'select') {
            delete next.options
          }
        }
        return next
      }),
    )
    setValidationError(null)
  }

  function removeField(index: number) {
    setFields((current) => current.filter((_, position) => position !== index))
    setValidationError(null)
  }

  function addField() {
    setFields((current) => [
      ...current,
      {
        key: createFieldKey(new Set(current.map((field) => field.key))),
        label: '新字段',
        type: 'text',
        required: false,
      },
    ])
    setValidationError(null)
  }

  function toggleFeature(feature: Feature) {
    setFeatures((current) =>
      current.includes(feature)
        ? current.filter((item) => item !== feature)
        : [...current, feature],
    )
    setValidationError(null)
  }

  function handleApprove() {
    const cleanedFields = fields.map((field) => ({
      ...field,
      label: field.label.trim(),
      ...(field.type === 'select'
        ? { options: (field.options ?? []).map((option) => option.trim()).filter(Boolean) }
        : {}),
    }))

    if (features.includes('filter') && !cleanedFields.some((field) => field.type === 'select' || field.type === 'boolean')) {
      setValidationError('「条件筛选」需要至少一个选项（select）或布尔（boolean）字段。')
      return
    }
    if (features.includes('status-change') && !cleanedFields.some((field) => field.type === 'select')) {
      setValidationError('「状态切换」需要一个选项（select）类型字段作为状态字段。')
      return
    }

    const candidate: ProductPlan = {
      ...plan,
      title: title.trim(),
      targetUser: targetUser.trim(),
      primaryEntity: { ...plan.primaryEntity, fields: cleanedFields },
      features,
      assumptions: assumptions.map((item) => item.trim()).filter(Boolean),
      themeIntent: {
        preset: themePreset,
        density: themeDensity,
      },
    }
    const parsed = ProductPlanSchema.safeParse(candidate)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      setValidationError(issue ? issue.message : '计划内容不完整，请检查后再确认。')
      return
    }
    setValidationError(null)
    onApprove(parsed.data)
  }

  return (
    <section className="plan" aria-label="产品计划审核">
      <div className="plan__head">
        <h1 className="plan__title">产品计划</h1>
        <p className="plan__sub">确认后将按计划构建。确认前可直接编辑标题、字段和功能。</p>
      </div>

      <div className="plan__block">
        <div className="plan__block-label">应用标题</div>
        <input
          className="plan__input"
          value={title}
          aria-label="应用标题"
          maxLength={80}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>

      <div className="plan__block">
        <div className="plan__block-label">目标用户</div>
        <input
          className="plan__input"
          value={targetUser}
          aria-label="目标用户"
          maxLength={80}
          onChange={(event) => setTargetUser(event.target.value)}
        />
      </div>

      <div className="plan__block">
        <div className="plan__block-label">界面偏好</div>
        <div className="plan__theme-grid">
          <label className="plan__theme-field">
            <span>主题</span>
            <select
              className="plan__input"
              value={themePreset}
              onChange={(event) => setThemePreset(event.target.value as ThemeIntent['preset'])}
            >
              {THEME_PRESET_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="plan__theme-field">
            <span>密度</span>
            <select
              className="plan__input"
              value={themeDensity}
              onChange={(event) => setThemeDensity(event.target.value as ThemeIntent['density'])}
            >
              {THEME_DENSITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="plan__block">
        <div className="plan__block-label">实体字段 · {plan.primaryEntity.label}</div>
        <div className="plan__table-scroll" tabIndex={0} aria-label="实体字段表格">
          <table className="plan__table">
            <thead>
              <tr>
                <th style={{ width: '26%' }}>字段名</th>
                <th style={{ width: '16%' }}>类型</th>
                <th style={{ width: '12%' }}>必填</th>
                <th>说明</th>
                <th style={{ width: '40px' }} aria-label="删除列" />
              </tr>
            </thead>
            <tbody>
              {fields.map((field, index) => (
                <tr key={field.key}>
                  <td>
                    <input
                      className="plan__cell-input"
                      value={field.label}
                      aria-label={`字段 ${index + 1} 名称`}
                      maxLength={40}
                      onChange={(event) => updateField(index, { label: event.target.value })}
                    />
                  </td>
                  <td>
                    <select
                      className="plan__cell-select"
                      value={field.type}
                      aria-label={`字段 ${index + 1} 类型`}
                      onChange={(event) => updateField(index, { type: event.target.value as FieldType })}
                    >
                      {FIELD_TYPE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={field.required}
                      aria-label={`字段 ${index + 1} 是否必填`}
                      onChange={(event) => updateField(index, { required: event.target.checked })}
                    />
                  </td>
                  <td>
                    {field.type === 'select' ? (
                      <input
                        className="plan__cell-input"
                        value={(field.options ?? []).join(' / ')}
                        aria-label={`字段 ${index + 1} 选项（用 / 分隔）`}
                        placeholder="选项一 / 选项二"
                        onChange={(event) =>
                          updateField(index, { options: event.target.value.split('/') })
                        }
                      />
                    ) : (
                      <span className="plan__type-tag">{field.key}</span>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="plan__remove-field"
                      aria-label={`删除字段 ${field.label}`}
                      disabled={fields.length <= MIN_FIELDS}
                      onClick={() => removeField(index)}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          className="plan__add-btn"
          disabled={fields.length >= MAX_FIELDS}
          onClick={addField}
        >
          ＋ 添加字段
        </button>
      </div>

      <div className="plan__block">
        <div className="plan__block-label">功能（勾选后进入构建）</div>
        <ul className="plan__feat-list">
          {FEATURE_LABELS.map((feature) => {
            const id = `plan-feature-${feature.value}`
            return (
              <li key={feature.value}>
                <input
                  type="checkbox"
                  id={id}
                  checked={features.includes(feature.value)}
                  disabled={feature.required}
                  onChange={() => toggleFeature(feature.value)}
                />
                <label htmlFor={id}>{feature.label}</label>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="plan__block">
        <div className="plan__block-label">假设</div>
        <ul className="plan__assume-list">
          {assumptions.map((assumption, index) => (
            <li key={index}>
              <input
                className="plan__cell-input"
                value={assumption}
                aria-label={`假设 ${index + 1}`}
                maxLength={500}
                onChange={(event) =>
                  setAssumptions((current) =>
                    current.map((item, position) => (position === index ? event.target.value : item)),
                  )
                }
              />
              <button
                type="button"
                className="plan__remove-field"
                aria-label={`删除假设 ${index + 1}`}
                onClick={() =>
                  setAssumptions((current) => current.filter((_, position) => position !== index))
                }
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="plan__add-btn"
          disabled={assumptions.length >= MAX_ASSUMPTIONS}
          onClick={() => setAssumptions((current) => [...current, ''])}
        >
          ＋ 添加假设
        </button>
      </div>

      {validationError ? (
        <p className="plan__error" role="alert">
          {validationError}
        </p>
      ) : null}

      <div className="plan__foot">
        {dirty ? <span className="plan__unsaved">● 有未确认的修改</span> : null}
        <button
          type="button"
          className="btn-secondary"
          disabled={approving || !dirty}
          onClick={resetPlanEdits}
        >
          还原计划
        </button>
        <button
          type="button"
          className="btn-primary"
          aria-label="确认计划并开始构建"
          disabled={approving}
          onClick={handleApprove}
        >
          {approving ? '确认中…' : '确认并构建'}
        </button>
      </div>
    </section>
  )
}
