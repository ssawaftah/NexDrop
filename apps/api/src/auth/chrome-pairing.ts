import { defaults, startChromePairing, approveChromePairing } from '../../../../packages/shared/src/index'
import type { Device } from '../../../../packages/shared/src/index'
import { fail, iso, json, now, rate, readJson, secret, sessionExpiry, sha } from '../http'
import type { Env } from '../http'

export async function createChromePairing(env: Env, request: Request) {
  const { label, tokenHash } = await readJson(request, startChromePairing)
  await rate(env, 'chrome-pairing:' + (request.headers.get('CF-Connecting-IP') ?? 'local'), 6)
  const deviceId = crypto.randomUUID()
  const scanToken = secret()
  const expiresAt = now() + 120000
  const inserted = await env.DB.prepare(`INSERT INTO chrome_pairings (id,label,scan_hash,token_hash,expires_at)
    VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING`)
    .bind(deviceId, label, await sha(scanToken), tokenHash, expiresAt).run()
  if (!inserted.meta.changes) fail(409, 'PAIRING_UNAVAILABLE', 'Pairing request already exists')
  return json({ deviceId, scanToken, expiresAt: iso(expiresAt) }, 201)
}

export async function scanChromePairing(env: Env, request: Request, device: Device) {
  if (device.role !== 'owner' || device.platform !== 'web') fail(403, 'FORBIDDEN', 'The owner app must scan the code')
  const { scanToken } = await readJson(request, approveChromePairing)
  const hash = await sha(scanToken)
  const time = now()
  // The request ID becomes the device ID. A conflicting insert cannot renew access or exceed the device limit.
  const linked = await env.DB.prepare(`INSERT INTO devices(id,owner_id,label,platform,role,token_hash,expires_at)
    SELECT p.id,d.owner_id,p.label,'chrome','member',p.token_hash,?
    FROM chrome_pairings p JOIN devices d ON d.id=?
    WHERE p.scan_hash=? AND p.expires_at>? AND d.role='owner' AND d.platform='web'
      AND d.revoked_at IS NULL AND d.expires_at>?
      AND (SELECT COUNT(*) FROM devices WHERE owner_id=d.owner_id AND revoked_at IS NULL AND expires_at>?) < ?
    ON CONFLICT DO NOTHING
    RETURNING id,label,platform,role`)
    .bind(sessionExpiry(), device.id, hash, time, time, time, defaults.devices).first<Device>()
  if (linked) return json(linked, 201)

  const requestState = await env.DB.prepare(`SELECT p.id,d.label,d.platform,d.role
    FROM chrome_pairings p LEFT JOIN devices d ON d.id=p.id
    WHERE p.scan_hash=? AND p.expires_at>?`).bind(hash, time)
    .first<{ id: string; label: string | null; platform: 'chrome'; role: 'member' }>()
  if (!requestState) fail(410, 'QR_PAIRING_EXPIRED', 'Pairing code is invalid or expired')
  if (requestState.label !== null) fail(409, 'QR_PAIRING_USED', 'Pairing code has already been used')
  fail(409, 'QR_PAIRING_UNAVAILABLE', 'Pairing is unavailable or the device limit was reached')
}
