import { opaqueId } from '../../../packages/shared/src/index'
import { authenticate, bootstrap, claim, devices, exchange, pairings } from './auth/devices'
import { createChromePairing, scanChromePairing } from './auth/chrome-pairing'
import { cleanup } from './jobs/cleanup'
import { edgeRate, fail, HttpError, json, rate } from './http'
import type { Env } from './http'
import { policy, redeem, transfers } from './routes/transfers'

const prefix = '/api/v1/'
const methods = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']
const allowedHeaders = ['authorization', 'content-type', 'idempotency-key']
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
}

function secure(response: Response, cors: string | null, api: boolean) {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value)
  if (api) {
    headers.set('Cache-Control', 'no-store')
    headers.append('Vary', 'Origin')
  }
  if (cors) headers.set('Access-Control-Allow-Origin', cors)
  return new Response(response.body, { status: response.status, headers })
}

async function route(request: Request, env: Env, url: URL) {
  const path = url.pathname.slice(prefix.length)
  const [resource, id, action, ...rest] = path.split('/')
  const method = request.method
  if (rest.length || !methods.includes(method)) fail(404, 'NOT_FOUND', 'Route not found')
  if (path === 'health' && method === 'GET') return json({ ok: true })
  if (resource === 'download' && id && !action && method === 'GET') return redeem(env, id)
  if (path === 'chrome-pairings' && method === 'POST') return createChromePairing(env, request)
  if (path === 'chrome-pairings/scan' && method === 'POST') return scanChromePairing(env, request, await authenticate(env, request))
  if (id && id !== 'claim' && !opaqueId.safeParse(id).success) fail(404, 'NOT_FOUND', 'Route not found')
  if (method === 'POST' && (path === 'bootstrap' || path === 'pairings/claim' || (resource === 'pairings' && id && action === 'exchange'))) {
    const ip = request.headers.get('CF-Connecting-IP') ?? 'local'
    await rate(env, 'enrollment:' + ip, 30)
    if (path === 'bootstrap') return bootstrap(env, request)
    if (path === 'pairings/claim') return claim(env, request)
    if (id) return exchange(env, request, id)
  }
  const device = await authenticate(env, request)
  if (resource === 'devices' && !action) return devices(env, request, device, id)
  if (resource === 'pairings') return pairings(env, request, device, id, action)
  if (resource === 'transfers') return transfers(env, request, device, url, id, action)
  if (path === 'policy' && method === 'GET') return policy(env)
  fail(404, 'NOT_FOUND', 'Route not found')
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    const api = url.pathname.startsWith('/api/')
    const origin = request.headers.get('Origin')
    const trusted = new Set([env.APP_ORIGIN, ...env.EXTENSION_ORIGINS?.split(',').map(item => item.trim()).filter(item => /^chrome-extension:\/\/[a-p]{32}$/.test(item)) ?? []])
    const cors = api && origin && trusted.has(origin) ? origin : null
    try {
      const development = env.APP_ENV === 'development' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      if (url.protocol !== 'https:' && !development) fail(403, 'HTTPS_REQUIRED', 'Use HTTPS')
      if (env.APP_ENV === 'production' && url.origin !== env.APP_ORIGIN) fail(404, 'NOT_FOUND', 'Route not found')
      if (api && origin && !cors) fail(403, 'ORIGIN_DENIED', 'Origin is not allowed')
      if (api && request.method === 'OPTIONS') {
        const method = request.headers.get('Access-Control-Request-Method') ?? ''
        const headers = (request.headers.get('Access-Control-Request-Headers') ?? '').toLowerCase().split(',').map(h => h.trim()).filter(Boolean)
        if (!cors || !methods.includes(method) || headers.some(h => !allowedHeaders.includes(h))) fail(403, 'ORIGIN_DENIED', 'Preflight denied')
        return secure(new Response(null, { status: 204, headers: {
          'Access-Control-Allow-Methods': methods.join(', '),
          'Access-Control-Allow-Headers': allowedHeaders.join(', '),
          'Access-Control-Max-Age': '300',
        } }), cors, true)
      }
      if (url.pathname.startsWith(prefix)) {
        if (url.pathname !== prefix + 'health') await edgeRate(env, 'ip:' + (request.headers.get('CF-Connecting-IP') ?? 'unknown'))
        return secure(await route(request, env, url), cors, true)
      }
      if (api || !env.ASSETS) fail(404, 'NOT_FOUND', 'Route not found')
      return secure(await env.ASSETS.fetch(request), null, false)
    } catch (error) {
      const failure = error instanceof HttpError ? error : new HttpError(503, 'UNAVAILABLE', 'Service temporarily unavailable')
      const response = json({ error: { code: failure.code, message: failure.message, requestId: crypto.randomUUID() } }, failure.status)
      if (failure.status === 429) response.headers.set('Retry-After', '60')
      return secure(response, cors, true)
    }
  },
  async scheduled(_event: ScheduledController, env: Env) {
    await cleanup(env)
  },
} satisfies ExportedHandler<Env>
