/**
 * Tiny native IndexedDB wrapper. Keeping this dependency-free makes the
 * persistence boundary explicit and avoids server-only imports in the client
 * runtime.
 */

export const FLOWFORGE_DB_NAME = 'flowforge'
export const FLOWFORGE_DB_VERSION = 1

export const FLOWFORGE_STORES = [
  'projects',
  'versions',
  'businessRecords',
  'buildAttempts',
  'settings',
] as const

export type FlowForgeStoreName = (typeof FLOWFORGE_STORES)[number]

type StoreMap = Partial<Record<FlowForgeStoreName, IDBObjectStore>>

export class PersistenceError extends Error {
  constructor(
    public readonly code: 'STORAGE_UNAVAILABLE' | 'STORAGE_QUOTA_EXCEEDED' | 'PROJECT_DATA_CORRUPTED',
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'PersistenceError'
  }
}

let databasePromise: Promise<IDBDatabase> | null = null

function assertIndexedDb(): IDBFactory {
  if (typeof indexedDB === 'undefined') {
    throw new PersistenceError('STORAGE_UNAVAILABLE', '当前浏览器不支持 IndexedDB。')
  }

  return indexedDB
}

function asPersistenceError(error: unknown): PersistenceError {
  if (error instanceof PersistenceError) {
    return error
  }

  const domError = error instanceof DOMException ? error : null
  if (domError?.name === 'QuotaExceededError') {
    return new PersistenceError('STORAGE_QUOTA_EXCEEDED', '本地存储空间不足。', error)
  }

  return new PersistenceError('STORAGE_UNAVAILABLE', '本地数据暂时无法读写。', error)
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
    transaction.onerror = () => reject(transaction.error)
  })
}

function createStores(database: IDBDatabase): void {
  if (!database.objectStoreNames.contains('projects')) {
    database.createObjectStore('projects', { keyPath: 'id' })
  }

  if (!database.objectStoreNames.contains('versions')) {
    const store = database.createObjectStore('versions', { keyPath: 'id' })
    store.createIndex('projectId', 'projectId', { unique: false })
  }

  if (!database.objectStoreNames.contains('businessRecords')) {
    database.createObjectStore('businessRecords', { keyPath: 'projectId' })
  }

  if (!database.objectStoreNames.contains('buildAttempts')) {
    const store = database.createObjectStore('buildAttempts', { keyPath: 'id' })
    store.createIndex('projectId', 'projectId', { unique: false })
  }

  if (!database.objectStoreNames.contains('settings')) {
    database.createObjectStore('settings', { keyPath: 'key' })
  }
}

export function getFlowForgeDb(): Promise<IDBDatabase> {
  if (databasePromise) {
    return databasePromise
  }

  try {
    const factory = assertIndexedDb()
    databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(FLOWFORGE_DB_NAME, FLOWFORGE_DB_VERSION)

      request.onupgradeneeded = () => {
        createStores(request.result)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(asPersistenceError(request.error))
      request.onblocked = () => reject(new PersistenceError('STORAGE_UNAVAILABLE', '请关闭其他打开的数据窗口后重试。'))
    }).catch((error) => {
      databasePromise = null
      throw asPersistenceError(error)
    })
  } catch (error) {
    databasePromise = null
    return Promise.reject(asPersistenceError(error))
  }

  return databasePromise
}

export async function withTransaction<T>(
  storeNames: readonly FlowForgeStoreName[],
  mode: IDBTransactionMode,
  operation: (stores: Required<StoreMap>) => Promise<T>,
): Promise<T> {
  try {
    const database = await getFlowForgeDb()
    const transaction = database.transaction([...storeNames], mode)
    const stores = Object.fromEntries(
      storeNames.map((storeName) => [storeName, transaction.objectStore(storeName)]),
    ) as Required<StoreMap>

    const result = await operation(stores)
    await transactionDone(transaction)
    return result
  } catch (error) {
    throw asPersistenceError(error)
  }
}

export async function getValue<T>(store: IDBObjectStore, key: IDBValidKey): Promise<T | undefined> {
  const result = await requestToPromise(store.get(key) as IDBRequest<T | undefined>)
  return result ?? undefined
}

export async function getAllValues<T>(store: IDBObjectStore): Promise<T[]> {
  return requestToPromise(store.getAll() as IDBRequest<T[]>)
}

export async function getAllByIndex<T>(
  store: IDBObjectStore,
  indexName: string,
  key: IDBValidKey,
): Promise<T[]> {
  return requestToPromise(store.index(indexName).getAll(key) as IDBRequest<T[]>)
}

export async function putValue<T>(store: IDBObjectStore, value: T): Promise<IDBValidKey> {
  return requestToPromise(store.put(value))
}

export async function deleteValue(store: IDBObjectStore, key: IDBValidKey): Promise<void> {
  await requestToPromise(store.delete(key))
}

export function resetDatabaseHandleForTests(): void {
  databasePromise = null
}
