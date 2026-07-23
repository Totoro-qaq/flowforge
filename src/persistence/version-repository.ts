import { VersionSchema, type Version } from '../domain/project'

import { getAllByIndex, getValue, putValue, withTransaction } from './db'

/** Read-oriented API kept separate from ProjectRepository's atomic commit path. */
export class VersionRepository {
  async getVersion(versionId: string): Promise<Version | null> {
    return withTransaction(['versions'], 'readonly', async ({ versions }) => {
      const value = await getValue<Version>(versions, versionId)
      return value ? VersionSchema.parse(value) : null
    })
  }

  async listVersions(projectId: string): Promise<Version[]> {
    return withTransaction(['versions'], 'readonly', async ({ versions }) => {
      const values = await getAllByIndex<Version>(versions, 'projectId', projectId)
      return values
        .map((version) => VersionSchema.parse(version))
        .sort((left, right) => right.number - left.number)
    })
  }

  /** Used only by fixture setup/import; successful runtime commits use ProjectRepository.commitVersion. */
  async seedVersion(version: Version): Promise<Version> {
    const parsed = VersionSchema.parse(version)
    return withTransaction(['versions'], 'readwrite', async ({ versions }) => {
      await putValue(versions, parsed)
      return parsed
    })
  }
}
