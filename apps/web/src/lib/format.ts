import { ApiError } from '../../../../packages/api-client/src/index'
import type { Copy } from '../i18n/copy'

export function errorText(error: unknown, t: Copy) {
  if (!(error instanceof ApiError)) return t.unavailable
  if (error.status === 401 || error.code === 'FORBIDDEN') return t.forbidden
  switch (error.code) {
    case 'QR_PAIRING_EXPIRED': return t.qrExpired
    case 'QR_PAIRING_USED': return t.qrUsed
    case 'QR_PAIRING_UNAVAILABLE': return t.qrUnavailable
    case 'APPROVAL_PENDING': return t.pending
    case 'INVITE_INVALID': case 'PAIRING_UNAVAILABLE': return t.rejected
    case 'BOOTSTRAP_DENIED': case 'BOOTSTRAP_DISABLED': case 'ALREADY_SETUP': return t.setupError
    case 'QUOTA_EXCEEDED': return t.quotaError
    case 'EXPIRED': return t.expired
    case 'TRANSFER_BUSY': return t.busy
    case 'BATCH_LIMIT': case 'WRONG_LENGTH': case 'TOO_LARGE': return t.invalidFiles
    default: return t.unavailable
  }
}

export function filesize(value: number) {
  if (value >= 1048576) return (value / 1048576).toFixed(value % 1048576 ? 1 : 0) + ' MiB'
  if (value >= 1024) return (value / 1024).toFixed(value % 1024 ? 1 : 0) + ' KiB'
  return value + ' B'
}

export function dateTime(value: string) {
  return new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}
