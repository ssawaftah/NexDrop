import type { Session } from '../../../../packages/shared/src/index'
import type { Preferences } from '../../../web/src/lib/platform'

export const initialPreferences: Preferences = { notifications: false, autoDownload: false }
export async function load<T>(key: string): Promise<T | undefined> {
  return (await chrome.storage.local.get(key))[key] as T | undefined
}
export const getSession = async () => (await load<Session>('session')) ?? null
export const getPreferences = async () => (await load<Preferences>('prefs')) ?? initialPreferences
