import {
  BuildAttemptSchema,
  ProjectSchema,
  type BuildAttempt,
  type Project,
  type ProjectRepositoryContract,
  type Version,
  VersionSchema,
} from '../domain/project'
import type { BuildError } from '../domain/errors'
import { RunEventSchema, type RunEvent } from '../domain/run-event'
import { createBuildError } from '../domain/errors'
import { ProductPlanSchema, type ProductPlan } from '../domain/product-plan'

import {
  PersistenceError,
  getAllByIndex,
  getAllValues,
  getValue,
  putValue,
  withTransaction,
} from './db'

function now(): string {
  return new Date().toISOString()
}

function cloneProject(project: Project, patch: Partial<Project>): Project {
  return ProjectSchema.parse({
    ...project,
    ...patch,
    updatedAt: now(),
  })
}

function assertProject(value: Project | undefined, projectId: string): Project {
  if (!value) {
    throw new PersistenceError('PROJECT_DATA_CORRUPTED', `未找到项目 ${projectId}。`)
  }

  return ProjectSchema.parse(value)
}

function assertAttempt(value: BuildAttempt | undefined, attemptId: string): BuildAttempt {
  if (!value) {
    throw new PersistenceError('PROJECT_DATA_CORRUPTED', `未找到构建尝试 ${attemptId}。`)
  }

  return BuildAttemptSchema.parse(value)
}

export class ProjectRepository implements ProjectRepositoryContract {
  async createProject(project: Project): Promise<Project> {
    const parsed = ProjectSchema.parse(project)

    return withTransaction(['projects'], 'readwrite', async ({ projects }) => {
      const existing = await getValue<Project>(projects, parsed.id)
      if (existing) {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', `项目 ${parsed.id} 已存在。`)
      }
      await putValue(projects, parsed)
      return parsed
    })
  }

  async getProject(projectId: string): Promise<Project | null> {
    return withTransaction(['projects'], 'readonly', async ({ projects }) => {
      const value = await getValue<Project>(projects, projectId)
      return value ? ProjectSchema.parse(value) : null
    })
  }

  async listProjects(): Promise<Project[]> {
    return withTransaction(['projects'], 'readonly', async ({ projects }) => {
      const values = await getAllValues<Project>(projects)
      return values
        .map((project) => ProjectSchema.parse(project))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    })
  }

  /** Read-only attempt history for diagnostics, newest build first. */
  async listBuildAttempts(projectId: string): Promise<BuildAttempt[]> {
    return withTransaction(['buildAttempts'], 'readonly', async ({ buildAttempts }) => {
      const values = await getAllByIndex<BuildAttempt>(
        buildAttempts,
        'projectId',
        projectId,
      )

      return values
        .map((attempt) => BuildAttemptSchema.parse(attempt))
        .sort((left, right) => (
          right.startedAt.localeCompare(left.startedAt) ||
          right.id.localeCompare(left.id)
        ))
    })
  }

  async saveDraftPlan(input: {
    projectId: string
    attemptId: string
    plan: ProductPlan
    provenance: 'ai' | 'fixture'
  }): Promise<Project> {
    const plan = ProductPlanSchema.parse(input.plan)

    return withTransaction(['projects', 'buildAttempts'], 'readwrite', async ({ projects, buildAttempts }) => {
      const project = assertProject(await getValue<Project>(projects, input.projectId), input.projectId)
      const attempt = assertAttempt(await getValue<BuildAttempt>(buildAttempts, input.attemptId), input.attemptId)

      if (attempt.projectId !== project.id || attempt.status !== 'running') {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', '计划不能写入非活动构建尝试。')
      }

      const completedAttempt = BuildAttemptSchema.parse({
        ...attempt,
        stage: 'planner',
        status: 'completed',
        provenance: input.provenance,
        finishedAt: now(),
      })
      const next = cloneProject(project, {
        title: plan.title,
        draftPlan: plan,
        phase: 'awaiting_plan_approval',
        activeAttemptId: null,
        lastError: null,
      })

      await putValue(buildAttempts, completedAttempt)
      await putValue(projects, next)
      return next
    })
  }

  async approvePlan(input: { projectId: string; plan: ProductPlan }): Promise<Project> {
    const plan = ProductPlanSchema.parse(input.plan)

    return withTransaction(['projects'], 'readwrite', async ({ projects }) => {
      const project = assertProject(await getValue<Project>(projects, input.projectId), input.projectId)
      if (project.phase !== 'awaiting_plan_approval') {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', '当前项目不处于计划审批状态。')
      }

      const next = cloneProject(project, {
        title: plan.title,
        draftPlan: plan,
        approvedPlan: plan,
        phase: 'draft',
        activeAttemptId: null,
        lastError: null,
      })
      await putValue(projects, next)
      return next
    })
  }

  async createAttempt(attempt: BuildAttempt): Promise<BuildAttempt> {
    const parsed = BuildAttemptSchema.parse(attempt)

    return withTransaction(['projects', 'buildAttempts'], 'readwrite', async ({ projects, buildAttempts }) => {
      const project = assertProject(await getValue<Project>(projects, parsed.projectId), parsed.projectId)
      const existing = await getValue<BuildAttempt>(buildAttempts, parsed.id)
      if (existing) {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', `构建尝试 ${parsed.id} 已存在。`)
      }
      if (project.activeAttemptId) {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', '同一项目同时只能存在一个活动构建。')
      }

      const phase = parsed.stage === 'planner' ? 'planning' : 'building'
      const nextProject = cloneProject(project, {
        phase,
        activeAttemptId: parsed.id,
        lastError: null,
      })

      await putValue(buildAttempts, parsed)
      await putValue(projects, nextProject)
      return parsed
    })
  }

  async appendRunEvent(event: RunEvent): Promise<void> {
    const parsed = RunEventSchema.parse(event)

    await withTransaction(['projects', 'buildAttempts'], 'readwrite', async ({ projects, buildAttempts }) => {
      const attempt = assertAttempt(await getValue<BuildAttempt>(buildAttempts, parsed.attemptId), parsed.attemptId)
      const events = [...attempt.events, parsed]
      const next = BuildAttemptSchema.parse({
        ...attempt,
        stage: parsed.stage,
        events,
      })
      await putValue(buildAttempts, next)

      if (parsed.status !== 'started') return
      const project = await getValue<Project>(projects, attempt.projectId)
      if (!project || project.activeAttemptId !== attempt.id) return
      const nextPhase = phaseForBuildStage(parsed.stage)
      if (ProjectSchema.parse(project).phase === nextPhase) return
      await putValue(projects, cloneProject(ProjectSchema.parse(project), { phase: nextPhase }))
    })
  }

  async cancelAttempt(input: {
    projectId: string
    attemptId: string
    expectedStatus: 'running'
  }): Promise<void> {
    await withTransaction(['projects', 'buildAttempts'], 'readwrite', async ({ projects, buildAttempts }) => {
      const project = assertProject(await getValue<Project>(projects, input.projectId), input.projectId)
      const attempt = assertAttempt(await getValue<BuildAttempt>(buildAttempts, input.attemptId), input.attemptId)

      if (
        attempt.projectId !== project.id ||
        attempt.status !== input.expectedStatus ||
        project.activeAttemptId !== attempt.id
      ) {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', '构建尝试状态已变化，无法取消。')
      }

      const cancelledAt = now()
      const cancelledAttempt = BuildAttemptSchema.parse({
        ...attempt,
        status: 'cancelled',
        errorCode: undefined,
        finishedAt: cancelledAt,
        events: [
          ...attempt.events,
          {
            id: `${attempt.id}:cancelled:${attempt.events.length + 1}`,
            attemptId: attempt.id,
            stage: attempt.stage,
            status: 'cancelled',
            summary: '用户停止了当前构建。',
            createdAt: cancelledAt,
          },
        ],
      })
      const nextProject = cloneProject(project, {
        phase: 'cancelled',
        activeAttemptId: null,
      })

      await putValue(buildAttempts, cancelledAttempt)
      await putValue(projects, nextProject)
    })
  }

  async commitVersion(input: {
    projectId: string
    expectedAttemptId: string
    version: Version
    completedAttempt: BuildAttempt
  }): Promise<Project> {
    const version = VersionSchema.parse(input.version)
    const completedAttempt = BuildAttemptSchema.parse(input.completedAttempt)

    return withTransaction(['projects', 'versions', 'buildAttempts'], 'readwrite', async ({
      projects,
      versions,
      buildAttempts,
    }) => {
      const project = assertProject(await getValue<Project>(projects, input.projectId), input.projectId)
      if (project.activeAttemptId !== input.expectedAttemptId || version.projectId !== project.id) {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', '候选版本已过期，无法覆盖当前项目。')
      }
      if (completedAttempt.id !== input.expectedAttemptId || completedAttempt.status !== 'completed') {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', '只能提交已完成的构建尝试。')
      }

      const next = cloneProject(project, {
        phase: 'ready',
        activeAttemptId: null,
        currentVersionId: version.id,
        lastSuccessfulVersionId: version.id,
        lastError: null,
      })
      await putValue(versions, version)
      await putValue(buildAttempts, completedAttempt)
      await putValue(projects, next)
      return next
    })
  }

  async failAttempt(input: { projectId: string; attempt: BuildAttempt; error: BuildError }): Promise<Project> {
    const error = input.error
    const failedAt = now()

    return withTransaction(['projects', 'buildAttempts'], 'readwrite', async ({ projects, buildAttempts }) => {
      const project = assertProject(await getValue<Project>(projects, input.projectId), input.projectId)
      const existing = assertAttempt(await getValue<BuildAttempt>(buildAttempts, input.attempt.id), input.attempt.id)
      if (project.activeAttemptId !== existing.id) {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', '失败构建已不再是当前活动尝试。')
      }

      const failedAttempt = BuildAttemptSchema.parse({
        ...existing,
        status: 'failed',
        errorCode: error.code,
        finishedAt: failedAt,
        events: [
          ...existing.events,
          {
            id: `${existing.id}:failed:${existing.events.length + 1}`,
            attemptId: existing.id,
            stage: error.stage === 'repository' ? existing.stage : error.stage,
            status: 'failed',
            summary: error.message,
            errorCode: error.code,
            createdAt: failedAt,
          },
        ],
      })
      const next = cloneProject(project, {
        phase: 'failed',
        activeAttemptId: null,
        lastError: error,
      })

      await putValue(buildAttempts, failedAttempt)
      await putValue(projects, next)
      return next
    })
  }

  async markInterrupted(): Promise<void> {
    await withTransaction(['projects', 'buildAttempts'], 'readwrite', async ({ projects, buildAttempts }) => {
      const attempts = await getAllValues<BuildAttempt>(buildAttempts)
      const runningAttempts = attempts.filter((attempt) => attempt.status === 'running')

      for (const candidate of runningAttempts) {
        const attempt = BuildAttemptSchema.parse(candidate)
        const interruptedAt = now()
        const interruptedAttempt = BuildAttemptSchema.parse({
          ...attempt,
          status: 'interrupted',
          finishedAt: interruptedAt,
          events: [
            ...attempt.events,
            {
              id: `${attempt.id}:interrupted:${attempt.events.length + 1}`,
              attemptId: attempt.id,
              stage: attempt.stage,
              status: 'interrupted',
              summary: '页面在构建完成前关闭。',
              createdAt: interruptedAt,
            },
          ],
        })
        await putValue(buildAttempts, interruptedAttempt)

        const project = await getValue<Project>(projects, attempt.projectId)
        if (project && project.activeAttemptId === attempt.id) {
          const nextProject = cloneProject(ProjectSchema.parse(project), {
            phase: 'interrupted',
            activeAttemptId: null,
            lastError: createBuildError('RUN_CANCELLED', '上一次构建因页面关闭而中断。', {
              stage: attempt.stage,
              retryable: true,
            }),
          })
          await putValue(projects, nextProject)
        }
      }
    })
  }
}

function phaseForBuildStage(stage: BuildAttempt['stage']): Project['phase'] {
  switch (stage) {
    case 'planner':
      return 'planning'
    case 'architect':
    case 'app_compiler':
      return 'building'
    case 'artifact_verifier':
      return 'verifying'
    case 'preview_handshake':
      return 'preview_handshake'
    case 'save':
      return 'saving'
  }
}
