const cacheName = 'nexdrop-shell-v1'
const shell = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']
const isAsset = path => /^\/assets\/[\w.-]+\.(?:js|css)$/.test(path)

async function updateShell(response) {
  if (!response.ok || !response.headers.get('Content-Type')?.includes('text/html')) return
  const cache = await caches.open(cacheName)
  const html = await response.clone().text()
  const assets = [...new Set(Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g), match => match[1]).filter(isAsset))]
  await cache.addAll(assets)
  await cache.put('/', response)
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname
    if (isAsset(path) && !assets.includes(path)) await cache.delete(request)
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll(shell.slice(1))
    await updateShell(await fetch('/', { cache: 'reload', credentials: 'omit' }))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('nexdrop-shell-') && name !== cacheName) await caches.delete(name)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search || url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request)
        await updateShell(response.clone()).catch(() => undefined)
        return response
      } catch {
        return (await caches.match('/')) ?? Response.error()
      }
    })())
  } else if (isAsset(url.pathname) || shell.includes(url.pathname)) {
    event.respondWith((async () => (await caches.match(url.pathname)) ?? fetch(request))())
  }
})
