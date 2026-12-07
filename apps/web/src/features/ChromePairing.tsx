import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Api, ApiError } from '../../../../packages/api-client/src/index'
import type { Session } from '../../../../packages/shared/src/index'
import type { Copy } from '../i18n/copy'
import { errorText } from '../lib/format'
import type { PendingChromePairing, Platform } from '../lib/platform'

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

export function ChromePairing({ api, storage, label, onSession, t }: {
  api: Api
  storage: NonNullable<Platform['qrPairing']>
  label: string
  onSession: (session: Session) => Promise<void>
  t: Copy
}) {
  const [pending, setPending] = useState<PendingChromePairing | null>()
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void storage.load().then(value => { if (active) setPending(value) })
      .catch(() => { if (active) { setError(t.unavailable); setPending(null) } })
    return () => { active = false }
  }, [storage, t.unavailable])

  useEffect(() => {
    if (!pending) return
    const authorization = new Api(api.base, pending.token)
    let stopped = false
    let timeout: number | undefined
    const lifetime = new AbortController()

    async function poll(pairing: PendingChromePairing) {
      try {
        const devices = await authorization.devices(AbortSignal.any([lifetime.signal, AbortSignal.timeout(10000)]))
        if (stopped) return
        if (devices.some(device => device.id === pairing.deviceId)) {
          await onSession({ token: pairing.token, deviceId: pairing.deviceId })
          return
        }
        setError(t.unavailable)
      } catch (failure) {
        if (stopped) return
        if (!(failure instanceof ApiError && failure.status === 401)) setError(errorText(failure, t))
        else setError('')
      }
      if (stopped) return
      if (Date.parse(pairing.expiresAt) <= Date.now()) setExpired(true)
      else timeout = window.setTimeout(() => void poll(pairing), 2500)
    }

    void poll(pending)
    return () => {
      stopped = true
      lifetime.abort()
      window.clearTimeout(timeout)
    }
  }, [api.base, pending, onSession, t])

  async function create() {
    setBusy(true)
    setError('')
    try {
      const token = hex(crypto.getRandomValues(new Uint8Array(32)))
      const tokenHash = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))))
      const { scanToken, deviceId, expiresAt } = await api.createChromePairing(label.trim() || 'Chrome', tokenHash)
      const url = new URL(api.base)
      url.hash = new URLSearchParams({ chromePairing: scanToken }).toString()
      const qr = await QRCode.toDataURL(url.href, { width: 224, margin: 4, errorCorrectionLevel: 'M' })
      const next = { token, deviceId, expiresAt, qr }
      await storage.save(next)
      setExpired(false)
      setPending(next)
    } catch (failure) {
      setError(errorText(failure, t))
    } finally {
      setBusy(false)
    }
  }

  return <div className="invite">
    {pending && !expired && Date.parse(pending.expiresAt) > Date.now() ? <>
      <img src={pending.qr} alt={t.chromeQr} width={224} height={224} />
      <p role="status">{t.scanFromPhone}</p>
    </> : <>
      {expired && <p role="status">{t.qrExpired}</p>}
      <button type="button" className="primary" disabled={busy || pending === undefined || Boolean(pending && !expired)} onClick={() => void create()}>
        {expired ? t.newChromeQr : t.showChromeQr}
      </button>
    </>}
    {error && <p role="alert">{error}</p>}
  </div>
}
