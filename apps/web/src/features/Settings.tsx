import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { ChromeScanner } from './ChromeScanner'
import type { Api } from '../../../../packages/api-client/src/index'
import type { Device, Pairing, Policy } from '../../../../packages/shared/src/index'
import type { Copy } from '../i18n/copy'
import { dateTime, errorText, filesize } from '../lib/format'
import type { Platform, Preferences } from '../lib/platform'

export function Settings({ api, platform, devices, own, pending, policy, t, refresh, disconnect }: {
  api: Api; platform: Platform; devices: Device[]; own?: Device; pending: Pairing[]; policy?: Policy
  t: Copy; refresh: () => void; disconnect: () => Promise<void>
}) {
  const [invite, setInvite] = useState<{ link: string; invite: string; qr: string; expiresAt: string }>()
  const [prefs, setPrefs] = useState<Preferences>()
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!platform.preferences) return
    void platform.preferences().then(setPrefs).catch(() => setError(t.unavailable))
  }, [platform, t])

  async function action(run: () => Promise<unknown>) {
    setError(''); setStatus(''); setBusy(true)
    try { await run(); refresh() }
    catch (failure) { setError(errorText(failure, t)) }
    finally { setBusy(false) }
  }

  return <section className="panel settings">
    <h2>{t.settings}</h2>
    {error && <p role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
    {policy && <div>
      <h3>{t.quota}</h3>
      <meter min={0} max={policy.quotaBytes} value={policy.usedBytes} aria-label={t.quota} />
      <p>{filesize(policy.usedBytes)} / {filesize(policy.quotaBytes)} · {t.expires} {policy.retentionHours} h</p>
    </div>}
    <div>
      <h3>{t.devices}</h3>
      {platform.kind === 'web' && own?.role === 'owner' && <ChromeScanner api={api} t={t} changed={refresh} />}
      <button className="primary" disabled={busy} onClick={() => void action(async () => {
        const next = await api.invite()
        const link = platform.origin + '/#invite=' + next.invite
        setInvite({ ...next, link, qr: await QRCode.toDataURL(link, { width: 184, margin: 2 }) })
      })}>{t.inviteNew}</button>
      {invite && <div className="invite">
        <p>{t.inviteHelp}</p>
        <img src={invite.qr} alt={t.photo} width={184} height={184} />
        <time dateTime={invite.expiresAt}>{dateTime(invite.expiresAt)}</time>
        <div className="actions">
          <button onClick={() => void action(async () => { await navigator.clipboard.writeText(invite.link); setStatus(t.copied) })}>{t.copyLink}</button>
          <button onClick={() => void action(async () => { await navigator.clipboard.writeText(invite.invite); setStatus(t.copied) })}>{t.copyCode}</button>
        </div>
      </div>}
      {pending.filter(pair => pair.state === 'claimed').map(pair => <form key={pair.id} onSubmit={event => {
        event.preventDefault()
        const code = String(new FormData(event.currentTarget).get('code'))
        void action(() => api.approve(pair.id, code))
      }}>
        <strong><bdi>{pair.label}</bdi></strong>
        <p>{t.compare} <bdi className="pair-code">{pair.code}</bdi></p>
        <label>{t.confirmCode}<input name="code" inputMode="numeric" dir="ltr" pattern="[0-9]{6}" maxLength={6} required autoComplete="off" /></label>
        <button disabled={busy}>{t.approve}</button>
      </form>)}
      <ul className="items">{devices.map(device => <li key={device.id}>
        <div className="item-heading"><strong><bdi>{device.label}</bdi></strong><small>{device.id === own?.id ? t.current : device.platform === 'chrome' ? 'Chrome' : 'PWA'}</small></div>
        {(own?.role === 'owner' || own?.id === device.id) && <form onSubmit={event => {
          event.preventDefault()
          const label = String(new FormData(event.currentTarget).get('label'))
          void action(() => api.rename(device.id, label))
        }}>
          <label>{t.label}<input name="label" defaultValue={device.label} required maxLength={60} /></label>
          <div className="actions"><button disabled={busy}>{t.rename}</button>
            {own?.role === 'owner' && device.id !== own.id && <button disabled={busy} type="button" onClick={() => {
              if (window.confirm(t.confirmRevoke)) void action(() => api.revoke(device.id))
            }}>{t.revoke}</button>}
          </div>
        </form>}
      </li>)}</ul>
    </div>
    {prefs && <div>
      <h3>{t.downloads}</h3>
      <p>{t.chromeNotice}</p>
      {(['notifications', 'autoDownload'] as const).map(key => <label className="check" key={key}>
        <input type="checkbox" disabled={busy} checked={prefs[key]} onChange={event => {
          const next = { ...prefs, [key]: event.target.checked }
          setPrefs(next)
          void action(async () => {
            try { await platform.setPreferences?.(next) }
            catch (failure) { setPrefs(prefs); throw failure }
          })
        }} />{t[key]}
      </label>)}
    </div>}
    {platform.kind === 'web' && <div><h3>{t.install}</h3><p>{t.installHelp}</p></div>}
    {own?.role === 'member' && <button disabled={busy} onClick={() => {
      if (window.confirm(t.confirmDisconnect)) void action(disconnect)
    }}>{t.disconnect}</button>}
  </section>
}
