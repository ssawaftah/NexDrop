import { useState } from 'react'
import { defaults } from '../../../../packages/shared/src/index'
import type { CreateTransfer, Device, Policy } from '../../../../packages/shared/src/index'
import type { Api } from '../../../../packages/api-client/src/index'
import type { Copy } from '../i18n/copy'
import { errorText, filesize } from '../lib/format'

type Upload = { key: string; id?: string; blob: Blob; payload: CreateTransfer; controller?: AbortController; progress: number; state: 'reserved' | 'uploading' | 'ready' | 'failed' | 'canceled'; error?: string }

export function Send({ api, devices, policy, t, changed, desktop }: {
  api: Api; devices: Device[]; policy?: Policy; t: Copy; changed: () => void; desktop: boolean
}) {
  const [destination, setDestination] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [text, setText] = useState('')
  const [removeAfter, setRemoveAfter] = useState(true)
  const [jobs, setJobs] = useState<Upload[]>([])
  const [error, setError] = useState('')
  const maxFile = policy?.maxFileBytes ?? defaults.file
  const update = (key: string, patch: Partial<Upload>) => setJobs(items => items.map(item => item.key === key ? { ...item, ...patch } : item))

  function select(selection: FileList | null) {
    const selected = Array.from(selection ?? [])
    setError('')
    if (selected.length > defaults.batch || selected.some(file => file.size === 0 || file.size > maxFile)) {
      setError(t.invalidFiles)
      setFiles([])
    } else setFiles(selected)
  }

  async function run(job: Upload) {
    const controller = new AbortController()
    let id = job.id
    update(job.key, { state: 'uploading', controller, error: undefined, progress: 0 })
    try {
      if (!id) {
        const reserved = await api.reserve(job.payload, job.key)
        id = reserved.id
        update(job.key, { id })
      }
      controller.signal.throwIfAborted()
      await api.upload(id, job.blob, controller.signal, progress => update(job.key, { progress }))
      update(job.key, { state: 'ready', progress: 100 })
    } catch (failure) {
      if (controller.signal.aborted) {
        try {
          if (id) await api.cancel(id)
          update(job.key, { state: 'canceled' })
        } catch (cancelError) { update(job.key, { state: 'failed', error: errorText(cancelError, t) }) }
      } else update(job.key, { state: 'failed', error: errorText(failure, t) })
    } finally {
      update(job.key, { controller: undefined })
      changed()
    }
  }

  function enqueue(entries: { blob: Blob; name: string; kind: 'file' | 'text' }[]) {
    if (!destination || jobs.some(job => job.state === 'uploading')) return
    const batchId = crypto.randomUUID()
    const next: Upload[] = entries.map(({ blob, name, kind }) => ({
      blob, key: crypto.randomUUID(), progress: 0, state: 'reserved',
      payload: { destinationDeviceId: destination, batchId, kind, name: Array.from(name).slice(0, 120).join(''), mime: blob.type.split(';')[0], sizeBytes: blob.size, deleteAfterReceipt: removeAfter },
    }))
    setJobs(items => [...next, ...items.filter(job => job.state !== 'ready' && job.state !== 'canceled')])
    void Promise.all(next.map(run))
  }

  const busy = jobs.some(job => job.state === 'uploading')
  const byteCount = new TextEncoder().encode(text).length
  return <section className="panel">
    <h2>{t.send}</h2>
    <label>{t.destination}<select required value={destination} onChange={e => setDestination(e.target.value)}>
      <option value="">{t.choose}</option>{devices.map(device => <option key={device.id} value={device.id}>{device.label}</option>)}
    </select></label>
    <label className="check"><input type="checkbox" checked={removeAfter} onChange={e => setRemoveAfter(e.target.checked)} />{t.removeAfter}</label>
    <form onSubmit={e => { e.preventDefault(); enqueue(files.map(file => ({ blob: file, name: file.name, kind: 'file' }))); setFiles([]); e.currentTarget.reset() }}>
      <label className="picker" onDragOver={desktop ? e => e.preventDefault() : undefined} onDrop={desktop ? e => { e.preventDefault(); select(e.dataTransfer.files) } : undefined}>
        {desktop ? t.drop : t.chooseFiles}<input type="file" multiple onChange={e => select(e.target.files)} />
      </label>
      <small>{t.max} {filesize(maxFile)} / {t.file}</small>
      {files.length > 0 && <ul>{files.map((file, i) => <li key={i}><bdi>{file.name}</bdi> <small>{filesize(file.size)}</small></li>)}</ul>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!destination || !files.length || busy}>{t.sendFiles} {files.length || ''}</button>
    </form>
    <form onSubmit={e => { e.preventDefault(); enqueue([{ blob: new Blob([text], { type: 'text/plain' }), name: t.text, kind: 'text' }]); setText('') }}>
      <label>{t.text}<textarea rows={3} value={text} onChange={e => setText(e.target.value)} /></label>
      <small dir="ltr">{filesize(byteCount)} / 16 KiB</small>
      {byteCount > defaults.text && <p role="alert">{t.textLimit}</p>}
      <button disabled={!destination || !byteCount || byteCount > Math.min(defaults.text, maxFile) || busy}>{t.sendText}</button>
    </form>
    {jobs.length > 0 && <ul className="items">{jobs.map(job => <li key={job.key}>
      <bdi>{job.payload.name}</bdi>
      <span role="status">{t[job.state]} {job.error}</span>
      {job.state === 'uploading' && <>
        <progress max={100} value={job.progress} aria-label={t.uploading} />
        <button onClick={() => job.controller?.abort()}>{t.cancel}</button>
      </>}
      {job.state === 'failed' && <button disabled={busy} onClick={() => void run(job)}>{t.retry}</button>}
    </li>)}</ul>}
  </section>
}
