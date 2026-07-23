import type {
  AppSpec,
  ArchitectInput,
  BuildArtifact,
  ChangeSet,
  RevisionResult,
  VerificationResult,
} from '@/domain/app-spec'
import { createBuildError, type BuildError, type BuildStage } from '@/domain/errors'
import type { PlannerInput, ProductPlan } from '@/domain/product-plan'
import {
  BuildAttemptSchema,
  ProjectSchema,
  type BuildAttempt,
  type Project,
  type RunCoordinatorDependencies,
  type Version,
} from '@/domain/project'
import { MAX_COORDINATOR_PROCESSING_MS, type RunEvent, RunEventSchema } from '@/domain/run-event'
import { stableHash } from '@/compiler/safe-serialize'
import { PersistenceError } from '@/persistence/db'

import { AgentApiClientError } from './agent-api-client'

type ActiveRun = {
  attemptId: string
  controller: AbortController
  stoppedByUser: boolean
  timedOut: boolean
  timeout: ReturnType<typeof setTimeout>
}

export type CreateProjectInput = {
  prompt: string
  locale: PlannerInput['locale']
  themePreference?: PlannerInput['themePreference']
  title?: string
}

export type BuildRunResult = {
  project: Project
  version: Version
  artifact: BuildArtifact
  verification: VerificationResult
}

/**
 * Client-side deterministic workflow driver. It never generates code or model
 * output itself; it only coordinates server Agent calls, local compilation,
 * the sandbox handshake, and atomic IndexedDB persistence.
 */
export class RunCoordinator {
  private readonly activeRuns = new Map<string, ActiveRun>()

  constructor(private readonly dependencies: RunCoordinatorDependencies) {}

  async createProject(input: CreateProjectInput): Promise<Project> {
    const now = new Date().toISOString()
    const project = ProjectSchema.parse({
      id: createId(),
      title: input.title?.trim() || '未命名应用',
      initialPrompt: input.prompt,
      deliveryMode: 'full-ai',
      phase: 'draft',
      draftPlan: null,
      approvedPlan: null,
      activeAttemptId: null,
      currentVersionId: null,
      lastSuccessfulVersionId: null,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    })
    return this.dependencies.repository.createProject(project)
  }

  async planProject(projectId: string, input: PlannerInput): Promise<Project> {
    const project = await this.requireProject(projectId)
    const attempt = this.createAttempt({
      project,
      kind: 'initial',
      prompt: input.prompt,
      inputSnapshot: input,
      stage: 'planner',
    })

    return this.runAttempt(project, attempt, async ({ signal, appendEvent }) => {
      const startedAt = Date.now()
      await appendEvent('planner', 'started', '正在梳理产品范围。')
      const response = await this.dependencies.agentApi.plan(input, {
        requestId: attempt.requestId,
        signal,
      })
      throwIfAborted(signal)
      await appendEvent('planner', 'completed', '已生成可审阅的产品计划。', response.durationMs || elapsed(startedAt))
      return this.dependencies.repository.saveDraftPlan({
        projectId,
        attemptId: attempt.id,
        plan: response.data,
        provenance: response.provenance,
      })
    })
  }

  async approvePlan(projectId: string, plan: ProductPlan): Promise<Project> {
    return this.dependencies.repository.approvePlan({ projectId, plan })
  }

  async buildApprovedPlan(projectId: string): Promise<BuildRunResult> {
    const project = await this.requireProject(projectId)
    if (!project.approvedPlan) {
      throw createBuildError('PLAN_VALIDATION_FAILED', '请先确认产品计划，再开始构建。', {
        stage: 'planner',
        retryable: false,
      })
    }

    const architectInput: ArchitectInput = { approvedPlan: project.approvedPlan }
    const attempt = this.createAttempt({
      project,
      kind: 'initial',
      prompt: project.initialPrompt,
      inputSnapshot: architectInput,
      stage: 'architect',
    })

    return this.runAttempt(project, attempt, async ({ signal, appendEvent, getAttempt }) => {
      const response = await this.runArchitectStage({
        input: architectInput,
        attempt,
        signal,
        appendEvent,
        mode: 'initial',
      })
      if (!isAppSpec(response.data)) {
        throw createBuildError('SPEC_VALIDATION_FAILED', '初始构建返回了不受支持的应用结构。', {
          stage: 'architect',
          retryable: true,
        })
      }
      return this.compileVerifyPreviewAndCommit({
        project,
        getAttempt,
        spec: response.data,
        provenance: response.provenance,
        sourceKind: 'initial',
        sourcePrompt: project.initialPrompt,
        planSnapshot: project.approvedPlan,
        baseVersionId: null,
        changeSet: emptyChangeSet(),
        signal,
        appendEvent,
      })
    })
  }

  async reviseCurrentVersion(input: {
    projectId: string
    revisionPrompt: string
    selectedNode?: ArchitectInput['selectedNode']
  }): Promise<BuildRunResult> {
    const project = await this.requireProject(input.projectId)
    if (!project.approvedPlan || !project.currentVersionId) {
      throw createBuildError('SPEC_VALIDATION_FAILED', '当前项目还没有可修改的已保存版本。', {
        stage: 'architect',
        retryable: false,
      })
    }
    const currentVersion = await this.dependencies.versions.getVersion(project.currentVersionId)
    if (!currentVersion) {
      throw createBuildError('PROJECT_DATA_CORRUPTED', '当前版本无法读取，暂时不能修改。', {
        stage: 'repository',
        retryable: false,
      })
    }
    if (input.selectedNode && !currentVersion.nodeManifest.some((node) => node.nodeId === input.selectedNode?.nodeId)) {
      throw createBuildError('SPEC_VALIDATION_FAILED', '选择的预览元素已失效，请重新选择。', {
        stage: 'architect',
        retryable: false,
      })
    }

    const architectInput: ArchitectInput = {
      approvedPlan: project.approvedPlan,
      currentSpec: currentVersion.spec,
      revisionPrompt: input.revisionPrompt,
      baseVersionId: currentVersion.id,
      ...(input.selectedNode ? { selectedNode: input.selectedNode } : {}),
    }
    const attempt = this.createAttempt({
      project,
      kind: 'revision',
      prompt: input.revisionPrompt,
      inputSnapshot: architectInput,
      stage: 'architect',
    })

    return this.runAttempt(project, attempt, async ({ signal, appendEvent, getAttempt }) => {
      const response = await this.runArchitectStage({
        input: architectInput,
        attempt,
        signal,
        appendEvent,
        mode: 'revision',
      })
      const result = response.data as RevisionResult
      if (result.migrationDecision.kind === 'rejected') {
        throw createBuildError('SPEC_VALIDATION_FAILED', result.migrationDecision.reasons.join(' '), {
          stage: 'architect',
          retryable: true,
        })
      }

      return this.compileVerifyPreviewAndCommit({
        project,
        getAttempt,
        spec: result.spec,
        provenance: response.provenance,
        sourceKind: 'revision',
        sourcePrompt: input.revisionPrompt,
        planSnapshot: null,
        baseVersionId: currentVersion.id,
        changeSet: diffForRevision(currentVersion.spec, result.spec),
        signal,
        appendEvent,
      })
    })
  }

  async stop(projectId: string): Promise<void> {
    const active = this.activeRuns.get(projectId)
    if (!active) return
    active.stoppedByUser = true
    active.controller.abort('stopped-by-user')
    try {
      await this.dependencies.repository.cancelAttempt({
        projectId,
        attemptId: active.attemptId,
        expectedStatus: 'running',
      })
    } catch {
      // A successful response may have reached the atomic commit first. In
      // that race, preserving the committed version is safer than overwriting it.
    }
  }

  async markInterrupted(): Promise<void> {
    for (const active of this.activeRuns.values()) active.controller.abort('page-unload')
    this.activeRuns.clear()
    await this.dependencies.repository.markInterrupted()
  }

  private async runArchitectStage(input: {
    input: ArchitectInput
    attempt: BuildAttempt
    signal: AbortSignal
    appendEvent: AttemptEventWriter
    mode: 'initial' | 'revision'
  }): Promise<{ data: AppSpec | RevisionResult; provenance: 'ai' | 'fixture' }> {
    const startedAt = Date.now()
    await input.appendEvent('architect', 'started', input.mode === 'initial' ? '正在生成应用结构。' : '正在生成受控修改。')
    const response = input.mode === 'initial'
      ? await this.dependencies.agentApi.buildSpec(input.input, { requestId: input.attempt.requestId, signal: input.signal })
      : await this.dependencies.agentApi.reviseSpec(input.input, { requestId: input.attempt.requestId, signal: input.signal })
    throwIfAborted(input.signal)
    await input.appendEvent('architect', 'completed', '应用结构已通过服务端 Schema 校验。', response.durationMs || elapsed(startedAt))
    return response
  }

  private async compileVerifyPreviewAndCommit(input: {
    project: Project
    getAttempt: () => BuildAttempt
    spec: AppSpec
    provenance: 'ai' | 'fixture'
    sourceKind: 'initial' | 'revision'
    sourcePrompt: string
    planSnapshot: ProductPlan | null
    baseVersionId: string | null
    changeSet: ChangeSet
    signal: AbortSignal
    appendEvent: AttemptEventWriter
  }): Promise<BuildRunResult> {
    const compileStarted = Date.now()
    await input.appendEvent('app_compiler', 'started', '正在编译受信任的应用运行时。')
    const artifact = await this.dependencies.compiler.compile({ spec: input.spec, target: 'embedded' })
    throwIfAborted(input.signal)
    await input.appendEvent('app_compiler', 'completed', '应用产物已编译完成。', elapsed(compileStarted))

    const verifyStarted = Date.now()
    await input.appendEvent('artifact_verifier', 'started', '正在校验产物安全边界与功能契约。')
    const verification = await this.dependencies.verifier.verify({ spec: input.spec, artifact })
    throwIfAborted(input.signal)
    if (!verification.passed) {
      throw createBuildError('VERIFY_FAILED', '生成的应用未通过产物校验。', {
        stage: 'artifact_verifier',
        retryable: true,
      })
    }
    await input.appendEvent('artifact_verifier', 'completed', '应用产物已通过校验。', elapsed(verifyStarted))

    const previewStarted = Date.now()
    await input.appendEvent('preview_handshake', 'started', '正在等待沙箱预览就绪。')
    const preview = await this.dependencies.previewHandshake.verify({
      projectId: input.project.id,
      attemptId: input.getAttempt().id,
      artifact,
      signal: input.signal,
    })
    throwIfAborted(input.signal)
    if (!preview.ready) {
      throw createBuildError('PREVIEW_TIMEOUT', preview.error?.message ?? '沙箱预览未能就绪。', {
        stage: 'preview_handshake',
        retryable: true,
      })
    }
    await input.appendEvent('preview_handshake', 'completed', '沙箱预览握手成功。', elapsed(previewStarted))

    await input.appendEvent('save', 'started', '正在原子保存可用版本。')
    const versions = await this.dependencies.versions.listVersions(input.project.id)
    const number = Math.max(0, ...versions.map((version) => version.number)) + 1
    if (number > 20) {
      throw createBuildError('BUILD_FAILED', '当前项目的版本数量已达到上限，请新建项目继续。', {
        stage: 'save',
        retryable: false,
      })
    }
    const version = {
      id: createId(),
      projectId: input.project.id,
      number,
      sourceKind: input.sourceKind,
      sourcePrompt: input.sourcePrompt,
      baseVersionId: input.baseVersionId,
      planSnapshot: input.planSnapshot,
      spec: input.spec,
      changeSet: input.changeSet,
      provenance: input.provenance,
      artifactHtml: artifact.html,
      nodeManifest: artifact.nodeManifest,
      verification,
      createdAt: new Date().toISOString(),
    } satisfies Version
    await input.appendEvent('save', 'completed', '新版本已安全保存。')

    const completedAttempt = BuildAttemptSchema.parse({
      ...input.getAttempt(),
      stage: 'save',
      status: 'completed',
      provenance: input.provenance,
      finishedAt: new Date().toISOString(),
    })
    const project = await this.dependencies.repository.commitVersion({
      projectId: input.project.id,
      expectedAttemptId: input.getAttempt().id,
      version,
      completedAttempt,
    })
    return { project, version, artifact, verification }
  }

  private createAttempt(input: {
    project: Project
    kind: BuildAttempt['kind']
    prompt: string
    inputSnapshot: unknown
    stage: BuildStage
  }): BuildAttempt {
    const now = new Date().toISOString()
    return BuildAttemptSchema.parse({
      id: createId(),
      requestId: createId(),
      projectId: input.project.id,
      kind: input.kind,
      prompt: input.prompt,
      inputHash: stableHash(input.inputSnapshot),
      inputSnapshot: input.inputSnapshot,
      retryOf: null,
      outputRef: null,
      stage: input.stage,
      status: 'running',
      provenance: 'ai',
      events: [],
      startedAt: now,
    })
  }

  private async runAttempt<T>(
    project: Project,
    initialAttempt: BuildAttempt,
    operation: (context: {
      signal: AbortSignal
      appendEvent: AttemptEventWriter
      getAttempt: () => BuildAttempt
    }) => Promise<T>,
  ): Promise<T> {
    if (this.activeRuns.has(project.id)) {
      throw createBuildError('BUILD_FAILED', '该项目已有进行中的构建。', {
        stage: initialAttempt.stage,
        retryable: true,
      })
    }
    const controller = new AbortController()
    const active: ActiveRun = {
      attemptId: initialAttempt.id,
      controller,
      stoppedByUser: false,
      timedOut: false,
      timeout: setTimeout(() => {
        active.timedOut = true
        controller.abort('coordinator-timeout')
      }, MAX_COORDINATOR_PROCESSING_MS),
    }
    this.activeRuns.set(project.id, active)
    let attempt = initialAttempt

    const appendEvent: AttemptEventWriter = async (stage, status, summary, durationMs) => {
      const event = RunEventSchema.parse({
        id: `${attempt.id}:${attempt.events.length + 1}`,
        attemptId: attempt.id,
        stage,
        status,
        summary,
        ...(durationMs === undefined ? {} : { durationMs: Math.min(durationMs, MAX_COORDINATOR_PROCESSING_MS) }),
        createdAt: new Date().toISOString(),
      })
      await this.dependencies.repository.appendRunEvent(event)
      attempt = BuildAttemptSchema.parse({
        ...attempt,
        stage,
        events: [...attempt.events, event],
      })
    }

    try {
      await this.dependencies.repository.createAttempt(attempt)
      return await operation({ signal: controller.signal, appendEvent, getAttempt: () => attempt })
    } catch (error) {
      const buildError = this.normalizeError(error, attempt.stage, active)
      this.dependencies.previewHandshake.disposeCandidate()
      if (buildError.code === 'RUN_CANCELLED') {
        try {
          await this.dependencies.repository.cancelAttempt({
            projectId: project.id,
            attemptId: attempt.id,
            expectedStatus: 'running',
          })
        } catch {
          // Stop can race an atomic completion or an earlier stop; neither
          // should overwrite a successful committed version.
        }
      } else {
        try {
          await this.dependencies.repository.failAttempt({ projectId: project.id, attempt, error: buildError })
        } catch (failure) {
          if (!(failure instanceof PersistenceError)) throw failure
        }
      }
      throw buildError
    } finally {
      clearTimeout(active.timeout)
      this.activeRuns.delete(project.id)
    }
  }

  private async requireProject(projectId: string): Promise<Project> {
    const project = await this.dependencies.repository.getProject(projectId)
    if (!project) {
      throw createBuildError('PROJECT_DATA_CORRUPTED', '项目不存在或已无法读取。', {
        stage: 'repository',
        retryable: false,
      })
    }
    return project
  }

  private normalizeError(error: unknown, stage: BuildStage, active: ActiveRun): BuildError {
    if (isBuildError(error)) return error
    if (active.stoppedByUser) {
      return createBuildError('RUN_CANCELLED', '已停止当前构建。', { stage, retryable: true })
    }
    if (active.timedOut) {
      return createBuildError('AI_TIMEOUT', '构建耗时过长，已安全停止。', { stage, retryable: true })
    }
    if (error instanceof AgentApiClientError) {
      const code = error.code === 'AI_NOT_CONFIGURED'
        ? 'AI_NOT_CONFIGURED'
        : error.code === 'RATE_LIMITED' || error.code === 'CONCURRENT_REQUEST'
          ? 'AI_RATE_LIMITED'
          : error.code === 'AI_TIMEOUT'
            ? 'AI_TIMEOUT'
            : error.code === 'RUN_CANCELLED'
              ? 'RUN_CANCELLED'
              : error.code === 'AI_INVALID_OUTPUT'
                ? stage === 'planner' ? 'PLAN_VALIDATION_FAILED' : 'SPEC_VALIDATION_FAILED'
                : 'BUILD_FAILED'
      return createBuildError(code, error.message, { stage, retryable: error.retryable })
    }
    if (error instanceof PersistenceError) {
      return createBuildError(error.code, error.message, { stage: 'repository', retryable: error.code !== 'PROJECT_DATA_CORRUPTED' })
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      return createBuildError('RUN_CANCELLED', '已停止当前构建。', { stage, retryable: true })
    }
    return createBuildError('BUILD_FAILED', '构建未能完成，请重试。', { stage, retryable: true })
  }
}

type AttemptEventWriter = (
  stage: BuildStage,
  status: RunEvent['status'],
  summary: string,
  durationMs?: number,
) => Promise<void>

function emptyChangeSet(): ChangeSet {
  return {
    addedFields: [],
    removedFields: [],
    changedFields: [],
    copyChanged: false,
    themeChanged: false,
  }
}

function diffForRevision(previous: AppSpec, next: AppSpec): ChangeSet {
  const previousFields = new Map(previous.entity.fields.map((field) => [field.id, field]))
  const nextFields = new Map(next.entity.fields.map((field) => [field.id, field]))
  return {
    addedFields: [...nextFields.keys()].filter((id) => !previousFields.has(id)),
    removedFields: [...previousFields.keys()].filter((id) => !nextFields.has(id)),
    changedFields: [...nextFields.keys()].filter((id) => {
      const oldField = previousFields.get(id)
      const newField = nextFields.get(id)
      return Boolean(oldField && newField && JSON.stringify(oldField) !== JSON.stringify(newField))
    }),
    copyChanged: JSON.stringify(previous.copy) !== JSON.stringify(next.copy),
    themeChanged: JSON.stringify(previous.themeIntent) !== JSON.stringify(next.themeIntent),
  }
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  throw new Error('当前浏览器无法生成安全的本地 ID。')
}

function elapsed(startedAt: number): number {
  return Math.max(0, Date.now() - startedAt)
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException('The operation was aborted.', 'AbortError')
}

function isBuildError(value: unknown): value is BuildError {
  return Boolean(value && typeof value === 'object' && 'code' in value && 'stage' in value && 'retryable' in value)
}

function isAppSpec(value: AppSpec | RevisionResult): value is AppSpec {
  return 'schemaVersion' in value
}
