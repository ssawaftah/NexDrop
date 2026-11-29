import { z } from 'zod'
import { clientDevice, credential, defaults, deviceLabel } from '../../../../packages/shared/src/index'
import type { Device } from '../../../../packages/shared/src/index'
import { bearer, edgeRate, fail, iso, json, now, rate, readJson, secret, sessionExpiry, sha } from '../http'
import type { Env } from '../http'

export const alive = 'revoked_at IS NULL AND expires_at > ?'
type Pair = { id: string; code: string | null; label: string | null; state: string; expires_at: number }
const publicPair = (row: Pair) => ({ id: row.id, code: row.code, label: row.label, state: row.state, expiresAt: iso(row.expires_at) })

export async function authenticate(env: Env, request: Request) {
  const tokenHash = await sha(bearer(request))
  const device = await env.DB.prepare(`SELECT id,label,platform,role FROM devices WHERE token_hash = ? AND ${alive}`)
    .bind(tokenHash, now()).first<Device>()
  if (!device) fail(401, 'UNAUTHORIZED', 'Device is expired or revoked')
  if (env.API_GATE) await edgeRate(env, 'device:' + device.id)
  else await rate(env, 'device:' + device.id, 180)
  return device
}

export async function bootstrap(env: Env, request: Request) {
  const payload = await readJson(request, clientDevice.extend({ secret: credential }))
  const legacySecret = credential.safeParse(env.BOOTSTRAP_SECRET)
  const expectedHash = env.BOOTSTRAP_SECRET_HASH ?? (legacySecret.success ? await sha(legacySecret.data) : undefined)
  if (!expectedHash || !credential.safeParse(expectedHash).success) fail(403, 'BOOTSTRAP_DISABLED', 'Setup is disabled')
  const encode = new TextEncoder()
  const actualHash = await sha(payload.secret)
  if (!crypto.subtle.timingSafeEqual(encode.encode(actualHash), encode.encode(expectedHash))) {
    fail(403, 'BOOTSTRAP_DENIED', 'Setup secret is incorrect')
  }
  const token = secret()
  const deviceId = crypto.randomUUID()
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO owners(id,created_at) VALUES (1,?)').bind(now()),
      env.DB.prepare(`INSERT INTO devices(id,label,platform,role,token_hash,expires_at)
        VALUES (?,?,?,'owner',?,?)`).bind(deviceId, payload.label, payload.platform, await sha(token), sessionExpiry()),
    ])
  } catch (error) {
    if (await env.DB.prepare('SELECT id FROM owners WHERE id=1').first()) fail(409, 'ALREADY_SETUP', 'Owner already initialized')
    throw error
  }
  return json({ token, deviceId }, 201)
}

export async function claim(env: Env, request: Request) {
  const input = await readJson(request, clientDevice.extend({ invite: credential }))
  const claimToken = secret()
  const [claimHash, inviteHash] = await Promise.all([sha(claimToken), sha(input.invite)])
  const code = (crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).toString().padStart(6, '0')
  const time = now()
  const row = await env.DB.prepare(`UPDATE pairings SET state='claimed', claim_hash=?,label=?,platform=?,code=?
    WHERE invite_hash=? AND state='open' AND expires_at>? AND EXISTS (
      SELECT 1 FROM devices WHERE id=pairings.creator AND ${alive}
    ) RETURNING id,code,label,state,expires_at`).bind(claimHash, input.label, input.platform, code, inviteHash, time, time).first<Pair>()
  if (!row) fail(409, 'INVITE_INVALID', 'Invite is expired or already used')
  return json({ ...publicPair(row), claimToken }, 201)
}

export async function exchange(env: Env, request: Request, id: string) {
  const input = await readJson(request, z.strictObject({ claimToken: credential }))
  const claimHash = await sha(input.claimToken)
  const candidate = await env.DB.prepare('SELECT state FROM pairings WHERE id=? AND claim_hash=? AND expires_at>?')
    .bind(id, claimHash, now()).first<string>('state')
  if (candidate === 'claimed') fail(409, 'APPROVAL_PENDING', 'Waiting for device approval')
  if (candidate !== 'approved') fail(409, 'INVITE_INVALID', 'Claim is expired or already used')

  const token = secret()
  const tokenHash = await sha(token)
  const deviceId = crypto.randomUUID()
  const time = now()
  const [insert] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO devices(id,label,platform,role,token_hash,expires_at)
      SELECT ?,label,platform,'member',?,? FROM pairings WHERE id=? AND claim_hash=? AND state='approved'
      AND expires_at>? AND EXISTS (SELECT 1 FROM devices WHERE id=creator AND ${alive})
      AND (SELECT COUNT(*) FROM devices WHERE ${alive}) < ?`)
      .bind(deviceId, tokenHash, sessionExpiry(), id, claimHash, time, time, time, defaults.devices),
    env.DB.prepare(`UPDATE pairings SET state='consumed' WHERE id=? AND EXISTS (SELECT 1 FROM devices WHERE id=?)`)
      .bind(id, deviceId),
  ])
  if (!insert.meta.changes) fail(409, 'PAIRING_UNAVAILABLE', 'Pairing is unavailable or the device limit was reached')
  return json({ token, deviceId }, 201)
}

export async function pairings(env: Env, request: Request, device: Device, id?: string, action?: string) {
  const time = now()
  if (!id && request.method === 'POST') {
    await readJson(request, z.strictObject({}))
    await rate(env, 'invite:' + device.id, 6)
    const invite = secret()
    const pairingId = crypto.randomUUID()
    const expiresAt = time + 120000
    await env.DB.prepare('INSERT INTO pairings(id,creator,invite_hash,expires_at) VALUES (?,?,?,?)')
      .bind(pairingId, device.id, await sha(invite), expiresAt).run()
    return json({ id: pairingId, invite, expiresAt: iso(expiresAt) }, 201)
  }
  if (!id && request.method === 'GET') {
    const { results } = await env.DB.prepare(`SELECT id,code,label,state,expires_at FROM pairings
      WHERE creator=? AND expires_at>? AND state IN ('open','claimed','approved') ORDER BY expires_at DESC LIMIT 20`)
      .bind(device.id, time).all<Pair>()
    return json(results.map(publicPair))
  }
  if (id && action === 'approve' && request.method === 'POST') {
    const { code } = await readJson(request, z.strictObject({ code: z.string().regex(/^\d{6}$/) }))
    const result = await env.DB.prepare(`UPDATE pairings SET state='approved'
      WHERE id=? AND code=? AND state='claimed' AND expires_at>? AND creator=?`)
      .bind(id, code, time, device.id).run()
    if (!result.meta.changes) fail(409, 'INVITE_INVALID', 'Comparison code or invite is invalid')
    return json({ approved: true })
  }
  fail(404, 'NOT_FOUND', 'Route not found')
}

export async function devices(env: Env, request: Request, device: Device, id?: string) {
  if (!id && request.method === 'GET') {
    const { results } = await env.DB.prepare(`SELECT id,label,platform,role FROM devices WHERE ${alive} ORDER BY role DESC,label,id`)
      .bind(now()).all<Device>()
    return json(results)
  }
  if (!id) fail(404, 'NOT_FOUND', 'Device not found')
  if (request.method === 'PATCH') {
    if (id !== device.id && device.role !== 'owner') fail(403, 'FORBIDDEN', 'Only the owner can rename another device')
    const { label } = await readJson(request, z.strictObject({ label: deviceLabel }))
    const result = await env.DB.prepare(`UPDATE devices SET label=? WHERE id=? AND ${alive}`).bind(label, id, now()).run()
    if (!result.meta.changes) fail(404, 'NOT_FOUND', 'Device not found')
    return json({ label })
  }
  if (request.method === 'DELETE') {
    if (device.role !== 'owner' || device.id === id) fail(403, 'FORBIDDEN', 'Only the owner can revoke another device')
    const result = await env.DB.prepare("UPDATE devices SET revoked_at=? WHERE id=? AND revoked_at IS NULL AND role='member'")
      .bind(now(), id).run()
    if (!result.meta.changes) fail(404, 'NOT_FOUND', 'Device not found')
    return json({ revoked: true })
  }
  fail(404, 'NOT_FOUND', 'Route not found')
}
