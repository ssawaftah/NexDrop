import type { Session } from '../../../../packages/shared/src/index'
import type { Platform } from './platform'

const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('nexdrop', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('device')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

async function operation<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('device', mode)
    const request = run(transaction.objectStore('device'))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error)
  })
}

export const web: Platform = {
  kind: 'web',
  origin: location.origin,
  async session() { return (await operation<Session>('readonly', store => store.get('session'))) ?? null },
  async saveSession(session) {
    if (session) await operation('readwrite', store => store.put(session, 'session'))
    else await operation('readwrite', store => store.clear())
  },
  async loadSaves() {
    return (await operation<IDBValidKey[]>('readonly', store => store.getAllKeys()))
      .filter((key): key is string => typeof key === 'string' && key.startsWith('save:')).map(key => key.slice(5))
  },
  async recordSave(id, retry = false) {
    try {
      await operation('readwrite', store => retry ? store.put(true, 'save:' + id) : store.add(true, 'save:' + id))
      return true
    } catch (error) {
      if (error instanceof DOMException && error.name === 'ConstraintError') return false
      throw error
    }
  },
  async clearSave(id) { await operation('readwrite', store => store.delete('save:' + id)) },
}
