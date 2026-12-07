import type { Session, Transfer } from '../../../../packages/shared/src/index'

export type DownloadState = 'started' | 'downloading' | 'interrupted' | 'complete'
export type Preferences = { notifications: boolean; autoDownload: boolean }
export type PendingChromePairing = Session & { expiresAt: string; qr: string }
export interface Platform {
  kind: 'web' | 'chrome'
  origin: string
  qrPairing?: {
    load(): Promise<PendingChromePairing | null>
    save(pairing: PendingChromePairing): Promise<void>
  }
  session(): Promise<Session | null>
  saveSession(session: Session | null): Promise<void>
  loadSaves(): Promise<string[]>
  recordSave(id: string, retry?: boolean): Promise<boolean>
  clearSave(id: string): Promise<void>
  download?(item: Transfer): Promise<DownloadState>
  downloadStates?(): Promise<Record<string, DownloadState>>
  setLocale?(locale: 'en' | 'ar'): Promise<void>
  preferences?(): Promise<Preferences>
  setPreferences?(prefs: Preferences): Promise<void>
}
