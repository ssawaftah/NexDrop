import type { DownloadState, PendingChromePairing, Platform } from '../../../web/src/lib/platform'
import { origin } from './config'
import { getPreferences, getSession, load } from './storage'

export const extension: Platform = {
  kind: 'chrome',
  origin,
  session: getSession,
  qrPairing: {
    async load() { return (await load<PendingChromePairing>('qrPairing')) ?? null },
    async save(qrPairing) { await chrome.storage.local.set({ qrPairing }) },
  },
  async saveSession(session) {
    if (session) await chrome.storage.local.set({ session })
    else await chrome.storage.local.remove('session')
    await chrome.storage.local.remove('qrPairing')
  },
  async loadSaves() { return [] },
  async recordSave() { return false },
  async clearSave() {},
  async download(item) {
    const response: { state?: DownloadState } | undefined = await chrome.runtime.sendMessage({ type: 'download', id: item.id })
    if (!response?.state) throw new Error('Download unavailable')
    return response.state
  },
  async downloadStates() {
    const session = await getSession()
    if (!session) return {}
    const rows = await chrome.storage.local.get(null)
    const prefix = 'download:' + session.deviceId + ':'
    return Object.fromEntries(Object.entries(rows).filter(([key]) => key.startsWith(prefix))
      .map(([key, record]) => [key.slice(prefix.length), (record as { state: DownloadState }).state]))
  },
  async setLocale(locale) { await chrome.storage.local.set({ locale }) },
  preferences: getPreferences,
  async setPreferences(prefs) { await chrome.storage.local.set({ prefs }) },
}
