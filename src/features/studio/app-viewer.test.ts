import { describe, expect, it } from 'vitest'

import { taskListSpec } from '@/test-fixtures'

import {
  createStandaloneExport,
  createStandaloneFilename,
  createStandaloneStorageKey,
} from './app-viewer'

describe('AppViewer P1 HTML export helpers', () => {
  it('creates a safe, deterministic HTML download filename', () => {
    expect(createStandaloneFilename('任务列表', 3)).toBe('任务列表-v3.html')
    expect(createStandaloneFilename('../../<unsafe>.html', 0)).toBe('unsafe-v1.html')
    expect(createStandaloneFilename('   ', 2)).toBe('flowforge-app-v2.html')
  })

  it('creates a standalone-only storage namespace from project and version ids', () => {
    expect(createStandaloneStorageKey('project_1', 'version_2')).toBe('flowforge-export-project_1-version_2')
    expect(createStandaloneStorageKey('project / 1', 'version / 2')).toBe('flowforge-export-project-1-version-2')
  })

  it('recompiles the current Version with the standalone target before download', () => {
    const exported = createStandaloneExport('project_1', {
      id: 'version_2',
      number: 2,
      spec: taskListSpec,
    })

    expect(exported.filename).toBe('通用任务列表-v2.html')
    expect(exported.storageKey).toBe('flowforge-export-project_1-version_2')
    expect(exported.sizeBytes).toBeGreaterThan(0)
    expect(exported.html).toContain('"target":"standalone"')
    expect(exported.html).toContain('flowforge-export-project_1-version_2')
    expect(exported.html).toContain('localStorage')
  })
})
