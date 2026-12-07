import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Api } from '../../../../packages/api-client/src/index'
import type { Pairing, Session } from '../../../../packages/shared/src/index'
import type { Copy } from '../i18n/copy'
import { dateTime, errorText } from '../lib/format'
import { ChromePairing } from './ChromePairing'
import type { Platform } from '../lib/platform'

function fragment() {
  const value = new URLSearchParams(location.hash.slice(1)).get('invite') ?? ''
  if (value) window.history.replaceState(null, '', location.pathname + location.search)
  return value
}

export function Enrollment({ api, platform, onSession, t }: { api: Api; platform: Platform; onSession: (session: Session) => Promise<void>; t: Copy }) {
  const [setup, setSetup] = useState(false)
  const [label, setLabel] = useState('')
  const [code, setCode] = useState(fragment)
  const [claim, setClaim] = useState<Pairing & { claimToken: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (claim) {
        await onSession(await api.exchange(claim.id, claim.claimToken))
      } else if (setup) {
        await onSession(await api.bootstrap(label, platform.kind, code.trim()))
      } else {
        let invite = code.trim()
        try { invite = new URLSearchParams(new URL(invite).hash.slice(1)).get('invite') ?? '' } catch { /* Accept a pasted invite code. */ }
        if (!/^[a-f0-9]{64}$/.test(invite)) { setError(t.invalid); return }
        setClaim(await api.claim(label, platform.kind, invite))
        setCode('')
      }
    } catch (failure) { setError(errorText(failure, t)) }
    finally { setBusy(false) }
  }

  return <section className="panel">
    <h2>{setup ? t.setup : t.pair}</h2>
    {!setup && !claim && platform.qrPairing && <ChromePairing api={api} storage={platform.qrPairing} label={label} onSession={onSession} t={t} />}
    <form onSubmit={submit}>
      {claim ? <>
        <label>{t.compare}<output className="pair-code" dir="ltr">{claim.code}</output></label>
        <p>{t.expires} <time dateTime={claim.expiresAt}>{dateTime(claim.expiresAt)}</time></p>
      </> : <>
        <label>{t.label}<input value={label} onChange={e => setLabel(e.target.value)} required maxLength={60} autoComplete="off" /></label>
        <label>{setup ? t.secret : t.invite}<input dir="ltr" type={setup ? 'password' : 'text'} value={code} onChange={e => setCode(e.target.value)} required autoComplete="off" spellCheck={false} /></label>
      </>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{claim ? t.exchange : setup ? t.setup : t.pair}</button>
      <button type="button" disabled={busy} onClick={() => { setError(''); setCode(''); if (claim) setClaim(undefined); else setSetup(!setup) }}>
        {claim ? t.cancel : setup ? t.pair : t.setup}
      </button>
    </form>
  </section>
}
