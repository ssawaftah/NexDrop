import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Api, ApiError } from '../../../../packages/api-client/src/index'
import type { Device, Pairing, Policy, Session, TransferPage } from '../../../../packages/shared/src/index'
import { Enrollment } from '../features/Enrollment'
import { Send } from '../features/Send'
import { Settings } from '../features/Settings'
import { TransferList } from '../features/TransferList'
import { copy } from '../i18n/copy'
import { dateTime, errorText } from '../lib/format'
import type { DownloadState, Platform } from '../lib/platform'

type Tab = 'send' | 'inbox' | 'history' | 'settings'
const tabs: Tab[] = ['send', 'inbox', 'history', 'settings']

export function App({ platform, initial }: { platform: Platform; initial: Tab }) {
  const [locale, setLocale] = useState<'en' | 'ar'>(() => localStorage.getItem('locale') === 'ar' ? 'ar' : 'en')
  const [tab, setTab] = useState<Tab>(initial)
  const [session, setSession] = useState<Session | null | undefined>()
  const [snapshot, setSnapshot] = useState<{ devices: Device[]; policy?: Policy; pending: Pairing[]; inbox?: TransferPage; outbox?: TransferPage; owner?: TransferPage }>({ devices: [], pending: [] })
  const [saves, setSaves] = useState<string[]>([])
  const [states, setStates] = useState<Record<string, DownloadState>>({})
  const [last, setLast] = useState('')
  const [error, setError] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const syncInFlight = useRef<symbol | null>(null)
  const t = copy[locale]
  const api = useMemo(() => new Api(platform.origin, session?.token), [platform.origin, session])

  useEffect(() => {
    document.documentElement.lang = locale
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr'
    localStorage.setItem('locale', locale)
    void platform.setLocale?.(locale).catch(() => undefined)
  }, [locale, platform])
  useEffect(() => {
    void platform.session().then(setSession).catch(() => { setSession(null); setError(t.unavailable) })
  }, [platform, t.unavailable])

  const changeSession = useCallback(async (next: Session | null) => {
    await platform.saveSession(next)
    syncInFlight.current = null
    setSnapshot({ devices: [], pending: [] }); setSaves([]); setStates({}); setError(''); setLast('')
    setSession(next)
  }, [platform])

  const sync = useCallback(async () => {
    if (!session || !navigator.onLine || document.hidden || syncInFlight.current) return
    const ticket = Symbol()
    syncInFlight.current = ticket
    try {
      const devices = await api.devices()
      const own = devices.find(item => item.id === session.deviceId)
      const [inbox, outbox, policy, pending, owner, nextSaves, nextStates] = await Promise.all([
        api.list('inbox'), api.list('outbox'), api.policy(), tab === 'settings' ? api.pairings() : Promise.resolve([]),
        own?.role === 'owner' && tab === 'settings' ? api.list('owner') : Promise.resolve(undefined),
        platform.loadSaves(), platform.downloadStates?.() ?? Promise.resolve({}),
      ])
      if (syncInFlight.current !== ticket) return
      setSnapshot({ devices, policy, pending, inbox, outbox, owner })
      setSaves(nextSaves); setStates(nextStates); setLast(new Date().toISOString()); setError('')
    } catch (failure) {
      if (syncInFlight.current !== ticket) return
      if (failure instanceof ApiError && failure.status === 401) {
        await changeSession(null).catch(() => undefined)
      }
      setError(errorText(failure, t))
    } finally {
      if (syncInFlight.current === ticket) syncInFlight.current = null
    }
  }, [api, session, tab, platform, t, changeSession])

  useEffect(() => {
    const reconnect = () => { setOnline(navigator.onLine); void sync() }
    const timer = window.setInterval(sync, platform.kind === 'chrome' ? 5000 : 10000)
    window.addEventListener('online', reconnect)
    window.addEventListener('offline', reconnect)
    document.addEventListener('visibilitychange', reconnect)
    void sync()
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', reconnect)
      window.removeEventListener('offline', reconnect)
      document.removeEventListener('visibilitychange', reconnect)
    }
  }, [sync, platform.kind])

  const own = snapshot.devices.find(item => item.id === session?.deviceId)
  const changed = useCallback(() => void sync(), [sync])
  const listProps = { api, platform, saves, states, t, changed }

  return <main className={platform.kind === 'chrome' && initial === 'inbox' ? 'shell popup' : 'shell'}>
    <header className="top">
      <div className="brand"><span className="mark" aria-hidden="true">↕</span><div><h1>NexDrop</h1><p>{t.tagline}</p></div></div>
      <button className="locale" lang={locale === 'en' ? 'ar' : 'en'} onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
        {locale === 'en' ? 'العربية' : 'English'}
      </button>
    </header>
    {!online && <p className="notice" role="status">{t.offline}</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    {session === undefined && <p role="status">{t.syncing}</p>}
    {session === null && <Enrollment api={api} platform={platform} t={t} onSession={changeSession} />}
    {session && <>
      <nav aria-label={t.tagline}>{tabs.map(item => <button key={item} aria-current={tab === item ? 'page' : undefined} onClick={() => setTab(item)}>{t[item]}</button>)}</nav>
      <div className="sync"><span role="status">{t.last} {last ? dateTime(last) : t.never}</span><button onClick={changed} disabled={!online}>{t.refresh}</button></div>
      <div hidden={tab !== 'send'}><Send api={api} devices={snapshot.devices.filter(item => item.id !== session.deviceId)} policy={snapshot.policy} t={t} changed={changed} desktop={platform.kind === 'chrome'} /></div>
      {tab === 'inbox' && <TransferList {...listProps} title={t.inbox} direction="inbox" page={snapshot.inbox} />}
      {tab === 'history' && <TransferList {...listProps} title={t.history} direction="outbox" page={snapshot.outbox} />}
      {tab === 'settings' && <>
        <Settings api={api} platform={platform} devices={snapshot.devices} own={own} pending={snapshot.pending} policy={snapshot.policy} t={t} refresh={changed} disconnect={() => changeSession(null)} />
        {own?.role === 'owner' && <TransferList {...listProps} title={t.cleanup} direction="owner" page={snapshot.owner} />}
      </>}
    </>}
  </main>
}
