import { fail, HttpError } from '../http'
import { safeName } from '../../../../packages/shared/src/index'

export interface StorageProvider {
  put(key: string, body: ReadableStream<Uint8Array>, bytes: number, text: boolean): Promise<void>
  get(key: string): Promise<ReadableStream | null>
  delete(key: string): Promise<void>
  list(cursor?: string): Promise<R2Objects>
}

export function r2(bucket: R2Bucket): StorageProvider {
  return {
    async put(key, body, bytes, text) {
      const target = new FixedLengthStream(bytes)
      const decoder = text ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }) : null
      let count = 0
      const checked = body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          count += chunk.byteLength
          if (count > bytes) fail(413, 'WRONG_LENGTH', 'Payload exceeds reserved length')
          try { decoder?.decode(chunk, { stream: true }) }
          catch { fail(400, 'INVALID_TEXT', 'Text must be valid UTF-8') }
          controller.enqueue(chunk)
        },
        flush() {
          if (count !== bytes) fail(400, 'WRONG_LENGTH', 'Payload underruns reserved length')
          try { decoder?.decode() }
          catch { fail(400, 'INVALID_TEXT', 'Text must be valid UTF-8') }
        },
      }))
      const [piped, stored] = await Promise.allSettled([checked.pipeTo(target.writable, { signal: AbortSignal.timeout(120000) }), bucket.put(key, target.readable)])
      if (piped.status === 'rejected' && piped.reason instanceof HttpError) throw piped.reason
      if (stored.status === 'rejected') throw stored.reason
      if (piped.status === 'rejected') throw piped.reason
      if (!stored.value) fail(503, 'STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable')
    },
    async get(key) { return (await bucket.get(key))?.body ?? null },
    async delete(key) { await bucket.delete(key) },
    list(cursor) { return bucket.list({ prefix: 'transfers/', limit: 12, cursor }) },
  }
}

export function attachment(name: string) {
  const safe = safeName(name)
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_')
  const unicode = encodeURIComponent(safe).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16))
  return `attachment; filename="${ascii}"; filename*=UTF-8''${unicode}`
}
