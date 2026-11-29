import { z } from 'zod'

export const defaults = { file: 25 * 1024 ** 2, text: 16 * 1024, quota: 1024 ** 3, batch: 10, devices: 5, retentionHours: 24 }
export const deviceLabel = z.string().trim().min(1).max(60)
export const credential = z.string().regex(/^[a-f0-9]{64}$/)
export const opaqueId = z.uuid()
export const clientDevice = z.strictObject({ label: deviceLabel, platform: z.enum(['web', 'chrome']) })
export const startChromePairing = z.strictObject({ label: deviceLabel, tokenHash: credential })
export const approveChromePairing = z.strictObject({ scanToken: credential })
export type ChromePairing = { deviceId: string; scanToken: string; expiresAt: string }
export const createTransfer = z.strictObject({
  destinationDeviceId: opaqueId,
  kind: z.enum(['file', 'text']),
  name: z.string().min(1).max(255),
  mime: z.string().max(120).regex(/^[\w.+/-]*$/),
  sizeBytes: z.number().int().positive().max(defaults.file),
  deleteAfterReceipt: z.boolean().default(true),
  batchId: opaqueId.optional(),
})
export type CreateTransfer = z.input<typeof createTransfer>
export type Device = { id: string; label: string; platform: 'web' | 'chrome'; role: 'owner' | 'member' }
export type Session = { token: string; deviceId: string }
export type TransferStatus = 'reserved' | 'uploading' | 'ready' | 'acknowledged' | 'expired' | 'canceled' | 'deleted'
export type Transfer = {
  id: string; source: string; destination: string; peerLabel: string; kind: 'file' | 'text'
  name: string; bytes: number; status: TransferStatus; createdAt: string; expiresAt: string
  receiptAt: string | null; available: boolean
}
export type TransferPage = { items: Transfer[]; cursor: string | null }
export type Pairing = { id: string; code: string | null; label: string | null; state: 'open' | 'claimed' | 'approved' | 'consumed'; expiresAt: string }
export type Policy = { usedBytes: number; quotaBytes: number; maxFileBytes: number; retentionHours: number }
export type ApiFailure = { error: { code: string; message: string; requestId: string } }

export function safeName(name: string) {
  const sanitized = name.toWellFormed().normalize('NFC')
    .replaceAll(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/gu, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
  const bounded = Array.from(sanitized).slice(0, 120).join('').replace(/[. ]+$/g, '') || 'download'
  return /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?: *\.|$)/i.test(bounded) ? '_' + bounded : bounded
}
