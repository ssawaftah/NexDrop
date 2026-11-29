import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, expect, test } from '@playwright/test'
import { startRuntime } from '../../scripts/runtime.mjs'

const origin = 'http://localhost:8787'

test('unpacked extension and phone viewport pair, exchange real files and reopen the offline shell', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'nexdrop-profile-'))
  const extension = resolve('apps/extension/dist')
  const downloads = join(profile, 'downloads')
  const args = ['--disable-extensions-except=' + extension, '--load-extension=' + extension, '--no-sandbox']
  const launch = () => chromium.launchPersistentContext(profile, {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    channel: 'chromium',
    headless: true, args, ignoreDefaultArgs: ['--disable-extensions'], downloadsPath: downloads, acceptDownloads: true,
  })
  let context = await launch()
  let runtime
  try {
    const service = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 12000 })
    const extensionOrigin = new URL(service.url()).origin === 'null'
      ? 'chrome-extension://' + new URL(service.url()).hostname : new URL(service.url()).origin
    runtime = await startRuntime({ port: 8787, origin, extensions: extensionOrigin })
    const phone = context.pages()[0] ?? await context.newPage()
    await phone.setViewportSize({ width: 360, height: 780 })
    await phone.goto(origin)
    await phone.getByRole('button', { name: 'Set up the owner device' }).click()
    await phone.getByLabel('Device name').fill('Phone')
    await phone.getByLabel('Setup secret').fill(runtime.secret)
    await phone.getByRole('button', { name: 'Set up the owner device' }).click()
    await phone.getByRole('button', { name: 'Settings' }).click()
    await phone.getByRole('button', { name: 'Create pairing link' }).click()
    await expect(phone.getByRole('img', { name: 'Pairing QR code' })).toBeVisible()

    const options = await context.newPage()
    await options.goto(extensionOrigin + '/options.html')
    await options.getByLabel('Device name').fill('Desktop')
    // The browser UI generates the QR. Use its matching invite via the visible copy control.
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
    await phone.bringToFront()
    await phone.getByRole('button', { name: 'Copy pairing link' }).click()
    const link = await phone.evaluate(() => navigator.clipboard.readText())
    expect(link).toMatch(/#invite=[a-f0-9]{64}$/)
    await options.getByLabel('Pairing link or code').fill(link)
    await options.getByRole('button', { name: 'Pair this device' }).click()
    const code = await options.locator('output').textContent()
    expect(code).toMatch(/^\d{6}$/)
    await phone.getByLabel('Enter the code shown on the new device').fill(code)
    await phone.getByRole('button', { name: 'Approve matching code' }).click()
    await options.getByRole('button', { name: 'Finish pairing' }).click()
    await expect(options.getByRole('heading', { name: 'Paired devices' })).toBeVisible()

    const popup = await context.newPage()
    await popup.setViewportSize({ width: 384, height: 600 })
    await popup.goto(extensionOrigin + '/popup.html')
    await expect(popup.getByRole('heading', { name: 'Inbox' })).toBeVisible()

    async function send(page, destination, name, bytes) {
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await page.getByLabel('Send to').selectOption({ label: destination })
      await page.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: bytes })
      await page.getByRole('button', { name: /Send files/ }).click()
      await expect(page.getByRole('status').filter({ hasText: 'Ready' })).toBeVisible()
    }

    const forward = Buffer.from('Exact phone to extension bytes\0'.repeat(32))
    await send(phone, 'Desktop', 'from-phone.bin', forward)
    await popup.getByRole('button', { name: 'Refresh' }).click()
    await popup.getByRole('button', { name: 'Download', exact: true }).click()
    await expect(popup.getByText('Received', { exact: true })).toBeVisible({ timeout: 20000 })
    const completed = await service.evaluate(async () => {
      const items = await chrome.downloads.search({ state: 'complete' })
      return items.map(item => item.filename)
    })
    expect(completed).toHaveLength(1)
    expect(await readFile(completed[0])).toEqual(forward)
    await popup.reload()
    await expect(popup.getByText('Received', { exact: true })).toBeVisible()
    expect(await service.evaluate(async () => (await chrome.downloads.search({ state: 'complete' })).length)).toBe(1)

    const reverse = Buffer.from('Exact extension to phone bytes\0'.repeat(32))
    await send(popup, 'Phone', 'from-desktop.bin', reverse)
    await phone.getByRole('button', { name: 'Inbox', exact: true }).click()
    const downloadEvent = phone.waitForEvent('download')
    await phone.getByRole('button', { name: 'Download', exact: true }).click()
    const download = await downloadEvent
    expect(download.suggestedFilename()).toBe('from-desktop.bin')
    expect(await readFile(await download.path())).toEqual(reverse)
    await expect(phone.getByText('Download started')).toBeVisible()
    await expect(phone.getByText('Received', { exact: true })).toHaveCount(0)
    await phone.getByRole('button', { name: 'Confirm I saved it' }).click()
    await expect(phone.getByText('Received', { exact: true })).toBeVisible()

    await options.getByLabel('Automatically download supported files').click()
    await expect.poll(() => service.evaluate(async () => (await chrome.storage.local.get('prefs')).prefs?.autoDownload)).toBe(true)
    const photo = await readFile('apps/web/public/icon-192.png')
    await send(phone, 'Desktop', 'test-image.png', photo)
    await popup.reload()
    await expect.poll(() => service.evaluate(async () => {
      const records = Object.values(await chrome.storage.local.get(null))
      return records.filter(record => record?.state === 'complete').length
    }), { timeout: 17000 }).toBe(2)
    const downloadedPhoto = await service.evaluate(async () => (await chrome.downloads.search({ state: 'complete' }))
      .sort((first, second) => second.id - first.id)[0]?.filename)
    expect(await readFile(downloadedPhoto)).toEqual(photo)

    await phone.getByRole('button', { name: 'Inbox', exact: true }).click()
    await phone.getByRole('button', { name: 'العربية' }).click()
    await expect(phone.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(phone.getByRole('heading', { name: 'الوارد' })).toBeVisible()
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await phone.evaluate(() => navigator.serviceWorker.ready)
    await expect.poll(() => phone.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
    await context.setOffline(true)
    await phone.reload()
    await expect(phone.getByText('أنت غير متصل. استعد الاتصال للمزامنة.')).toBeVisible()
    expect(await phone.evaluate(async () => (await (await caches.open('nexdrop-shell-v1')).keys()).every(request => !request.url.includes('/api/')))).toBe(true)

    await context.close()
    context = await launch()
    const restored = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 12000 })
    const reopened = await context.newPage()
    await reopened.goto(extensionOrigin + '/popup.html')
    await expect(reopened.getByText('test-image.png')).toBeVisible()
    await expect.poll(() => restored.evaluate(async () => ({
      complete: Object.values(await chrome.storage.local.get(null)).filter(record => record?.state === 'complete').length,
      alarm: Boolean(await chrome.alarms.get('nexdrop-inbox')),
    }))).toEqual({ complete: 2, alarm: true })
  } finally {
    await context.close()
    await runtime?.worker.dispose()
    await rm(profile, { recursive: true, force: true })
  }
})
