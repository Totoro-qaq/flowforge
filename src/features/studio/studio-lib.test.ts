import { describe, expect, it } from 'vitest'

import { compileApp } from '@/compiler/compile-app'
import { verifyArtifact } from '@/compiler/verifier'
import type { Project, Version } from '@/domain/project'
import {
  activityRegistrationPlan,
  activityRegistrationPrompt,
  activityRegistrationSpec,
} from '@/test-fixtures'

import { deriveTimeline } from './studio-lib'

const timestamp = '2026-07-23T12:00:00.000Z'

function makeReadyProjectAndVersion(): { project: Project; version: Version } {
  const artifact = compileApp(activityRegistrationSpec)
  const verification = verifyArtifact(activityRegistrationSpec, artifact)

  const project: Project = {
    id: 'project_1',
    title: activityRegistrationPlan.title,
    initialPrompt: activityRegistrationPrompt,
    deliveryMode: 'full-ai',
    phase: 'ready',
    draftPlan: activityRegistrationPlan,
    approvedPlan: activityRegistrationPlan,
    activeAttemptId: null,
    currentVersionId: 'version_1',
    lastSuccessfulVersionId: 'version_1',
    lastError: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  const version: Version = {
    id: 'version_1',
    projectId: project.id,
    number: 1,
    sourceKind: 'initial',
    sourcePrompt: activityRegistrationPrompt,
    baseVersionId: null,
    planSnapshot: activityRegistrationPlan,
    spec: activityRegistrationSpec,
    changeSet: {
      addedFields: activityRegistrationSpec.entity.fields.map((field) => field.id),
      removedFields: [],
      changedFields: [],
      copyChanged: false,
      themeChanged: false,
    },
    provenance: 'fixture',
    artifactHtml: artifact.html,
    nodeManifest: artifact.nodeManifest,
    verification,
    createdAt: timestamp,
  }

  return { project, version }
}

describe('Studio timeline', () => {
  it('shows truthful completion details for every node in a ready project', () => {
    const { project, version } = makeReadyProjectAndVersion()
    const timeline = deriveTimeline(project, version)

    expect(timeline.every((node) => node.state === 'done')).toBe(true)
    expect(timeline.every((node) => node.desc !== '待执行')).toBe(true)
    expect(timeline.find((node) => node.id === 'architect')?.desc).toContain('AppSpec 已生成')
    expect(timeline.find((node) => node.id === 'builder')?.desc).toContain('KB')
    expect(timeline.find((node) => node.id === 'handshake')?.desc).toContain('Version 1')
  })
})
