import { z } from 'zod'

import {
  AppSpecSchema,
  ChangeSetSchema,
  MAX_ARTIFACT_HTML_BYTES,
  NodeManifestEntrySchema,
  VerificationResultSchema,
  type AppSpec,
  type ArchitectInput,
  type BuildArtifact,
  type CompileTarget,
  type RevisionResult,
  type VerificationResult,
} from './app-spec'
import {
  BuildErrorCodeSchema,
  BuildErrorSchema,
  BuildStageSchema,
  type BuildError,
} from './errors'
import {
  MAX_PROMPT_LENGTH,
  ProductPlanSchema,
  createSafeTextSchema,
  type PlannerInput,
  type ProductPlan,
} from './product-plan'
import { IsoDateTimeSchema, RunEventSchema, type RunEvent } from './run-event'

export const MAX_VERSIONS_PER_PROJECT = 20
export const MAX_RECORDS_PER_PROJECT = 200
export const PREVIEW_HANDSHAKE_TIMEOUT_MS = 3_000

export const ProjectPhaseSchema = z.enum([
  'draft',
  'planning',
  'awaiting_plan_approval',
  'building',
  'verifying',
  'preview_handshake',
  'saving',
  'ready',
  'failed',
  'retrying',
  'cancelling',
  'cancelled',
  'interrupted',
])

export type ProjectPhase = z.infer<typeof ProjectPhaseSchema>

export const DeliveryModeSchema = z.enum(['full-ai', 'degraded-mapper'])
export type DeliveryMode = z.infer<typeof DeliveryModeSchema>

const ACTIVE_ATTEMPT_PHASES = new Set<ProjectPhase>([
  'planning',
  'building',
  'verifying',
  'preview_handshake',
  'saving',
  'retrying',
  'cancelling',
])

export function isActiveAttemptPhase(phase: ProjectPhase): boolean {
  return ACTIVE_ATTEMPT_PHASES.has(phase)
}

export const ProjectSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    title: createSafeTextSchema(80),
    initialPrompt: createSafeTextSchema(MAX_PROMPT_LENGTH),
    deliveryMode: DeliveryModeSchema,
    phase: ProjectPhaseSchema,
    draftPlan: ProductPlanSchema.nullable(),
    approvedPlan: ProductPlanSchema.nullable(),
    activeAttemptId: z.string().trim().min(1).max(128).nullable(),
    currentVersionId: z.string().trim().min(1).max(128).nullable(),
    lastSuccessfulVersionId: z.string().trim().min(1).max(128).nullable(),
    lastError: BuildErrorSchema.nullable(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((project, context) => {
    if (isActiveAttemptPhase(project.phase) && !project.activeAttemptId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeAttemptId'],
        message: '执行中的项目必须关联 activeAttemptId。',
      })
    }

    if (!isActiveAttemptPhase(project.phase) && project.activeAttemptId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeAttemptId'],
        message: '非执行中的项目不能保留 activeAttemptId。',
      })
    }

    if (project.phase === 'awaiting_plan_approval' && !project.draftPlan) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['draftPlan'],
        message: '等待计划审批时必须有 draftPlan。',
      })
    }

    if (
      ['building', 'verifying', 'preview_handshake', 'saving'].includes(project.phase) &&
      !project.approvedPlan
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['approvedPlan'],
        message: '构建前必须保存 approvedPlan。',
      })
    }

    if (project.phase === 'ready' && !project.currentVersionId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['currentVersionId'],
        message: 'ready 项目必须指向当前版本。',
      })
    }
  })

export type Project = z.infer<typeof ProjectSchema>

export const VersionSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    projectId: z.string().trim().min(1).max(128),
    number: z.number().int().positive().max(MAX_VERSIONS_PER_PROJECT),
    sourceKind: z.enum(['initial', 'revision']),
    sourcePrompt: createSafeTextSchema(MAX_PROMPT_LENGTH),
    baseVersionId: z.string().trim().min(1).max(128).nullable(),
    planSnapshot: ProductPlanSchema.nullable(),
    spec: AppSpecSchema,
    changeSet: ChangeSetSchema,
    provenance: z.enum(['ai', 'fixture']),
    artifactHtml: z.string().min(1).max(MAX_ARTIFACT_HTML_BYTES),
    nodeManifest: z.array(NodeManifestEntrySchema).min(1).max(100),
    verification: VerificationResultSchema,
    createdAt: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((version, context) => {
    if (version.sourceKind === 'initial' && !version.planSnapshot) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['planSnapshot'],
        message: '初始版本必须保存计划快照。',
      })
    }

    if (version.sourceKind === 'initial' && version.baseVersionId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseVersionId'],
        message: '初始版本不能有 baseVersionId。',
      })
    }

    if (version.sourceKind === 'revision' && !version.baseVersionId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['baseVersionId'],
        message: '修订版本必须引用 baseVersionId。',
      })
    }

    if (!version.verification.passed) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['verification'],
        message: '只有通过 ArtifactVerifier 的候选版本可以持久化为 Version。',
      })
    }
  })

export type Version = z.infer<typeof VersionSchema>

export const BusinessRecordSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
    values: z.record(z.string(), z.unknown()),
  })
  .strict()

export type BusinessRecord = z.infer<typeof BusinessRecordSchema>

export const BusinessRecordStoreSchema = z
  .object({
    projectId: z.string().trim().min(1).max(128),
    entityId: z.string().trim().min(1).max(128),
    schemaVersion: z.number().int().positive(),
    records: z.array(BusinessRecordSchema).max(MAX_RECORDS_PER_PROJECT),
    updatedAt: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((store, context) => {
    const ids = new Set<string>()
    for (const [index, record] of store.records.entries()) {
      if (ids.has(record.id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['records', index, 'id'],
          message: '业务记录 ID 必须唯一。',
        })
      }
      ids.add(record.id)
    }
  })

export type BusinessRecordStore = z.infer<typeof BusinessRecordStoreSchema>

export const BuildAttemptStatusSchema = z.enum([
  'running',
  'failed',
  'completed',
  'cancelled',
  'interrupted',
])

export type BuildAttemptStatus = z.infer<typeof BuildAttemptStatusSchema>

const InputSnapshotSchema = z.any()

export const BuildAttemptSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    requestId: z.string().trim().min(1).max(128),
    projectId: z.string().trim().min(1).max(128),
    kind: z.enum(['initial', 'revision']),
    prompt: createSafeTextSchema(MAX_PROMPT_LENGTH),
    inputHash: z.string().trim().min(16).max(128),
    inputSnapshot: InputSnapshotSchema,
    retryOf: z.string().trim().min(1).max(128).nullable(),
    outputRef: z.string().trim().min(1).max(128).nullable(),
    stage: BuildStageSchema,
    status: BuildAttemptStatusSchema,
    provenance: z.enum(['ai', 'fixture']),
    events: z.array(RunEventSchema).max(100),
    errorCode: BuildErrorCodeSchema.optional(),
    startedAt: IsoDateTimeSchema,
    finishedAt: IsoDateTimeSchema.optional(),
  })
  .strict()
  .superRefine((attempt, context) => {
    if (!Object.prototype.hasOwnProperty.call(attempt, 'inputSnapshot')) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['inputSnapshot'],
        message: 'BuildAttempt 必须保存 inputSnapshot。',
      })
    }

    const isTerminal = attempt.status !== 'running'
    if (isTerminal && !attempt.finishedAt) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['finishedAt'],
        message: '终态 BuildAttempt 必须有 finishedAt。',
      })
    }

    if (!isTerminal && attempt.finishedAt) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['finishedAt'],
        message: 'running BuildAttempt 不能有 finishedAt。',
      })
    }

    for (const [index, event] of attempt.events.entries()) {
      if (event.attemptId !== attempt.id) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['events', index, 'attemptId'],
          message: 'RunEvent 必须属于当前 BuildAttempt。',
        })
      }
    }
  })

export type BuildAttempt = z.infer<typeof BuildAttemptSchema>

export const ProjectPhaseTransitions: Readonly<Record<ProjectPhase, readonly ProjectPhase[]>> = {
  draft: ['planning'],
  planning: ['awaiting_plan_approval', 'failed', 'cancelling', 'interrupted'],
  awaiting_plan_approval: ['planning', 'building'],
  building: ['verifying', 'failed', 'cancelling', 'interrupted'],
  verifying: ['preview_handshake', 'failed', 'interrupted'],
  preview_handshake: ['saving', 'failed', 'cancelling', 'interrupted'],
  saving: ['ready', 'failed', 'interrupted'],
  ready: ['planning', 'building'],
  failed: ['retrying', 'planning', 'building'],
  retrying: ['planning', 'building', 'verifying', 'preview_handshake', 'saving', 'failed', 'cancelling', 'interrupted'],
  cancelling: ['cancelled', 'failed', 'interrupted'],
  cancelled: ['planning', 'building'],
  interrupted: ['retrying', 'planning', 'building'],
}

export function canTransitionProjectPhase(from: ProjectPhase, to: ProjectPhase): boolean {
  return ProjectPhaseTransitions[from].includes(to)
}

export function assertProjectPhaseTransition(from: ProjectPhase, to: ProjectPhase): void {
  if (!canTransitionProjectPhase(from, to)) {
    throw new Error(`非法项目状态迁移：${from} → ${to}`)
  }
}

/** Contracts injected into the client-side deterministic RunCoordinator. */
export interface AgentRequestOptions {
  requestId: string
  signal: AbortSignal
}

export interface AgentResponse<T> {
  data: T
  requestId: string
  provenance: 'ai' | 'fixture'
  durationMs: number
}

export interface AgentApiContract {
  plan(input: PlannerInput, options: AgentRequestOptions): Promise<AgentResponse<ProductPlan>>
  buildSpec(input: ArchitectInput, options: AgentRequestOptions): Promise<AgentResponse<AppSpec>>
  reviseSpec(input: ArchitectInput, options: AgentRequestOptions): Promise<AgentResponse<RevisionResult>>
}

export interface AppCompilerContract {
  compile(input: { spec: AppSpec; target: CompileTarget }): BuildArtifact | Promise<BuildArtifact>
}

export interface ArtifactVerifierContract {
  verify(input: { spec: AppSpec; artifact: BuildArtifact }): VerificationResult | Promise<VerificationResult>
}

export interface PreviewHandshakeResult {
  ready: boolean
  error?: BuildError
}

export interface PreviewHandshakeContract {
  verify(input: {
    projectId: string
    attemptId: string
    artifact: BuildArtifact
    signal: AbortSignal
  }): Promise<PreviewHandshakeResult>
  disposeCandidate(): void
}

export interface ProjectRepositoryContract {
  createProject(project: Project): Promise<Project>
  getProject(projectId: string): Promise<Project | null>
  listBuildAttempts(projectId: string): Promise<BuildAttempt[]>
  saveDraftPlan(input: {
    projectId: string
    attemptId: string
    plan: ProductPlan
    provenance: 'ai' | 'fixture'
  }): Promise<Project>
  approvePlan(input: { projectId: string; plan: ProductPlan }): Promise<Project>
  createAttempt(attempt: BuildAttempt): Promise<BuildAttempt>
  appendRunEvent(event: RunEvent): Promise<void>
  cancelAttempt(input: { projectId: string; attemptId: string; expectedStatus: 'running' }): Promise<void>
  commitVersion(input: {
    projectId: string
    expectedAttemptId: string
    version: Version
    completedAttempt: BuildAttempt
  }): Promise<Project>
  failAttempt(input: { projectId: string; attempt: BuildAttempt; error: BuildError }): Promise<Project>
  markInterrupted(): Promise<void>
}

export interface VersionReaderContract {
  getVersion(versionId: string): Promise<Version | null>
  listVersions(projectId: string): Promise<Version[]>
}

export interface RunCoordinatorDependencies {
  agentApi: AgentApiContract
  compiler: AppCompilerContract
  verifier: ArtifactVerifierContract
  repository: ProjectRepositoryContract
  versions: VersionReaderContract
  previewHandshake: PreviewHandshakeContract
}
