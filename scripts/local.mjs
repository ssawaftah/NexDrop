import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { startRuntime } from './runtime.mjs'

const folder = '.local'
const secretPath = folder + '/bootstrap-secret'
await mkdir(folder, { recursive: true, mode: 0o700 })
try {
  await writeFile(secretPath, randomBytes(32).toString('hex') + '\n', { flag: 'wx', mode: 0o600 })
} catch (error) {
  if (error.code !== 'EEXIST') throw error
}
const port = Number(process.env.NEXDROP_LOCAL_PORT ?? 8787)
const runtime = await startRuntime({
  port, persist: true, secret: (await readFile(secretPath, 'utf8')).trim(),
  extensions: process.env.NEXDROP_EXTENSION_ORIGINS,
})
console.log(`NexDrop local emulator at http://localhost:${port}. Setup secret is stored in ${secretPath}.`)
const timer = setInterval(() => {
  void runtime.worker.dispatchFetch(new URL('/cdn-cgi/local/scheduled', runtime.address)).catch(() => {
    console.error('Local cleanup request failed')
  })
}, 300000)
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
  clearInterval(timer)
  await runtime.worker.dispose()
})
