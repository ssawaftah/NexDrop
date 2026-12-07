import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, expect, test } from '@playwright/test'
import { startRuntime } from '../../scripts/runtime.mjs'

test('the owner phone scans Chrome and it signs in automatically after a popup reload', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'nexdrop-qr-'))
  const extension = resolve('apps/extension/dist')
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    ignoreDefaultArgs: ['--disable-extensions'],
    headless: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension, '--no-sandbox'],
  })
  let runtime
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 12000 })
    const extensionOrigin = 'chrome-extension://' + new URL(worker.url()).hostname
    const origin = 'http://localhost:8787'
    runtime = await startRuntime({ port: 8787, origin, extensions: extensionOrigin })
    const phone = context.pages()[0] ?? await context.newPage()
    await phone.setViewportSize({ width: 360, height: 780 })
    await phone.goto(origin)
    await phone.getByRole('button', { name: 'Set up the owner device' }).click()
    await phone.getByLabel('Device name').fill('Phone')
    await phone.getByLabel('Setup secret').fill(runtime.secret)
    await phone.getByRole('button', { name: 'Set up the owner device' }).click()
    await phone.getByRole('button', { name: 'Settings', exact: true }).click()

    const popup = await context.newPage()
    await popup.goto(extensionOrigin + '/popup.html')
    await popup.getByRole('button', { name: 'Show pairing QR code' }).click()
    const qr = popup.getByRole('img', { name: 'Chrome pairing QR code' })
    await expect(qr).toBeVisible()
    const image = await qr.getAttribute('src')
    await popup.reload()
    await expect(qr).toHaveAttribute('src', image)

    await phone.bringToFront()
    await phone.evaluate(qrImage => {
      // Mock the camera stream only. The application decodes the actual generated QR pixels.
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
        const source = new Image()
        source.src = qrImage
        await source.decode()
        const frame = document.createElement('canvas')
        frame.width = frame.height = 360
        const brush = frame.getContext('2d')
        brush.fillStyle = 'white'
        brush.fillRect(0, 0, 360, 360)
        brush.drawImage(source, 68, 68)
        const stream = frame.captureStream(10)
        const track = stream.getVideoTracks()[0]
        window.phoneCameraTrack = track
        track.requestFrame()
        return stream
      } })
    }, image)
    await phone.getByRole('button', { name: 'Scan Chrome QR code' }).click()
    await expect(phone.getByText('Chrome is paired.')).toBeVisible({ timeout: 15000 })
    await expect.poll(() => phone.evaluate(() => window.phoneCameraTrack.readyState)).toBe('ended')
    await expect(popup.getByRole('heading', { name: 'Inbox' })).toBeVisible({ timeout: 12000 })
    const member = await runtime.db.prepare("SELECT label FROM devices WHERE platform='chrome'").first()
    expect(member.label).toBe('Chrome')

    await phone.getByLabel('Scan a QR image').setInputFiles({
      name: 'pairing.png', mimeType: 'image/png', buffer: Buffer.from(image.split(',')[1], 'base64'),
    })
    await expect(phone.getByRole('alert')).toHaveText('This code has already been used.')
  } finally {
    await context.close()
    await runtime?.worker.dispose()
    await rm(profile, { recursive: true, force: true })
  }
})
