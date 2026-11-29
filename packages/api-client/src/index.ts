import type { ApiFailure, ChromePairing, CreateTransfer, Device, Pairing, Policy, Session, Transfer, TransferPage } from '../../shared/src/index'

export class ApiError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message) }
}

async function check(response: Response) {
  if (response.ok) return response
  const failure = await response.json().catch(() => null) as ApiFailure | null
  throw new ApiError(failure?.error.code ?? 'UNAVAILABLE', response.status, failure?.error.message ?? 'Request failed')
}

export class Api {
  constructor(readonly base: string, readonly token?: string) {}

  private headers(extra?: HeadersInit) {
    const headers = new Headers(extra)
    if (this.token) headers.set('Authorization', 'Bearer ' + this.token)
    return headers
  }

  private async send(path: string, method = 'GET', data?: unknown, extra?: HeadersInit, signal?: AbortSignal) {
    const headers = this.headers(extra)
    if (data !== undefined) headers.set('Content-Type', 'application/json')
    return check(await fetch(this.base + '/api/v1' + path, {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data),
      signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
    }))
  }

  private async json<T>(path: string, method?: string, data?: unknown, extra?: HeadersInit, signal?: AbortSignal): Promise<T> {
    return (await this.send(path, method, data, extra, signal)).json()
  }

  bootstrap(label: string, platform: Device['platform'], secret: string) {
    return this.json<Session>('/bootstrap', 'POST', { label, platform, secret })
  }
  claim(label: string, platform: Device['platform'], invite: string) {
    return this.json<Pairing & { claimToken: string }>('/pairings/claim', 'POST', { label, platform, invite })
  }
  exchange(id: string, claimToken: string) { return this.json<Session>('/pairings/' + id + '/exchange', 'POST', { claimToken }) }
  pairings() { return this.json<Pairing[]>('/pairings') }
  invite() { return this.json<{ id: string; invite: string; expiresAt: string }>('/pairings', 'POST', {}) }
  approve(id: string, code: string) { return this.json('/pairings/' + id + '/approve', 'POST', { code }) }
  createChromePairing(label: string, tokenHash: string) {
    return this.json<ChromePairing>('/chrome-pairings', 'POST', { label, tokenHash })
  }
  scanChromePairing(scanToken: string) {
    return this.json<Device>('/chrome-pairings/scan', 'POST', { scanToken })
  }
  devices(signal?: AbortSignal) { return this.json<Device[]>('/devices', undefined, undefined, undefined, signal) }
  policy() { return this.json<Policy>('/policy') }
  rename(id: string, label: string) { return this.json('/devices/' + id, 'PATCH', { label }) }
  revoke(id: string) { return this.json('/devices/' + id, 'DELETE') }
  list(direction: 'inbox' | 'outbox' | 'owner', cursor?: string, readyOnly = false) {
    const query = new URLSearchParams({ direction })
    if (cursor) query.set('cursor', cursor)
    if (readyOnly) { query.set('status', 'ready'); query.set('limit', '100') }
    return this.json<TransferPage>('/transfers?' + query)
  }
  reserve(item: CreateTransfer, key: string) {
    return this.json<Transfer>('/transfers', 'POST', item, { 'Idempotency-Key': key })
  }
  cancel(id: string) { return this.json('/transfers/' + id, 'DELETE') }
  content(id: string) { return this.send('/transfers/' + id + '/content') }
  receipt(id: string) { return this.json('/transfers/' + id + '/receipt', 'POST', {}) }
  ticket(id: string) { return this.json<{ path: string; expiresAt: string }>('/transfers/' + id + '/download-ticket', 'POST', {}) }

  upload(id: string, body: Blob, signal: AbortSignal, onProgress: (percentage: number) => void) {
    return new Promise<void>((resolve, reject) => {
      signal.throwIfAborted()
      const xhr = new XMLHttpRequest()
      const abort = () => xhr.abort()
      xhr.open('PUT', this.base + '/api/v1/transfers/' + id + '/content')
      xhr.timeout = 150000
      this.headers({ 'Content-Type': 'application/octet-stream' }).forEach((value, name) => xhr.setRequestHeader(name, value))
      xhr.upload.onprogress = event => {
        if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100))
      }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve()
        else {
          let failure: ApiFailure | undefined
          try { failure = JSON.parse(xhr.responseText) } catch { /* Use a generic error. */ }
          reject(new ApiError(failure?.error.code ?? 'UNAVAILABLE', xhr.status, failure?.error.message ?? 'Upload failed'))
        }
      }
      xhr.onerror = xhr.ontimeout = () => reject(new ApiError('UNAVAILABLE', 0, 'Upload interrupted'))
      xhr.onabort = () => reject(new DOMException('Upload canceled', 'AbortError'))
      xhr.onloadend = () => signal.removeEventListener('abort', abort)
      signal.addEventListener('abort', abort, { once: true })
      xhr.send(body)
    })
  }
}
