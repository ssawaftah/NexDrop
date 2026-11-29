import { z } from 'zod'
import { createTransfer, defaults, opaqueId, safeName } from '../../../../packages/shared/src/index'
import type { Device, TransferStatus } from '../../../../packages/shared/src/index'
import { alive } from '../auth/devices'
import { fail, iso, json, limits, now, rate, readJson, secret, sha } from '../http'
import type { Env } from '../http'
import { attachment, r2 } from '../storage/files'

type Row = {
  id: string; source: string; destination: string; digest: string; kind: 'file' | 'text'; name: string
  bytes: number; status: TransferStatus; object_key: string | null; created_at: number
  expires_at: number; receipt_at: number | null; auto_delete: number; peer?: string
}
export const counted = "status <> 'deleted'"
const visibleStatus = (row: Row): TransferStatus => row.expires_at <= now() && ['reserved','uploading','ready','acknowledged'].includes(row.status)
  ? 'expired' : row.status
const dto = (row: Row) => ({
  id: row.id, source: row.source, destination: row.destination, peerLabel: row.peer ?? '',
  kind: row.kind, name: row.name, bytes: row.bytes, status: visibleStatus(row), createdAt: iso(row.created_at),
  expiresAt: iso(row.expires_at), available: row.expires_at > now() && (row.status === 'ready' || (row.status === 'acknowledged' && !row.auto_delete)),
  receiptAt: row.receipt_at === null ? null : iso(row.receipt_at),
})

export async function policy(env: Env) {
  const usedBytes = await env.DB.prepare(`SELECT COALESCE(SUM(bytes),0) AS used FROM transfers WHERE ${counted}`).first<number>('used')
  return json({ ...limits(env), usedBytes: usedBytes ?? 0 })
}

async function reserve(env: Env, request: Request, device: Device) {
  const idem = z.uuid().safeParse(request.headers.get('Idempotency-Key'))
  if (!idem.success) fail(400, 'BAD_INPUT', 'Idempotency-Key must be a UUID')
  const input = await readJson(request, createTransfer)
  if (input.destinationDeviceId === device.id) fail(400, 'BAD_DESTINATION', 'Choose a different device')
  const settings = limits(env)
  const maxBytes = input.kind === 'text' ? Math.min(defaults.text, settings.maxFileBytes) : settings.maxFileBytes
  if (input.sizeBytes > maxBytes) fail(413, 'TOO_LARGE', 'File exceeds the size limit')
  const digest = await sha(JSON.stringify(input))
  const time = now()
  const id = crypto.randomUUID()
  const read = () => env.DB.prepare('SELECT * FROM transfers WHERE source=? AND idem=?').bind(device.id, idem.data).first<Row>()
  const response = (row: Row, status: number) => {
    if (row.digest !== digest) fail(409, 'IDEMPOTENCY_CONFLICT', 'This key was used for another item')
    return json({ ...dto(row), maxBytes }, status)
  }
  const previous = await read()
  if (previous) return response(previous, 200)
  await rate(env, 'reserve:' + device.id, 30)
  const row = await env.DB.prepare(`INSERT INTO transfers(
    id,source,destination,idem,batch_id,digest,kind,name,mime,bytes,auto_delete,status,created_at,expires_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,'reserved',?,?
    WHERE EXISTS (SELECT 1 FROM devices WHERE id=? AND ${alive})
      AND EXISTS (SELECT 1 FROM devices WHERE id=? AND ${alive})
      AND (SELECT COALESCE(SUM(bytes),0) FROM transfers WHERE ${counted}) + ? <= ?
      AND (SELECT COUNT(*) FROM transfers WHERE ${counted}) < 2000
      AND (SELECT COUNT(*) FROM transfers WHERE source=? AND batch_id=?) < ?
    ON CONFLICT(source, idem) DO NOTHING RETURNING *`)
    .bind(id, device.id, input.destinationDeviceId, idem.data, input.batchId ?? null, digest, input.kind,
      safeName(input.name), input.mime, input.sizeBytes, Number(input.deleteAfterReceipt),
      time, time + settings.retentionHours * 3600000, input.destinationDeviceId, time,
      device.id, time, input.sizeBytes, settings.quotaBytes, device.id, input.batchId ?? null, defaults.batch).first<Row>()
  if (row) return response(row, 201)
  const raced = await read()
  if (raced) return response(raced, 200)
  const destination = await env.DB.prepare(`SELECT id FROM devices WHERE id=? AND ${alive}`)
    .bind(input.destinationDeviceId, now()).first()
  if (!destination) fail(404, 'BAD_DESTINATION', 'Destination is no longer paired')
  if (input.batchId) {
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM transfers WHERE source=? AND batch_id=?')
      .bind(device.id, input.batchId).first<number>('count')
    if ((count ?? 0) >= defaults.batch) fail(409, 'BATCH_LIMIT', 'Batch is full')
  }
  fail(409, 'QUOTA_EXCEEDED', 'Storage quota exceeded')
}

async function list(env: Env, url: URL, device: Device) {
  const direction = url.searchParams.get('direction') ?? 'inbox'
  const limit = z.coerce.number().int().min(1).max(100).safeParse(url.searchParams.get('limit') ?? 25)
  const cursor = url.searchParams.get('cursor')
  const readyOnly = direction === 'inbox' && url.searchParams.get('status') === 'ready'
  const boundary = cursor ? /^([0-9]{13}):([a-f0-9-]{36})$/.exec(cursor) : null
  if (!['inbox', 'outbox', 'owner'].includes(direction) || !limit.success || (cursor && (!boundary || !opaqueId.safeParse(boundary[2]).success))) {
    fail(400, 'BAD_INPUT', 'Invalid pagination')
  }
  if (direction === 'owner' && device.role !== 'owner') fail(403, 'FORBIDDEN', 'Only the owner can view revoked device transfers')
  const time = now()
  const scope = direction === 'inbox' ? "t.destination=? AND t.ready_at IS NOT NULL"
    : direction === 'outbox' ? 't.source=?'
    : 'EXISTS (SELECT 1 FROM devices d WHERE d.id IN (t.source,t.destination) AND (d.revoked_at IS NOT NULL OR d.expires_at<=?))'
  const { results } = await env.DB.prepare(`SELECT t.*,p.label AS peer FROM transfers t JOIN devices p
    ON p.id=t.${direction === 'outbox' ? 'destination' : 'source'} WHERE ${scope}
    AND (t.created_at,t.id)<(?,?) ${readyOnly ? "AND t.status='ready' AND t.expires_at>?" : ''} ORDER BY t.created_at DESC,t.id DESC LIMIT ?`)
    .bind(direction === 'owner' ? time : device.id, boundary ? Number(boundary[1]) : 9999999999999, boundary?.[2] ?? '~', ...(readyOnly ? [time] : []), limit.data + 1).all<Row>()
  const items = results.slice(0, limit.data)
  const last = items.at(-1)
  return json({ items: items.map(dto), cursor: last && results.length > items.length ? `${last.created_at}:${last.id}` : null })
}

async function upload(env: Env, request: Request, row: Row) {
  if (request.headers.get('Content-Type') !== 'application/octet-stream') fail(415, 'UNSUPPORTED_TYPE', 'Use application/octet-stream')
  if (row.expires_at <= now()) fail(410, 'EXPIRED', 'Transfer has expired')
  if (row.status === 'ready' || row.status === 'acknowledged') return json(dto(row))
  if (!request.body) fail(400, 'WRONG_LENGTH', 'Missing file body')
  const length = request.headers.get('Content-Length')
  if (length !== null && Number(length) !== row.bytes) fail(400, 'WRONG_LENGTH', 'Payload does not match the declared length')
  await rate(env, 'upload:' + row.source, 30)
  const key = `transfers/${row.id}/${crypto.randomUUID()}`
  const time = now()
  const locked = await env.DB.prepare(`UPDATE transfers SET status='uploading',object_key=?,lease=?
    WHERE id=? AND status='reserved' AND expires_at>?`).bind(key, time + 300000, row.id, time).run()
  if (!locked.meta.changes) fail(409, 'TRANSFER_BUSY', 'Transfer is busy or unavailable')
  const store = r2(env.FILES)
  try {
    await store.put(key, request.body, row.bytes, row.kind === 'text')
    const ready = await env.DB.prepare(`UPDATE transfers SET status='ready',lease=NULL,ready_at=?
      WHERE id=? AND status='uploading' AND object_key=? AND expires_at>? AND lease>?
      AND EXISTS (SELECT 1 FROM devices WHERE id=source AND ${alive})
      AND EXISTS (SELECT 1 FROM devices WHERE id=destination AND ${alive}) RETURNING *`)
      .bind(now(), row.id, key, now(), now(), now(), now()).first<Row>()
    if (!ready) fail(409, 'TRANSFER_UNAVAILABLE', 'Transfer was canceled, expired, or revoked')
    return json(dto(ready))
  } catch (error) {
    // Resolve uncertain commits before deleting anything that might already be ready.
    const current = await env.DB.prepare('SELECT * FROM transfers WHERE id=?').bind(row.id).first<Row>()
    if (current?.object_key === key && ['ready','acknowledged'].includes(current.status)) return json(dto(current))
    await store.delete(key)
    await env.DB.prepare(`UPDATE transfers SET status='reserved',object_key=NULL,lease=NULL
      WHERE id=? AND status='uploading' AND object_key=?`).bind(row.id, key).run()
    throw error
  }
}

function requireAvailable(row: Row) {
  if (row.expires_at <= now() || (row.receipt_at !== null && row.auto_delete) || ['expired','deleted','canceled'].includes(row.status)) fail(410, 'EXPIRED', 'Transfer content is unavailable')
  if (!row.object_key || !(row.status === 'ready' || row.status === 'acknowledged')) fail(409, 'NOT_READY', 'Transfer is not ready')
  return row.object_key
}

async function download(env: Env, row: Row) {
  const stream = await r2(env.FILES).get(requireAvailable(row))
  if (!stream) fail(503, 'STORAGE_UNAVAILABLE', 'Transfer content is temporarily unavailable')
  return new Response(stream, { headers: {
    'Content-Disposition': attachment(row.name), 'Content-Type': 'application/octet-stream',
    'Content-Length': String(row.bytes),
  } })
}

export async function redeem(env: Env, value: string) {
  if (!/^[a-f0-9]{64}$/.test(value)) fail(404, 'NOT_FOUND', 'Ticket not found')
  const time = now()
  const row = await env.DB.prepare(`SELECT t.* FROM tickets k JOIN transfers t ON t.id=k.transfer_id
    JOIN devices d ON d.id=k.receiver AND d.id=t.destination WHERE k.hash=? AND k.expires_at>? AND d.revoked_at IS NULL AND d.expires_at>?`)
    .bind(await sha(value), time, time).first<Row>()
  if (!row) fail(404, 'NOT_FOUND', 'Ticket is unavailable')
  await rate(env, 'ticket-redeem:' + row.destination, 120)
  return download(env, row)
}

export async function transfers(env: Env, request: Request, device: Device, url: URL, id?: string, action?: string) {
  if (!id && request.method === 'POST') return reserve(env, request, device)
  if (!id && request.method === 'GET') return list(env, url, device)
  if (!id) fail(404, 'NOT_FOUND', 'Transfer not found')
  const row = await env.DB.prepare('SELECT * FROM transfers WHERE id=?').bind(id).first<Row>()
  const time = now()
  const deleting = request.method === 'DELETE' && !action
  if (!row) fail(404, 'NOT_FOUND', 'Transfer not found')
  if (deleting && device.role === 'owner' && ![row.source, row.destination].includes(device.id)) {
    const participant = await env.DB.prepare(`SELECT id FROM devices WHERE id IN (?,?) AND (revoked_at IS NOT NULL OR expires_at<=?)`)
      .bind(row.source, row.destination, time).first()
    if (!participant) fail(404, 'NOT_FOUND', 'Transfer not found')
  } else if (![row.source, row.destination].includes(device.id)) {
    fail(404, 'NOT_FOUND', 'Transfer not found')
  }
  if (deleting) {
    await env.DB.prepare(`UPDATE transfers SET status='canceled',cleanup_at=0 WHERE id=?
      AND status IN ('reserved','uploading','ready','acknowledged')`).bind(id).run()
    return json({ canceled: true })
  }
  if (request.method === 'PUT' && action === 'content' && row.source === device.id) return upload(env, request, row)
  if (row.destination !== device.id) fail(404, 'NOT_FOUND', 'Transfer not found')
  if (request.method === 'GET' && action === 'content') return download(env, row)
  if (request.method === 'POST' && action === 'receipt') {
    await readJson(request, z.strictObject({}))
    if (row.receipt_at !== null) return json({ receiptAt: iso(row.receipt_at) })
    requireAvailable(row)
    const receipt = await env.DB.prepare(`UPDATE transfers SET status='acknowledged', receipt_at=?
      WHERE id=? AND status='ready' AND expires_at>? RETURNING receipt_at`).bind(time, id, time).first<number>('receipt_at')
    if (receipt !== null) return json({ receiptAt: iso(receipt) })
    const prior = await env.DB.prepare('SELECT receipt_at FROM transfers WHERE id=?').bind(id).first<number>('receipt_at')
    if (prior !== null) return json({ receiptAt: iso(prior) })
    fail(409, 'TRANSFER_UNAVAILABLE', 'Transfer is unavailable')
  }
  if (request.method === 'POST' && action === 'download-ticket') {
    await readJson(request, z.strictObject({}))
    requireAvailable(row)
    await rate(env, 'ticket:' + device.id, 30)
    const ticket = secret()
    const expiresAt = Math.min(time + 180000, row.expires_at)
    await env.DB.prepare('INSERT INTO tickets(hash,transfer_id,receiver,expires_at) VALUES (?,?,?,?)')
      .bind(await sha(ticket), id, device.id, expiresAt).run()
    return json({ path: '/api/v1/download/' + ticket, expiresAt: iso(expiresAt) }, 201)
  }
  fail(404, 'NOT_FOUND', 'Route not found')
}
