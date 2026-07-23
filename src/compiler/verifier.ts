import {
  AppSpecSchema,
  BuildArtifactSchema,
  type AppSpec,
  type BuildArtifact,
  type VerificationCheck,
  type VerificationResult,
} from '@/domain/app-spec'

import { MAX_ARTIFACT_BYTES, createNodeManifest } from './compile-app'
import { byteLength, stableStringify } from './safe-serialize'

export type VerifyArtifactInput = {
  spec: AppSpec
  artifact: BuildArtifact
}

export type CompilerIssue = {
  source: 'compiler' | 'verifier'
  severity: 'info' | 'warning' | 'error'
  title: string
  message: string
  retryable: boolean
  checkId?: string
}

/**
 * Runs static, DOM-free checks before a candidate artifact is mounted in an
 * iframe. It intentionally validates both the structured source and emitted
 * HTML, so a valid AppSpec alone is not enough to pass a build.
 */
export function verifyArtifact(spec: AppSpec, artifact: BuildArtifact): VerificationResult {
  const checks: VerificationCheck[] = []
  const parsedSpec = AppSpecSchema.safeParse(spec)
  checks.push(check(
    'app_spec_schema',
    parsedSpec.success,
    'AppSpec 通过共享 Schema 校验。',
    parsedSpec.success ? '' : `AppSpec 不合法：${formatSchemaError(parsedSpec.error.issues)}`,
  ))

  const parsedArtifact = BuildArtifactSchema.safeParse(artifact)
  checks.push(check(
    'artifact_schema',
    parsedArtifact.success,
    'BuildArtifact 通过共享 Schema 校验。',
    parsedArtifact.success ? '' : `BuildArtifact 不合法：${formatSchemaError(parsedArtifact.error.issues)}`,
  ))

  const html = typeof artifact.html === 'string' ? artifact.html : ''
  const actualSize = byteLength(html)
  checks.push(check(
    'artifact_size',
    actualSize <= MAX_ARTIFACT_BYTES && artifact.sizeBytes === actualSize,
    `HTML 为 ${actualSize} bytes，处于大小预算内。`,
    actualSize > MAX_ARTIFACT_BYTES
      ? `HTML 为 ${actualSize} bytes，超过 ${MAX_ARTIFACT_BYTES} bytes 预算。`
      : artifact.sizeBytes !== actualSize
        ? `Artifact sizeBytes（${artifact.sizeBytes}）与实际 HTML（${actualSize}）不一致。`
        : `HTML 为 ${actualSize} bytes，处于大小预算内。`,
  ))

  checks.push(check(
    'document_shell',
    /^<!doctype html>/i.test(html) && /<html\b/i.test(html) && /<body\b/i.test(html),
    '产物包含完整的 doctype、html 与 body 文档结构。',
    '产物必须是包含 doctype、html 与 body 的完整 HTML 文档。',
  ))

  checks.push(check(
    'csp',
    hasStrictCsp(html),
    'CSP 已禁止默认网络内容，仅允许受信任的内联脚本与样式。',
    '产物 CSP 必须禁止默认网络内容，并只允许受信任的内联脚本与样式。',
  ))

  checks.push(check(
    'no_external_resources',
    !hasExternalResourceOrNavigation(html),
    '未发现外部资源、嵌套 iframe、导航或主动网络 API。',
    '产物包含外部资源、嵌套 iframe、导航或主动网络 API。',
  ))

  checks.push(check(
    'no_dynamic_code',
    !/\beval\s*\(|\bnew\s+Function\s*\(/i.test(html),
    '未发现 eval 或 Function 等动态代码执行。',
    '产物不得动态执行模型或用户提供的代码。',
  ))

  checks.push(check(
    'runtime_bridge',
    hasRuntimeBridge(html),
    'Runtime Bridge 消息处理器齐全。',
    '产物缺少一个或多个 Runtime Bridge 消息处理器。',
  ))

  checks.push(check(
    'field_references',
    hasExpectedFieldReferences(spec, html),
    'AppSpec 字段与可见表格列均已生成。',
    '产物缺少 AppSpec 中的生成字段或可见表格列。',
  ))

  checks.push(check(
    'crud_controls',
    hasCrudControls(spec, html),
    '所需新增、编辑、删除、搜索与筛选控件齐全。',
    '产物缺少所需的新增、编辑、删除、搜索或筛选控件。',
  ))

  checks.push(check(
    'node_manifest',
    hasStableNodeManifest(spec, artifact, html),
    'nodeManifest 与稳定 data-node-id 标记一致。',
    'nodeManifest 或 data-node-id 标记与确定性编译结果不一致。',
  ))

  return {
    passed: checks.every((item) => item.passed),
    checks,
  }
}

export function verifyBuildArtifact(input: VerifyArtifactInput): VerificationResult {
  return verifyArtifact(input.spec, input.artifact)
}

/** Adapter shape consumed by the client-side RunCoordinator. */
export const artifactVerifier = {
  verify(input: VerifyArtifactInput): VerificationResult {
    return verifyArtifact(input.spec, input.artifact)
  },
}

export function compilerWarningsToIssues(warnings: string[]): CompilerIssue[] {
  return warnings.map((message, index) => ({
    source: 'compiler',
    severity: 'warning',
    title: 'Compiler warning',
    message,
    retryable: false,
    checkId: `compiler-warning-${index + 1}`,
  }))
}

export function verificationToIssues(result: VerificationResult): CompilerIssue[] {
  return result.checks.map((resultCheck) => ({
    source: 'verifier',
    severity: resultCheck.passed ? 'info' : 'error',
    title: resultCheck.passed ? 'Verification passed' : 'Verification failed',
    message: resultCheck.message,
    retryable: !resultCheck.passed,
    checkId: resultCheck.id,
  }))
}

function check(
  id: string,
  passed: boolean,
  passedMessage: string,
  failedMessage = passedMessage,
): VerificationCheck {
  return { id, passed, message: passed ? passedMessage : failedMessage }
}

function formatSchemaError(issues: Array<{ path: PropertyKey[]; message: string }>): string {
  const first = issues[0]
  if (!first) return 'Unknown schema error.'
  const path = first.path.length > 0 ? `${first.path.join('.')}: ` : ''
  return `${path}${first.message}`
}

function hasStrictCsp(html: string): boolean {
  const match = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i)
  if (!match) return false
  const policy = match[1]
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "connect-src 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
  ].every((directive) => policy.includes(directive))
}

function hasExternalResourceOrNavigation(html: string): boolean {
  const externalTagAttribute = /<(?:a|audio|base|embed|form|frame|iframe|img|link|object|script|source|track|video)\b[^>]*\b(?:action|href|src)\s*=\s*["']?\s*(?:https?:|\/\/|javascript:|data:text\/html)/i
  const forbiddenTag = /<(?:iframe|frame|base|object|embed)\b/i
  const activeNetworkOrNavigation = /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(|\b(?:window\.|top\.|parent\.)?location(?:\.href)?\s*=/i
  return externalTagAttribute.test(html) || forbiddenTag.test(html) || activeNetworkOrNavigation.test(html)
}

function hasRuntimeBridge(html: string): boolean {
  return [
    'miniapp:init',
    'miniapp:ready',
    'miniapp:list',
    'miniapp:create',
    'miniapp:update',
    'miniapp:delete',
    'miniapp:result',
    'miniapp:error',
    'postMessage',
  ].every((marker) => html.includes(marker))
}

function hasExpectedFieldReferences(spec: AppSpec, html: string): boolean {
  const fieldsPresent = spec.entity.fields.every((field) => hasAttribute(html, 'data-field-id', field.id))
  const columnsPresent = spec.view.visibleFieldIds.every((fieldId) => hasAttribute(html, 'data-column-id', fieldId))
  return fieldsPresent && columnsPresent
}

function hasCrudControls(spec: AppSpec, html: string): boolean {
  const baseControls = [
    'data-action="create"',
    'data-action="edit"',
    'data-action="delete"',
    'miniapp:create',
    'miniapp:update',
    'miniapp:delete',
  ].every((marker) => html.includes(marker))

  if (!baseControls) return false
  if (spec.features.includes('search') && !html.includes('id="miniapp-search"')) return false
  if (spec.features.includes('filter')) {
    const filterFields = spec.entity.fields.filter((field) => field.type === 'select' || field.type === 'boolean')
    if (filterFields.length === 0 || !filterFields.every((field) => hasAttribute(html, 'data-filter-field-id', field.id))) {
      return false
    }
  }
  return true
}

function hasStableNodeManifest(spec: AppSpec, artifact: BuildArtifact, html: string): boolean {
  const expected = createNodeManifest(spec)
  if (stableStringify(artifact.nodeManifest) !== stableStringify(expected)) return false
  return expected.every((entry) => hasAttribute(html, 'data-node-id', entry.nodeId))
}

function hasAttribute(html: string, attribute: string, value: string): boolean {
  const escapedAttribute = escapeRegularExpression(attribute)
  const escapedValue = escapeRegularExpression(value)
  return new RegExp(`\\b${escapedAttribute}=["']${escapedValue}["']`).test(html)
}

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
