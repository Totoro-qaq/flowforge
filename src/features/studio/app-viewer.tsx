import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { compileApp } from '@/compiler/compile-app'
import type { BuildError } from '@/domain/errors'
import type { BuildAttempt, Version } from '@/domain/project'
import { RuntimeBridge } from '@/features/preview/runtime-bridge'
import type { RecordRepository } from '@/persistence/record-repository'

import {
  RuntimeDiagnostics,
  type RuntimeErrorEntry,
} from './runtime-diagnostics'

type FrameState = 'loading' | 'ready' | 'error'
export type PreviewDevice = 'desktop' | 'tablet' | 'mobile'
export type ViewerPane = 'preview' | 'code' | 'diagnostics'

type ExportableVersion = Pick<Version, 'id' | 'number' | 'spec'>

export type StandaloneExport = {
  filename: string
  html: string
  sizeBytes: number
  storageKey: string
}

const PREVIEW_DEVICES: ReadonlyArray<{
  id: PreviewDevice
  label: string
  description: string
}> = [
  { id: 'desktop', label: '桌面', description: '自适应工作区宽度' },
  { id: 'tablet', label: '平板', description: '768 像素宽度' },
  { id: 'mobile', label: '手机', description: '390 像素宽度' },
]

type AppViewerProps = {
  projectId: string
  version: Version | null
  records: RecordRepository
  /** 窄屏 Tab 请求的 pane；变化时同步分段切换。 */
  requestedPane?: ViewerPane
  attempt?: BuildAttempt | null
  buildError?: BuildError | null
  onRetry?: () => void
  retrying?: boolean
}

function artifactKb(html: string): string {
  return `${(new TextEncoder().encode(html).length / 1024).toFixed(1)} KB`
}

/** 把项目标题转为浏览器下载可接受的文件名，不让路径字符离开下载目录。 */
export function createStandaloneFilename(title: string, versionNumber: number): string {
  const normalised = title
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.html?$/i, '')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 64)

  const base = normalised || 'flowforge-app'
  const safeVersion = Number.isInteger(versionNumber) && versionNumber > 0 ? versionNumber : 1
  return `${base}-v${safeVersion}.html`
}

/** localStorage namespace is standalone-only and never reuses Builder project records. */
export function createStandaloneStorageKey(projectId: string, versionId: string): string {
  const segment = (value: string, fallback: string) => {
    const safe = value
      .normalize('NFKC')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64)
    return safe || fallback
  }

  return `flowforge-export-${segment(projectId, 'project')}-${segment(versionId, 'version')}`
}

/**
 * P1 Export 的编译边界：必须从当前 Version 的 AppSpec 重新生成 standalone 产物，
 * 不下载 embedded iframe 的 srcDoc，也不共享 Builder 的 IndexedDB 数据。
 */
export function createStandaloneExport(projectId: string, version: ExportableVersion): StandaloneExport {
  const storageKey = createStandaloneStorageKey(projectId, version.id)
  const artifact = compileApp(version.spec, { target: 'standalone', storageKey })

  return {
    filename: createStandaloneFilename(version.spec.title, version.number),
    html: artifact.html,
    sizeBytes: artifact.sizeBytes,
    storageKey,
  }
}

/** Runs synchronously from the user click, so browsers retain download permission. */
export function downloadStandaloneExport(exported: StandaloneExport): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('当前环境不支持下载。')
  }

  const blob = new Blob([exported.html], { type: 'text/html;charset=utf-8' })
  const objectUrl = window.URL.createObjectURL(blob)
  const anchor = document.createElement('a')

  try {
    anchor.href = objectUrl
    anchor.download = exported.filename
    anchor.hidden = true
    document.body.appendChild(anchor)
    anchor.click()
  } finally {
    anchor.remove()
    window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 0)
  }
}

/**
 * App Viewer（§4.10/§4.11/§4.12）：PreviewToolbar + AppFrame + CodePanel。
 * iframe srcDoc 加载当前成功版本，经 RuntimeBridge 完成握手与 CRUD 数据桥。
 */
export function AppViewer({
  projectId,
  version,
  records,
  requestedPane,
  attempt = null,
  buildError = null,
  onRetry,
  retrying = false,
}: AppViewerProps) {
  const [pane, setPane] = useState<ViewerPane>('preview')
  const [device, setDevice] = useState<PreviewDevice>('desktop')
  const [frameState, setFrameState] = useState<FrameState>('loading')
  const [frameError, setFrameError] = useState<string | null>(null)
  const [runtimeErrors, setRuntimeErrors] = useState<RuntimeErrorEntry[]>([])
  const [frameKey, setFrameKey] = useState(0)
  const [exportError, setExportError] = useState<string | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const bridgeRef = useRef<RuntimeBridge | null>(null)
  const viewerId = useId()
  const previewTabId = `${viewerId}-preview-tab`
  const codeTabId = `${viewerId}-code-tab`
  const diagnosticsTabId = `${viewerId}-diagnostics-tab`
  const previewPanelId = `${viewerId}-preview-panel`
  const codePanelId = `${viewerId}-code-panel`
  const diagnosticsPanelId = `${viewerId}-diagnostics-panel`

  useEffect(() => {
    if (requestedPane && (version || requestedPane === 'diagnostics')) setPane(requestedPane)
  }, [requestedPane, version])

  const versionId = version?.id ?? null
  const appendRuntimeError = useCallback((message: string) => {
    setRuntimeErrors((current) => [
      ...current.slice(-19),
      {
        id: crypto.randomUUID(),
        message,
        createdAt: new Date().toISOString(),
      },
    ])
  }, [])

  useEffect(() => {
    setRuntimeErrors([])
  }, [versionId])

  useEffect(() => {
    if (!version && (attempt || buildError)) setPane('diagnostics')
  }, [attempt, buildError, version])

  const configureFrame = useCallback(
    (frame: HTMLIFrameElement | null) => {
      iframeRef.current = frame
      bridgeRef.current?.dispose()
      bridgeRef.current = null
      if (!frame || !version) return

      setFrameState('loading')
      setFrameError(null)
      const bridge = new RuntimeBridge({
        projectId,
        spec: version.spec,
        records,
        callbacks: {
          onRuntimeError: (message) => {
            appendRuntimeError(message)
            setFrameError(message)
            setFrameState('error')
          },
        },
      })
      bridge.attach(frame)
      bridgeRef.current = bridge
    },
    [appendRuntimeError, projectId, records, version],
  )

  const handleFrameLoad = useCallback(() => {
    const bridge = bridgeRef.current
    if (!bridge || !iframeRef.current) return
    void bridge.waitForReady().then((result) => {
      if (result.ready) {
        setFrameState('ready')
        setFrameError(null)
      } else {
        appendRuntimeError(result.error ?? '预览握手超时。')
        setFrameState('error')
        setFrameError(result.error ?? '预览握手超时。')
      }
    })
  }, [appendRuntimeError])

  const handleRefresh = useCallback(() => {
    setFrameKey((key) => key + 1)
  }, [])

  const handleExport = useCallback(() => {
    if (!version) return
    try {
      setExportError(null)
      downloadStandaloneExport(createStandaloneExport(projectId, version))
    } catch {
      setExportError('导出未完成。请检查浏览器下载权限后重试。')
    }
  }, [projectId, version])

  return (
    <div className="viewer">
      <div className="viewer__toolbar">
        <div className="viewer__seg" role="tablist" aria-label="预览、代码与诊断切换">
          <button
            type="button"
            role="tab"
            id={previewTabId}
            aria-selected={pane === 'preview'}
            aria-controls={previewPanelId}
            disabled={!version}
            className={pane === 'preview' ? 'viewer__seg-btn viewer__seg-btn--on' : 'viewer__seg-btn'}
            onClick={() => setPane('preview')}
          >
            预览
          </button>
          <button
            type="button"
            role="tab"
            id={codeTabId}
            aria-selected={pane === 'code'}
            aria-controls={codePanelId}
            disabled={!version}
            className={pane === 'code' ? 'viewer__seg-btn viewer__seg-btn--on' : 'viewer__seg-btn'}
            onClick={() => setPane('code')}
          >
            代码
          </button>
          <button
            type="button"
            role="tab"
            id={diagnosticsTabId}
            aria-selected={pane === 'diagnostics'}
            aria-controls={diagnosticsPanelId}
            className={pane === 'diagnostics' ? 'viewer__seg-btn viewer__seg-btn--on' : 'viewer__seg-btn'}
            onClick={() => setPane('diagnostics')}
          >
            问题 / Console
          </button>
        </div>
        {version ? <span className="version-tag">v{version.number}</span> : null}
        {version?.provenance === 'fixture' ? (
          <span className="badge badge--warning" title="本地演示数据，非真实模型输出">
            演示数据
          </span>
        ) : null}
        {pane === 'preview' && version ? (
          <div className="viewer__devices" role="group" aria-label="预览设备宽度">
            {PREVIEW_DEVICES.map((option) => (
              <button
                key={option.id}
                type="button"
                className={device === option.id ? 'viewer__device-btn viewer__device-btn--on' : 'viewer__device-btn'}
                aria-pressed={device === option.id}
                title={option.description}
                onClick={() => setDevice(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="viewer__toolbar-right">
          {version ? (
            <button
              type="button"
              className="viewer__export"
              title="导出当前 Version 的离线单文件 HTML"
              onClick={handleExport}
            >
              导出 HTML
            </button>
          ) : null}
          {pane === 'preview' && version ? (
            <button
              type="button"
              className="viewer__refresh"
              aria-label="刷新预览"
              title="刷新预览"
              onClick={handleRefresh}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6" />
              </svg>
            </button>
          ) : null}
        </div>
      </div>

      {exportError ? (
        <div className="viewer__export-error" role="alert">
          {exportError}
        </div>
      ) : null}

      {pane === 'preview' && version ? (
        <div
          id={previewPanelId}
          role="tabpanel"
          aria-labelledby={previewTabId}
          className="viewer__pane"
          tabIndex={0}
        >
          {frameState === 'error' ? (
            <div className="frame-error" role="alert">
              <span className="frame-error__text">预览运行出错 · {frameError}</span>
              <button type="button" className="error-banner__retry" onClick={handleRefresh}>
                重新加载
              </button>
            </div>
          ) : null}
          {frameState === 'loading' ? (
            <div className="viewer__loading">
              <span className="spinner spinner--lg" aria-hidden="true" />
              <span>正在加载预览…</span>
            </div>
          ) : null}
          <div className="viewer__frame-scroll" data-device={device}>
            <div className={`viewer__frame-viewport viewer__frame-viewport--${device}`}>
              <iframe
                key={`${version.id}:${frameKey}`}
                ref={configureFrame}
                className={frameState === 'error' ? 'app-frame app-frame--dimmed' : 'app-frame'}
                sandbox="allow-scripts allow-forms"
                title="生成的应用预览"
                srcDoc={version.artifactHtml}
                onLoad={handleFrameLoad}
              />
            </div>
          </div>
        </div>
      ) : pane === 'code' && version ? (
        <div
          id={codePanelId}
          role="tabpanel"
          aria-labelledby={codeTabId}
          className="viewer__pane viewer__pane--code"
          tabIndex={0}
        >
          <div className="code-panel__head">
            只读 · Version {version.number} 编译产物 · 单文件 HTML · {artifactKb(version.artifactHtml)}
          </div>
          <div className="code-panel" tabIndex={0} aria-label="生成的应用源码">
            <pre>
              <code>
                {version.artifactHtml.split('\n').map((line, index) => (
                  <div key={index} className="code-panel__line">
                    <span className="code-panel__ln" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span>{line || ' '}</span>
                  </div>
                ))}
              </code>
            </pre>
          </div>
        </div>
      ) : pane === 'diagnostics' ? (
        <div
          id={diagnosticsPanelId}
          role="tabpanel"
          aria-labelledby={diagnosticsTabId}
          className="viewer__pane viewer__pane--diagnostics"
          tabIndex={0}
        >
          <RuntimeDiagnostics
            attempt={attempt}
            version={version}
            buildError={buildError}
            runtimeErrors={runtimeErrors}
            onRetry={onRetry}
            retrying={retrying}
          />
        </div>
      ) : (
        <div className="empty-state empty-state--viewer">
          <div className="empty-state__icon" aria-hidden="true">
            ▦
          </div>
          <div className="empty-state__title">还没有可预览的版本</div>
          <div className="empty-state__desc">先在下方描述需求</div>
        </div>
      )}
    </div>
  )
}
