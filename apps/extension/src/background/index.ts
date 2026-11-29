import { Api, ApiError } from '../../../../packages/api-client/src/index'
import { opaqueId, safeName } from '../../../../packages/shared/src/index'
import type { Transfer } from '../../../../packages/shared/src/index'
import type { DownloadState } from '../../../web/src/lib/platform'
import { origin } from '../lib/config'
import { getPreferences, getSession, load } from '../lib/storage'

type RecordState = { deviceId: string; id: string; url?: string; chromeId?: number; state: DownloadState; started: number }
const alarm = 'nexdrop-inbox'
const key = (deviceId: string, id: string) => 'download:' + deviceId + ':' + id
const save = (record: RecordState) => chrome.storage.local.set({ [key(record.deviceId, record.id)]: record })
const automatic = /\.(?:jpe?g|png|gif|webp|heic|heif|avif|mp4|mov|mp3|m4a|wav|flac|txt|pdf)$/i
let queue = Promise.resolve()

function enqueue<T>(task: () => Promise<T>) {
  const next = queue.then(task)
  queue = next.then(() => undefined, () => undefined)
  return next
}

async function restoreAlarm() {
  if (!await chrome.alarms.get(alarm)) await chrome.alarms.create(alarm, { periodInMinutes: 1 })
}

async function reconcile(api: Api, record: RecordState) {
  if (record.state === 'interrupted') return record.state
  const [item] = record.chromeId === undefined
    ? record.url ? await chrome.downloads.search({ url: record.url }) : []
    : await chrome.downloads.search({ id: record.chromeId })
  if (record.state === 'complete' || item?.state === 'complete') {
    record.state = 'complete'
    delete record.url
    await save(record)
    try { await api.receipt(record.id) }
    catch (error) {
      // Expiry, cancellation or revocation can invalidate a receipt after Chrome already saved.
      if (!(error instanceof ApiError) || ![401,404,410].includes(error.status)) throw error
    }
    return record.state
  }
  if (item) {
    record.chromeId = item.id
    record.state = item.state === 'interrupted' ? 'interrupted' : 'downloading'
    delete record.url
    await save(record)
  } else if (Date.now() - record.started > 180000) {
    record.state = 'interrupted'
    delete record.url
    await save(record)
  }
  return record.state
}

async function start(api: Api, deviceId: string, transfer: Transfer, auto: boolean): Promise<DownloadState> {
  const existing = await load<RecordState>(key(deviceId, transfer.id))
  if (existing) {
    const state = await reconcile(api, existing)
    if (state !== 'interrupted' || auto) return state
  }
  if (transfer.kind !== 'file' || (auto && !automatic.test(transfer.name))) return 'interrupted'
  const ticket = await api.ticket(transfer.id)
  const url = origin + ticket.path
  const record: RecordState = { deviceId, id: transfer.id, url, state: 'downloading', started: Date.now() }
  await save(record)
  try {
    record.chromeId = await chrome.downloads.download({
      url, filename: 'NexDrop/' + safeName(transfer.name), conflictAction: 'uniquify', saveAs: false,
    })
  } catch {
    record.state = 'interrupted'
  }
  delete record.url
  await save(record)
  return reconcile(api, record)
}

async function sync() {
  await restoreAlarm()
  const session = await getSession()
  if (!session) {
    await chrome.action.setBadgeText({ text: '' })
    return
  }
  const api = new Api(origin, session.token)
  const ready: Transfer[] = []
  let cursor: string | undefined
  try {
    do {
      const page = await api.list('inbox', cursor, true)
      ready.push(...page.items.filter(item => item.status === 'ready'))
      cursor = page.cursor ?? undefined
    } while (cursor)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) await chrome.action.setBadgeText({ text: '' })
    throw error
  }
  const rows = await chrome.storage.local.get(null)
  const readyIds = new Set(ready.map(item => item.id))
  for (const [name, value] of Object.entries(rows)) {
    if (!name.startsWith('download:')) continue
    const record = value as RecordState
    if (record.deviceId !== session.deviceId || (!readyIds.has(record.id) && Date.now() - record.started > 7 * 86400000)) {
      await chrome.storage.local.remove(name)
    } else if (readyIds.has(record.id)) {
      await reconcile(api, record).catch(() => undefined)
    }
  }
  const prefs = await getPreferences()
  const known = await load<string[]>('seen:' + session.deviceId) ?? []
  const knownIds = new Set(known)
  const unseen = ready.filter(item => !knownIds.has(item.id))
  await chrome.action.setBadgeText({ text: ready.length > 99 ? '99+' : ready.length ? String(ready.length) : '' })
  if (prefs.notifications && unseen.length) {
    await chrome.notifications.create({
      type: 'basic', iconUrl: 'icon-192.png', title: 'NexDrop',
      message: (await load<string>('locale')) === 'ar' ? 'ملفات أو نصوص جديدة في الوارد' : 'New items in your inbox',
    }).catch(() => undefined)
  }
  await chrome.storage.local.set({ ['seen:' + session.deviceId]: [...readyIds], ['sync:' + session.deviceId]: new Date().toISOString() })
  if (prefs.autoDownload) {
    for (const item of ready.filter(item => item.kind === 'file' && automatic.test(item.name) && !rows[key(session.deviceId, item.id)]).slice(0, 10)) {
      await start(api, session.deviceId, item, true).catch(() => undefined)
    }
  }
}

let syncQueued = false
function runSync() {
  if (syncQueued) return
  syncQueued = true
  void enqueue(async () => {
    syncQueued = false
    await sync()
  }).catch(() => undefined)
}
chrome.runtime.onInstalled.addListener(runSync)
chrome.runtime.onStartup.addListener(runSync)
chrome.alarms.onAlarm.addListener(event => { if (event.name === alarm) runSync() })
chrome.downloads.onChanged.addListener(change => { if (change.state) runSync() })
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.session || changes.prefs)) runSync()
})
chrome.runtime.onMessage.addListener((message: { type?: string; id?: string }, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return
  if (message.type === 'sync') { runSync(); return }
  if (message.type !== 'download' || !opaqueId.safeParse(message.id).success) return
  void enqueue(async () => {
    const session = await getSession()
    if (!session) throw new Error('Unauthorized')
    const api = new Api(origin, session.token)
    let cursor: string | undefined
    do {
      const page = await api.list('inbox', cursor)
      const item = page.items.find(item => item.id === message.id && ['ready','acknowledged'].includes(item.status))
      if (item) return start(api, session.deviceId, item, false)
      cursor = page.cursor ?? undefined
    } while (cursor)
    throw new Error('Unavailable')
  }).then(state => respond({ state }), () => respond({ error: true }))
  return true
})
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
void restoreAlarm().catch(() => undefined)
