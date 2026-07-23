import { artifactVerifier } from '@/compiler/verifier'
import { trustedAppCompiler } from '@/compiler/compile-app'
import type { PlannerInput } from '@/domain/product-plan'
import { AgentApiClient } from '@/orchestration/agent-api-client'
import { RunCoordinator } from '@/orchestration/run-coordinator'
import { IframePreviewHandshake } from '@/features/preview/preview-handshake'
import { ProjectRepository } from '@/persistence/project-repository'
import { RecordRepository } from '@/persistence/record-repository'
import { VersionRepository } from '@/persistence/version-repository'

/**
 * Studio / Dashboard 共用的客户端运行时组装根。
 * 模块级单例：Dashboard 创建项目后客户端跳转到 Studio，进行中的构建不中断。
 */
export type StudioRuntime = {
  coordinator: RunCoordinator
  previewHandshake: IframePreviewHandshake
  projects: ProjectRepository
  versions: VersionRepository
  records: RecordRepository
}

let runtime: StudioRuntime | null = null

export function getStudioRuntime(): StudioRuntime {
  if (!runtime) {
    const previewHandshake = new IframePreviewHandshake()
    runtime = {
      coordinator: new RunCoordinator({
        agentApi: new AgentApiClient(),
        compiler: trustedAppCompiler,
        verifier: artifactVerifier,
        repository: new ProjectRepository(),
        versions: new VersionRepository(),
        previewHandshake,
      }),
      previewHandshake,
      projects: new ProjectRepository(),
      versions: new VersionRepository(),
      records: new RecordRepository(),
    }
  }
  return runtime
}

/**
 * Dashboard 创建项目时暂存 PlannerInput（含意图 chip 映射出的 themePreference），
 * Studio 进入 draft 项目时取出并自动发起 Planner 阶段。
 * 仅内存持有：页面刷新后丢失，Studio 回退到 initialPrompt + 默认 neutral/comfortable。
 */
const pendingPlans = new Map<string, PlannerInput>()

export function rememberPendingPlan(projectId: string, input: PlannerInput): void {
  pendingPlans.set(projectId, input)
}

export function takePendingPlan(projectId: string): PlannerInput | undefined {
  const input = pendingPlans.get(projectId)
  pendingPlans.delete(projectId)
  return input
}

export const DEFAULT_THEME_PREFERENCE: PlannerInput['themePreference'] = {
  preset: 'neutral',
  density: 'comfortable',
}

export function buildPlannerInput(input: {
  prompt: string
  locale: PlannerInput['locale']
  themePreference?: PlannerInput['themePreference']
}): PlannerInput {
  return {
    prompt: input.prompt,
    locale: input.locale,
    themePreference: input.themePreference ?? DEFAULT_THEME_PREFERENCE,
    generationLimits: { maxFields: 6, allowedViews: ['table'] },
  }
}
