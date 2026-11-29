import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { startRuntime } from '../../scripts/runtime.mjs'

const hash = value => createHash('sha256').update(value).digest('hex')
const webOrigin = 'http://localhost:8787'
const extOrigin = 'chrome-extension://' + 'a'.repeat(32)
const base = 'http://127.0.0.1/api/v1'

async function scenario(t, options) {
  const runtime = await startRuntime({ origin: webOrigin, extensions: extOrigin, ...options })
  t.after(() => runtime.worker.dispose())

  async function request(path, { method = 'GET', token, body, origin = webOrigin, headers = {} } = {}) {
    let encoded
    if (body instanceof Uint8Array || body instanceof ReadableStream) {
      encoded = body
      headers = { 'Content-Type': 'application/octet-stream', ...headers }
    } else if (body !== undefined) {
      encoded = JSON.stringify(body)
      headers = { 'Content-Type': 'application/json', ...headers }
    }
    return runtime.worker.dispatchFetch(base + path, {
      method, body: encoded, duplex: 'half',
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(origin ? { Origin: origin } : {}), ...headers },
    })
  }

  async function expect(path, status, init) {
    const response = await request(path, init)
    assert.equal(response.status, status, path + ': ' + (response.status !== status ? await response.text() : ''))
    return response
  }

  const setup = { label: 'Phone', platform: 'web', secret: runtime.secret }
  const responses = await Promise.all([request('/bootstrap', { method: 'POST', body: setup }), request('/bootstrap', { method: 'POST', body: setup })])
  assert.deepEqual(responses.map(response => response.status).sort(), [201,409])
  const owner = await responses.find(response => response.status === 201).json()

  async function pair(name, verify = false) {
    const invite = await (await expect('/pairings', 201, { method: 'POST', token: owner.token, body: {} })).json()
    const enrollment = { label: name, platform: 'chrome', invite: invite.invite }
    const claim = await (await expect('/pairings/claim', 201, { method: 'POST', origin: extOrigin, body: enrollment })).json()
    if (verify) {
      await expect('/pairings/claim', 409, { method: 'POST', body: enrollment })
      await expect('/pairings/' + claim.id + '/approve', 409, { method: 'POST', token: owner.token, body: { code: claim.code === '000000' ? '111111' : '000000' } })
      await expect('/pairings/' + claim.id + '/exchange', 409, { method: 'POST', body: { claimToken: claim.claimToken } })
    }
    await expect('/pairings/' + claim.id + '/approve', 200, { method: 'POST', token: owner.token, body: { code: claim.code } })
    const exchange = { method: 'POST', body: { claimToken: claim.claimToken } }
    const paired = await (await expect('/pairings/' + claim.id + '/exchange', 201, exchange)).json()
    if (verify) await expect('/pairings/' + claim.id + '/exchange', 409, exchange)
    return paired
  }

  function reserve(from, to, bytes, { key = crypto.randomUUID(), kind = 'file', name = '../صور/لقطة\u202e.html\r\n', auto = true } = {}) {
    return { method: 'POST', token: from.token, headers: { 'Idempotency-Key': key },
      body: { destinationDeviceId: to.deviceId, kind, name, mime: 'text/html', sizeBytes: bytes, deleteAfterReceipt: auto } }
  }
  return { ...runtime, owner, pair, reserve, request, expect }
}

test('strict origins, atomic enrollment, scoped access, ticket expiry and revocation', async t => {
  const s = await scenario(t)
  await s.expect('/devices', 401)
  await s.expect('/devices', 403, { token: s.owner.token, origin: 'https://untrusted.invalid' })
  const preflight = await s.expect('/devices', 204, { method: 'OPTIONS', origin: extOrigin, headers: { 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } })
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), extOrigin)
  await s.expect('/devices', 403, { method: 'OPTIONS', origin: extOrigin, headers: { 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-untrusted' } })
  const expired = await (await s.expect('/pairings', 201, { method: 'POST', token: s.owner.token, body: {} })).json()
  await s.db.prepare('UPDATE pairings SET expires_at=0 WHERE id=?').bind(expired.id).run()
  await s.expect('/pairings/claim', 409, { method: 'POST', body: { invite: expired.invite, label: 'Expired', platform: 'web' } })

  const peer = await s.pair('Desktop', true)
  const unrelated = await s.pair('Other')
  const item = await (await s.expect('/transfers', 201, s.reserve(s.owner, peer, 3))).json()
  const content = '/transfers/' + item.id + '/content'
  await s.expect(content, 404, { method: 'PUT', token: unrelated.token, body: Buffer.from('abc') })
  await s.expect(content, 200, { method: 'PUT', token: s.owner.token, body: Buffer.from('abc') })
  for (const device of [s.owner, unrelated]) await s.expect(content, 404, { token: device.token })
  const ticket = async () => (await (await s.expect('/transfers/' + item.id + '/download-ticket', 201, { method: 'POST', token: peer.token, body: {} })).json()).path.slice(7)
  const first = await ticket()
  assert.equal(await (await s.expect(first, 200, { origin: null })).text(), 'abc')
  await s.db.prepare('UPDATE tickets SET expires_at=0').run()
  await s.expect(first, 404, { origin: null })
  const second = await ticket()
  await s.expect('/devices/' + peer.deviceId, 200, { method: 'DELETE', token: s.owner.token })
  await s.expect('/devices', 401, { token: peer.token })
  await s.expect(second, 404, { origin: null })
  const owner = await (await s.expect('/transfers?direction=owner', 200, { token: s.owner.token })).json()
  assert.equal(owner.items[0].id, item.id)
})

test('bidirectional byte integrity, safe downloads, idempotency, receipt and storage cleanup', async t => {
  const s = await scenario(t)
  const peer = await s.pair('Desktop')
  const bucket = await s.worker.getR2Bucket('FILES')
  const cleanup = () => s.worker.dispatchFetch('http://localhost/cdn-cgi/local/scheduled')
  for (const [from, to] of [[s.owner, peer], [peer, s.owner]]) {
    for (const bytes of [1024, 1048576, 26214400]) {
      const payload = Buffer.alloc(bytes)
      for (let i = 0; i < bytes; i += 1) payload[i] = (i * 29 + 23) % 251
      const init = s.reserve(from, to, bytes)
      const item = await (await s.expect('/transfers', 201, init)).json()
      const replay = await (await s.expect('/transfers', 200, init)).json()
      assert.equal(replay.id, item.id)
      await s.expect('/transfers', 409, { ...init, body: { ...init.body, name: 'different' } })
      const content = '/transfers/' + item.id + '/content'
      await s.expect(content, 409, { token: to.token })
      await s.expect(content, 200, { method: 'PUT', token: from.token, body: payload })
      const response = await s.expect(content, 200, { token: to.token })
      assert.equal(hash(new Uint8Array(await response.arrayBuffer())), hash(payload))
      assert.equal(response.headers.get('Content-Type'), 'application/octet-stream')
      assert.match(response.headers.get('Content-Disposition'), /^attachment; filename="/)
      assert.ok(!response.headers.get('Content-Disposition').includes('%E2%80%AE'))
      assert.equal(response.headers.get('Cache-Control'), 'no-store')
      const receipt = '/transfers/' + item.id + '/receipt'
      const [a,b] = await Promise.all([1,2].map(() => s.expect(receipt, 200, { method: 'POST', token: to.token, body: {} })))
      assert.deepEqual(await a.json(), await b.json())
      await s.expect(content, 410, { token: to.token })
    }
  }
  assert.equal((await bucket.list()).objects.length, 6)
  const result = await cleanup()
  assert.equal(result.status, 200, await result.text())
  assert.equal((await bucket.list()).objects.length, 0)
  assert.equal((await (await s.expect('/policy', 200, { token: s.owner.token })).json()).usedBytes, 0)
})

test('invalid lengths and UTF-8 stay retryable, race cannot exceed quota, leases recover', async t => {
  const s = await scenario(t, { quota: 30 })
  const peer = await s.pair('Desktop')
  const races = await Promise.all(Array.from({ length: 5 }, () => s.request('/transfers', s.reserve(s.owner, peer, 15))))
  assert.deepEqual(races.map(response => response.status).sort(), [201,201,409,409,409])
  const items = await Promise.all(races.filter(response => response.ok).map(response => response.json()))
  const transfer = '/transfers/' + items[0].id
  const content = transfer + '/content'
  const stream = length => new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(length)); controller.close() } })
  for (const size of [14,16]) {
    await s.expect(content, size === 14 ? 400 : 413, { method: 'PUT', token: s.owner.token, body: stream(size) })
    await s.expect(content, 409, { token: peer.token })
  }
  const key = 'transfers/' + items[0].id + '/stale'
  const bucket = await s.worker.getR2Bucket('FILES')
  await bucket.put(key, 'partial')
  await s.db.prepare("UPDATE transfers SET status='uploading', lease=0, object_key=? WHERE id=?").bind(key, items[0].id).run()
  assert.equal((await s.worker.dispatchFetch('http://localhost/cdn-cgi/local/scheduled')).status, 200)
  assert.equal(await bucket.head(key), null)
  await s.expect(content, 200, { method: 'PUT', token: s.owner.token, body: stream(15) })
  await s.expect(transfer, 200, { method: 'DELETE', token: s.owner.token })
  assert.equal((await s.worker.dispatchFetch('http://localhost/cdn-cgi/local/scheduled')).status, 200)

  const text = await (await s.expect('/transfers', 201, s.reserve(s.owner, peer, 2, { kind: 'text', name: 'Text', auto: false }))).json()
  const path = '/transfers/' + text.id + '/content'
  await s.expect(path, 400, { method: 'PUT', token: s.owner.token, body: new Uint8Array([0xc0, 0xc0]) })
  await s.expect(path, 200, { method: 'PUT', token: s.owner.token, body: Buffer.from('ok') })
  assert.equal(await (await s.expect(path, 200, { token: peer.token })).text(), 'ok')
  await s.db.prepare('UPDATE transfers SET expires_at=0 WHERE id=?').bind(text.id).run()
  await s.expect(path, 410, { token: peer.token })
})

test('limits declared batches and rejects a nonparticipant transfer id', async t => {
  const s = await scenario(t)
  const peer = await s.pair('Desktop')
  const batchId = crypto.randomUUID()
  const reserve = () => {
    const init = s.reserve(s.owner, peer, 1)
    return { ...init, body: { ...init.body, batchId } }
  }
  const outcomes = await Promise.all(Array.from({ length: 11 }, () => s.request('/transfers', reserve())))
  assert.equal(outcomes.filter(response => response.status === 201).length, 10)
  assert.equal((await outcomes.find(response => response.status === 409).json()).error.code, 'BATCH_LIMIT')
  await s.expect('/transfers/' + crypto.randomUUID() + '/content', 404, { token: peer.token })
})

test('a hashed bootstrap accepts only the original code and the edge gate returns 429', async t => {
  const runtime = await startRuntime({ origin: webOrigin, hashedBootstrap: true, edgeLimit: 3 })
  t.after(() => runtime.worker.dispose())
  const bootstrap = secret => runtime.worker.dispatchFetch(base + '/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: webOrigin },
    body: JSON.stringify({ label: 'Phone', platform: 'web', secret }),
  })
  assert.equal((await bootstrap(hash(runtime.secret))).status, 403)
  const setup = await bootstrap(runtime.secret)
  assert.equal(setup.status, 201)
  assert.equal((await bootstrap(runtime.secret)).status, 409)
  const blocked = await runtime.worker.dispatchFetch(base + '/devices')
  assert.equal(blocked.status, 429)
  assert.equal(blocked.headers.get('Retry-After'), '60')
})

test('the owner can scan a Chrome QR once and only Chrome holds the device token', async t => {
  const s = await scenario(t)
  const member = await s.pair('Member')
  const newToken = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
  const start = async token => (await (await s.expect('/chrome-pairings', 201, {
    method: 'POST', origin: extOrigin, body: { label: 'My Chrome', tokenHash: hash(token) },
  })).json())
  const scan = (pairing, token) => ({ method: 'POST', token, body: { scanToken: pairing.scanToken } })
  const token = newToken()
  const pairing = await start(token)
  await s.expect('/devices', 401, { token })
  await s.expect('/chrome-pairings/scan', 401, scan(pairing))
  await s.expect('/chrome-pairings/scan', 403, scan(pairing, member.token))
  const attempts = await Promise.all(Array.from({ length: 2 }, () => s.request('/chrome-pairings/scan', scan(pairing, s.owner.token))))
  assert.deepEqual(attempts.map(response => response.status).sort(), [201, 409])
  const device = await attempts.find(response => response.status === 201).json()
  assert.deepEqual(device, { id: pairing.deviceId, label: 'My Chrome', platform: 'chrome', role: 'member' })
  await s.expect('/devices', 401, { token: pairing.scanToken })
  const devices = await (await s.expect('/devices', 200, { token, origin: extOrigin })).json()
  assert.ok(devices.some(device => device.id === pairing.deviceId))
  await s.expect('/devices/' + device.id, 200, { method: 'DELETE', token: s.owner.token })
  await s.expect('/chrome-pairings/scan', 409, scan(pairing, s.owner.token))
  await s.expect('/devices', 401, { token })
  const expired = await start(newToken())
  await s.db.prepare('UPDATE chrome_pairings SET expires_at=0 WHERE id=?').bind(expired.deviceId).run()
  await s.expect('/chrome-pairings/scan', 410, scan(expired, s.owner.token))
  await s.pair('Second')
  await s.pair('Third')
  const [first, second] = await Promise.all([start(newToken()), start(newToken())])
  const outcomes = await Promise.all([first, second].map(request => s.request('/chrome-pairings/scan', scan(request, s.owner.token))))
  assert.deepEqual(outcomes.map(response => response.status).sort(), [201, 409])
  const limited = await outcomes.find(response => response.status === 409).json()
  assert.equal(limited.error.code, 'QR_PAIRING_UNAVAILABLE')
})
