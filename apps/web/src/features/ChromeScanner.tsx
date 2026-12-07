import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api } from '../../../../packages/api-client/src/index'
import type { Copy } from '../i18n/copy'
import { errorText } from '../lib/format'

function verificationToken(value: string, origin: string) {
  try {
    const url = new URL(value)
    if (url.origin !== origin || url.pathname !== '/' || url.search || url.username || url.password) return
    return /^#chromePairing=([a-f0-9]{64})$/.exec(url.hash)?.[1]
  } catch {
    return
  }
}

function readFrame(source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement, decode: typeof import('jsqr').default) {
  if (!width || !height) return
  const scale = Math.min(1, 900 / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const frame = context.getImageData(0, 0, canvas.width, canvas.height)
  return decode(frame.data, frame.width, frame.height, { inversionAttempts: 'attemptBoth' })?.data
}

export function ChromeScanner({ api, t, changed }: { api: Api; t: Copy; changed: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const processing = useRef(false)
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const pair = useCallback(async (value: string) => {
    if (processing.current) return
    const token = verificationToken(value, api.base)
    if (!token) { setError(t.qrInvalid); return }
    processing.current = true
    setCamera(false)
    setBusy(true)
    setStatus('')
    setError('')
    try {
      const device = await api.scanChromePairing(token)
      setStatus(t.qrPaired.replace('{device}', () => device.label))
      changed()
    } catch (failure) {
      setError(errorText(failure, t))
    } finally {
      processing.current = false
      setBusy(false)
    }
  }, [api, changed, t])

  useEffect(() => {
    if (!camera) return
    const preview = video.current
    let active = true
    let stream: MediaStream | undefined
    let timer: number | undefined

    async function start() {
      try {
        const { default: decode } = await import('jsqr')
        if (!active || !preview) return
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: 'environment' } },
        })
        if (!active) {
          stream.getTracks().forEach(track => track.stop())
          return
        }
        preview.srcObject = stream
        await preview.play()
        if (!active) return
        const canvas = document.createElement('canvas')
        timer = window.setInterval(() => {
          if (preview.readyState < 2) return
          const value = readFrame(preview, preview.videoWidth, preview.videoHeight, canvas, decode)
          if (value) void pair(value)
        }, 180)
      } catch {
        if (active) { setError(t.cameraUnavailable); setCamera(false) }
      }
    }

    function closeWhenHidden() {
      if (document.hidden) setCamera(false)
    }

    document.addEventListener('visibilitychange', closeWhenHidden)
    void start()
    return () => {
      document.removeEventListener('visibilitychange', closeWhenHidden)
      active = false
      window.clearInterval(timer)
      stream?.getTracks().forEach(track => track.stop())
      if (preview) preview.srcObject = null
    }
  }, [camera, pair, t.cameraUnavailable])

  async function fromImage(file: File) {
    setCamera(false)
    setBusy(true)
    setError('')
    setStatus('')
    let url: string | undefined
    try {
      if (file.size > 10 * 1024 ** 2) throw Error()
      url = URL.createObjectURL(file)
      const { default: decode } = await import('jsqr')
      const image = new Image()
      image.src = url
      await image.decode()
      const value = readFrame(image, image.naturalWidth, image.naturalHeight, document.createElement('canvas'), decode)
      if (!value) throw Error()
      await pair(value)
    } catch {
      setError(t.qrInvalid)
    } finally {
      if (url) URL.revokeObjectURL(url)
      setBusy(false)
    }
  }

  return <div className="invite">
    <button type="button" className="primary" disabled={busy} onClick={() => {
      setError(''); setStatus(''); setCamera(!camera)
    }}>{camera ? t.stopCamera : t.scanChromeQr}</button>
    {camera && <video ref={video} className="qr-preview" aria-label={t.cameraPreview} autoPlay playsInline muted />}
    <label>{t.scanQrImage}<input type="file" accept="image/*" disabled={busy} onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file) void fromImage(file)
    }} /></label>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
  </div>
}
