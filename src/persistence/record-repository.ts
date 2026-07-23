import {
  MAX_RECORDS_PER_PROJECT,
  BusinessRecordSchema,
  BusinessRecordStoreSchema,
  type BusinessRecord,
  type BusinessRecordStore,
} from '../domain/project'
import type { AppField, AppSpec } from '../domain/app-spec'

import { PersistenceError, getValue, putValue, withTransaction } from './db'

function now(): string {
  return new Date().toISOString()
}

function randomId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }

  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function emptyStore(projectId: string, spec: AppSpec): BusinessRecordStore {
  return BusinessRecordStoreSchema.parse({
    projectId,
    entityId: spec.entity.id,
    schemaVersion: spec.schemaVersion,
    records: [],
    updatedAt: now(),
  })
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))
}

function coerceFieldValue(field: AppField, value: unknown): unknown {
  if (value === undefined) {
    return coerceFieldValue(field, field.defaultValue ?? null)
  }

  if (value === null) {
    if (field.required) {
      throw new PersistenceError('PROJECT_DATA_CORRUPTED', `${field.label} 为必填字段。`)
    }
    return null
  }

  if (field.type === 'text') {
    if (typeof value !== 'string' || value.length > 500) {
      throw new PersistenceError('PROJECT_DATA_CORRUPTED', `${field.label} 必须是长度不超过 500 的文本。`)
    }
    if (field.required && value.trim().length === 0) {
      throw new PersistenceError('PROJECT_DATA_CORRUPTED', `${field.label} 为必填字段。`)
    }
    return value.trim()
  }

  if (field.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new PersistenceError('PROJECT_DATA_CORRUPTED', `${field.label} 必须是有效数字。`)
    }
    return value
  }

  if (field.type === 'boolean') {
    if (typeof value !== 'boolean') {
      throw new PersistenceError('PROJECT_DATA_CORRUPTED', `${field.label} 必须是布尔值。`)
    }
    return value
  }

  if (field.type === 'date') {
    if (typeof value !== 'string' || !isIsoDate(value)) {
      throw new PersistenceError('PROJECT_DATA_CORRUPTED', `${field.label} 必须是 YYYY-MM-DD 日期。`)
    }
    return value
  }

  if (field.type === 'select') {
    if (typeof value !== 'string' || !field.options?.some((option) => option.value === value)) {
      throw new PersistenceError('PROJECT_DATA_CORRUPTED', `${field.label} 必须是预设选项。`)
    }
    return value
  }

  throw new PersistenceError('PROJECT_DATA_CORRUPTED', `不支持字段类型 ${(field as AppField).type}。`)
}

export function normalizeRecordValues(spec: AppSpec, values: Record<string, unknown>): Record<string, unknown> {
  const allowedIds = new Set(spec.entity.fields.map((field) => field.id))
  for (const key of Object.keys(values)) {
    if (!allowedIds.has(key)) {
      throw new PersistenceError('PROJECT_DATA_CORRUPTED', `字段 ${key} 不属于当前应用。`)
    }
  }

  return Object.fromEntries(
    spec.entity.fields.map((field) => [field.id, coerceFieldValue(field, values[field.id])]),
  )
}

function parseStore(value: BusinessRecordStore | undefined, projectId: string, spec: AppSpec): BusinessRecordStore {
  if (!value) {
    return emptyStore(projectId, spec)
  }

  const store = BusinessRecordStoreSchema.parse(value)
  if (store.projectId !== projectId || store.entityId !== spec.entity.id) {
    throw new PersistenceError('PROJECT_DATA_CORRUPTED', '业务数据与当前应用实体不匹配。')
  }
  return store
}

export class RecordRepository {
  async list(projectId: string, spec: AppSpec): Promise<BusinessRecord[]> {
    return withTransaction(['businessRecords'], 'readonly', async ({ businessRecords }) => {
      const value = await getValue<BusinessRecordStore>(businessRecords, projectId)
      return parseStore(value, projectId, spec).records
    })
  }

  async create(projectId: string, spec: AppSpec, values: Record<string, unknown>): Promise<BusinessRecord[]> {
    return withTransaction(['businessRecords'], 'readwrite', async ({ businessRecords }) => {
      const existing = await getValue<BusinessRecordStore>(businessRecords, projectId)
      const store = parseStore(existing, projectId, spec)
      if (store.records.length >= MAX_RECORDS_PER_PROJECT) {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', `每个项目最多保存 ${MAX_RECORDS_PER_PROJECT} 条记录。`)
      }

      const timestamp = now()
      const record = BusinessRecordSchema.parse({
        id: randomId('record'),
        createdAt: timestamp,
        updatedAt: timestamp,
        values: normalizeRecordValues(spec, values),
      })
      const next = BusinessRecordStoreSchema.parse({
        ...store,
        records: [...store.records, record],
        updatedAt: timestamp,
      })
      await putValue(businessRecords, next)
      return next.records
    })
  }

  async update(
    projectId: string,
    spec: AppSpec,
    recordId: string,
    values: Record<string, unknown>,
  ): Promise<BusinessRecord[]> {
    return withTransaction(['businessRecords'], 'readwrite', async ({ businessRecords }) => {
      const existing = await getValue<BusinessRecordStore>(businessRecords, projectId)
      const store = parseStore(existing, projectId, spec)
      const recordIndex = store.records.findIndex((record) => record.id === recordId)
      if (recordIndex < 0) {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', '记录已不存在。')
      }

      const timestamp = now()
      const previous = store.records[recordIndex]
      const nextRecord = BusinessRecordSchema.parse({
        ...previous,
        updatedAt: timestamp,
        values: normalizeRecordValues(spec, { ...previous.values, ...values }),
      })
      const nextRecords = store.records.slice()
      nextRecords[recordIndex] = nextRecord
      const next = BusinessRecordStoreSchema.parse({
        ...store,
        records: nextRecords,
        updatedAt: timestamp,
      })
      await putValue(businessRecords, next)
      return next.records
    })
  }

  async delete(projectId: string, spec: AppSpec, recordId: string): Promise<BusinessRecord[]> {
    return withTransaction(['businessRecords'], 'readwrite', async ({ businessRecords }) => {
      const existing = await getValue<BusinessRecordStore>(businessRecords, projectId)
      const store = parseStore(existing, projectId, spec)
      const nextRecords = store.records.filter((record) => record.id !== recordId)
      if (nextRecords.length === store.records.length) {
        throw new PersistenceError('PROJECT_DATA_CORRUPTED', '记录已不存在。')
      }

      const next = BusinessRecordStoreSchema.parse({
        ...store,
        records: nextRecords,
        updatedAt: now(),
      })
      await putValue(businessRecords, next)
      return next.records
    })
  }
}
