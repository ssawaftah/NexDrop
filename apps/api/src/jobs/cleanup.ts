import { now } from '../http'
import type { Env } from '../http'
import { r2 } from '../storage/files'

export async function cleanup(env: Env) {
  const time = now()
  const store = r2(env.FILES)
  const { results } = await env.DB.prepare(`SELECT id,object_key,status,expires_at,cleanup_attempt FROM transfers
    WHERE status<>'deleted' AND COALESCE(lease,0)<=? AND cleanup_at<=?
      AND (expires_at<=? OR status IN ('expired','canceled','uploading') OR (status='acknowledged' AND auto_delete=1))
    ORDER BY cleanup_at,expires_at LIMIT 8`).bind(time, time, time)
    .all<{ id: string; object_key: string | null; status: string; expires_at: number; cleanup_attempt: number }>()
  for (const row of results) {
    const retryUpload = row.status === 'uploading' && row.expires_at > time
    const status = retryUpload || row.status === 'canceled' || row.status === 'acknowledged' ? row.status : 'expired'
    const claim = await env.DB.prepare(`UPDATE transfers SET status=?,cleanup_at=?
      WHERE id=? AND status=? AND COALESCE(lease,0)<=? AND cleanup_at<=? AND object_key IS ?`)
      .bind(status, time + 300000, row.id, row.status, time, time, row.object_key).run()
    if (!claim.meta.changes) continue
    try {
      if (row.object_key) await store.delete(row.object_key)
      await env.DB.prepare(`UPDATE transfers SET status=CASE WHEN status='uploading' AND expires_at>? THEN 'reserved' ELSE 'deleted' END,
        name=CASE WHEN status='uploading' AND expires_at>? THEN name ELSE '' END,
        mime=CASE WHEN status='uploading' AND expires_at>? THEN mime ELSE '' END,
        object_key=NULL,lease=NULL,deleted_at=?,cleanup_at=0,cleanup_attempt=0
        WHERE id=? AND status=? AND object_key IS ?`)
        .bind(time,time,time,time,row.id,status,row.object_key).run()
    } catch {
      const delay = Math.min(3600000, 60000 * 2 ** Math.min(row.cleanup_attempt, 6))
      await env.DB.prepare('UPDATE transfers SET cleanup_at=?,cleanup_attempt=cleanup_attempt+1 WHERE id=? AND object_key IS ?')
        .bind(time + delay, row.id, row.object_key).run()
    }
  }
  const cursor = await env.DB.prepare("SELECT value FROM maintenance WHERE key='r2_cursor'").first<string>('value')
  const page = await store.list(cursor || undefined)
  const aged = page.objects.filter(object => object.uploaded.getTime() <= time - 600000).map(object => object.key)
  if (aged.length) {
    const placeholders = aged.map(() => '?').join(',')
    const linked = await env.DB.prepare(`SELECT object_key FROM transfers WHERE object_key IN (${placeholders})`)
      .bind(...aged).all<{ object_key: string }>()
    const live = new Set(linked.results.map(row => row.object_key))
    for (const key of aged) if (!live.has(key)) await store.delete(key)
  }
  await env.DB.batch([
    env.DB.prepare("INSERT INTO maintenance(key,value) VALUES ('r2_cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .bind(page.truncated ? page.cursor : ''),
    env.DB.prepare('DELETE FROM tickets WHERE expires_at<=?').bind(time),
    env.DB.prepare('DELETE FROM chrome_pairings WHERE expires_at<=?').bind(time),
    env.DB.prepare('DELETE FROM pairings WHERE expires_at<=?').bind(time),
    env.DB.prepare('DELETE FROM rate WHERE window<?').bind(Math.floor(time / 60000) - 2),
    env.DB.prepare("DELETE FROM transfers WHERE id IN (SELECT id FROM transfers WHERE status='deleted' AND deleted_at<? LIMIT 500)")
      .bind(time - 7 * 86400000),
  ])
}
