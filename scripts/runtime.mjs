import { createHash, randomBytes } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { build } from 'esbuild'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'

export const root = new URL('../', import.meta.url)
const web = new URL('apps/web/dist/', root)
const contentTypes = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' }

async function assets(request) {
  const path = new URL(request.url).pathname
  const filename = path === '/' ? 'index.html' : path.slice(1)
  if (!/^(?:assets\/)?[\w.-]+$/.test(filename) || !['GET','HEAD'].includes(request.method)) return new Response(null, { status: 404 })
  try {
    const data = await readFile(new URL(filename, web))
    return new Response(request.method === 'HEAD' ? null : data, { headers: { 'Content-Type': contentTypes[filename.split('.').at(-1)] ?? 'application/octet-stream' } })
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return new Response(null, { status: 404 })
  }
}

export async function startRuntime({ port = 0, persist = false, origin, secret = randomBytes(32).toString('hex'), extensions = '', quota, hashedBootstrap = false, edgeLimit } = {}) {
  const bundled = await build({ entryPoints: ['apps/api/src/index.ts'], absWorkingDir: root.pathname, bundle: true, format: 'esm', platform: 'neutral', mainFields: ['module','main'], write: false, target: 'es2024' })
  const worker = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', name: 'nexdrop-local',
    port,
    compatibilityDate: '2026-11-29',
    modules: true,
    script: bundled.outputFiles[0].text,
    scriptPath: root.pathname + 'apps/api/src/index.js',
    d1Databases: { DB: 'nexdrop-local' },
    r2Buckets: { FILES: 'nexdrop-local' },
    d1Persist: persist ? './.local/d1' : false,
    r2Persist: persist ? './.local/r2' : false,
    bindings: {
      APP_ENV: 'development', APP_ORIGIN: origin ?? 'http://localhost:' + port,
      ...(hashedBootstrap ? { BOOTSTRAP_SECRET_HASH: createHash('sha256').update(secret).digest('hex') } : { BOOTSTRAP_SECRET: secret }),
      EXTENSION_ORIGINS: extensions,
      ...(quota ? { MAX_OWNER_BYTES: String(quota) } : {}),
    },
    ratelimits: edgeLimit ? { API_GATE: { namespace_id: '530941029', simple: { limit: edgeLimit, period: 60 } } } : undefined,
    serviceBindings: { ASSETS: assets },
    unsafeTriggerHandlers: true,
  }))
  try {
    const address = await worker.ready
    const db = await worker.getD1Database('DB')
    await db.prepare('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)').run()
    const migrations = new URL('apps/api/migrations/', root)
    for (const name of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
      if (await db.prepare('SELECT name FROM migrations WHERE name=?').bind(name).first()) continue
      const sql = await readFile(new URL(name, migrations), 'utf8')
      const statements = sql.split(';').map(value => value.trim()).filter(Boolean)
      await db.batch([...statements.map(value => db.prepare(value)), db.prepare('INSERT INTO migrations(name) VALUES (?)').bind(name)])
    }
    return { worker, address, db, secret }
  } catch (error) {
    await worker.dispose()
    throw error
  }
}
