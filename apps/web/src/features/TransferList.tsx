import { useState } from 'react'
import { safeName } from '../../../../packages/shared/src/index'
import type { Transfer, TransferPage } from '../../../../packages/shared/src/index'
import type { Api } from '../../../../packages/api-client/src/index'
import type { Copy } from '../i18n/copy'
import { dateTime, errorText, filesize } from '../lib/format'
import type { DownloadState, Platform } from '../lib/platform'

export function TransferList({ title, direction, page, api, platform, saves, states, t, changed }: {
  title: string; direction: 'inbox' | 'outbox' | 'owner'; page?: TransferPage; api: Api; platform: Platform
  saves: string[]; states: Record<string, DownloadState>; t: Copy; changed: () => void
}) {
  const [extra, setExtra] = useState<TransferPage>()
  const [cursorError, setCursorError] = useState('')
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const items = [...new Map([...(page?.items ?? []), ...(extra?.items ?? [])].map(item => [item.id, item])).values()]
  const inbox = direction === 'inbox'
  const eligible = items.filter(item => item.status === 'ready' && item.kind === 'file' && (!states[item.id] || states[item.id] === 'interrupted'))
  const cursor = extra ? extra.cursor : page?.cursor

  async function act(item: Transfer, action: () => Promise<unknown>) {
    if (pending[item.id]) return
    setPending(prev => ({ ...prev, [item.id]: true }))
    setErrors(prev => ({ ...prev, [item.id]: '' }))
    try { await action(); changed() }
    catch (failure) { setErrors(prev => ({ ...prev, [item.id]: errorText(failure, t) })) }
    finally { setPending(prev => ({ ...prev, [item.id]: false })) }
  }

  async function start(item: Transfer, retry = false) {
    if (item.kind === 'text') {
      const text = api.content(item.id).then(response => response.text())
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then(value => new Blob([value], { type: 'text/plain' })) })])
      } else await navigator.clipboard.writeText(await text)
      await api.receipt(item.id)
    } else if (platform.download) {
      const result = await platform.download(item)
      if (result === 'interrupted') throw new Error(t.interrupted)
    } else {
      const blob = await (await api.content(item.id)).blob()
      if (!await platform.recordSave(item.id, retry)) return
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = safeName(item.name)
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    }
  }

  return <section className="panel">
    <div className="section-heading"><h2>{title}</h2>
      {inbox && platform.download && eligible.length > 0 && <button onClick={() => {
        void eligible.reduce((chain, item) => chain.then(() => act(item, () => start(item))), Promise.resolve())
      }}>{t.downloadAll}</button>}
    </div>
    {!page && <p role="status">{t.syncing}</p>}
    {page && !items.length && <p className="empty">{t.empty}</p>}
    <ul className="items">{items.map(item => {
      const state = states[item.id] ?? (saves.includes(item.id) ? 'started' : undefined)
      const active = item.available
      const busy = pending[item.id]
      return <li key={item.id}>
        <div className="item-heading"><strong><bdi>{item.name || (item.kind === 'text' ? t.text : t.file)}</bdi></strong><span className="status">{t[item.status]}</span></div>
        <small>{direction === 'outbox' ? t.receiver : t.sender} <bdi>{item.peerLabel}</bdi> · {filesize(item.bytes)} · <time dateTime={item.createdAt}>{dateTime(item.createdAt)}</time></small>
        {errors[item.id] && <p role="alert">{errors[item.id]}</p>}
        {state && item.status === 'ready' && <p role="status">{state === 'downloading' ? t.preparation : t[state]}</p>}
        <div className="actions">
          {inbox && active && (!state || state === 'interrupted') && <button className="primary" disabled={busy} onClick={() => void act(item, () => start(item))}>
            {item.kind === 'text' ? t.copy : state === 'interrupted' ? t.retry : t.download}
          </button>}
          {inbox && active && state === 'started' && <>
            <button className="primary" disabled={busy} onClick={() => void act(item, async () => {
              await api.receipt(item.id); await platform.clearSave(item.id)
            })}>{t.saved}</button>
            <button disabled={busy} onClick={() => void act(item, () => start(item, true))}>{t.retry}</button>
            <small>{t.confirmFile}</small>
          </>}
          {!['deleted', 'canceled', 'expired'].includes(item.status) && <button className="quiet" disabled={busy} onClick={() => {
            if (window.confirm(t.deleteConfirm)) void act(item, () => api.cancel(item.id))
          }}>{t.delete}</button>}
        </div>
      </li>
    })}</ul>
    {cursorError && <p role="alert">{cursorError}</p>}
    {cursor && <button onClick={async () => {
      setCursorError('')
      try {
        const next = await api.list(direction, cursor)
        setExtra(prev => ({ items: [...(prev?.items ?? []), ...next.items], cursor: next.cursor }))
      } catch (failure) { setCursorError(errorText(failure, t)) }
    }}>{t.more}</button>}
  </section>
}
