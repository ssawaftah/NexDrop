import type { z } from 'zod'
import { credential, defaults } from '../../../packages/shared/src/index'

export interface Env {
  DB: D1Database
  FILES: R2Bucket
  ASSETS?: Fetcher
  APP_ORIGIN: string
  EXTENSION_ORIGINS?: string
  APP_ENV?: string
  BOOTSTRAP_SECRET?: string
  BOOTSTRAP_SECRET_HASH?: string
  API_GATE?: RateLimit
  MAX_FILE_BYTES?: string
  MAX_OWNER_BYTES?: string
  RETENTION_HOURS?: string
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}

export function fail(status: number, code: string, message: string): never {
  throw new HttpError(status, code, message)
}

export const json = (body: unknown, status = 200) => Response.json(body, { status })
export const iso = (time: number) => new Date(time).toISOString()
export const now = () => Date.now()
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
export const secret = () => hex(crypto.getRandomValues(new Uint8Array(32)))
export const sha = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
export const sessionExpiry = () => now() + 90 * 86400000

function configured(value: string | undefined, fallback: number, max = fallback) {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback
}

export const limits = (env: Env) => ({
  maxFileBytes: configured(env.MAX_FILE_BYTES, defaults.file),
  quotaBytes: configured(env.MAX_OWNER_BYTES, defaults.quota),
  retentionHours: configured(env.RETENTION_HOURS, defaults.retentionHours, 168),
})

export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    fail(415, 'UNSUPPORTED_TYPE', 'Use application/json')
  }
  const reader = request.body?.getReader()
  if (!reader) fail(400, 'BAD_INPUT', 'Missing body')
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false })
  let size = 0
  let body = ''
  let value: unknown
  try {
    for (;;) {
      const { done, value: chunk } = await reader.read()
      if (done) break
      size += chunk.byteLength
      if (size > 8192) fail(413, 'TOO_LARGE', 'JSON exceeds the size limit')
      body += decoder.decode(chunk, { stream: true })
    }
    value = JSON.parse(body + decoder.decode())
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    if (error instanceof HttpError) throw error
    fail(400, 'BAD_INPUT', 'Malformed JSON')
  } finally {
    reader.releaseLock()
  }
  const result = schema.safeParse(value)
  if (!result.success) fail(400, 'BAD_INPUT', 'Invalid fields')
  return result.data
}

export function bearer(request: Request) {
  const result = credential.safeParse(request.headers.get('Authorization')?.replace(/^Bearer /, ''))
  if (!result.success || !request.headers.get('Authorization')?.startsWith('Bearer ')) fail(401, 'UNAUTHORIZED', 'Pair this device first')
  return result.data
}

export async function edgeRate(env: Env, key: string) {
  if (!env.API_GATE) return
  const { success } = await env.API_GATE.limit({ key })
  if (!success) fail(429, 'RATE_LIMIT', 'Too many requests')
}

export async function rate(env: Env, bucket: string, max: number) {
  const row = await env.DB.prepare(`INSERT INTO rate(bucket,window,hits) VALUES (?, ?, 1)
    ON CONFLICT(bucket,window) DO UPDATE SET hits = hits + 1
    RETURNING hits`).bind(bucket, Math.floor(now() / 60000)).first<number>('hits')
  if (!row || row > max) fail(429, 'RATE_LIMIT', 'Too many requests')
}
