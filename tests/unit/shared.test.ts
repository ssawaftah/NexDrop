import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTransfer, defaults, safeName } from '../../packages/shared/src/index.ts'

test('sanitizes unsafe names and preserves Unicode', () => {
  assert.equal(safeName('COM1.txt'), '_COM1.txt')
  assert.equal(safeName('CON .txt'), '_CON .txt')
  assert.equal(safeName('../صور/ربيع\u202e.jpg\r\n'), '_صور_ربيع_.jpg__')
  assert.equal(safeName('صورة.jpg'), 'صورة.jpg')
  assert.equal(safeName('...'), 'download')
  assert.ok(!safeName('\ud800.txt').includes('\ud800'))
})

test('transfer schema enforces limits, integer lengths and strict fields', () => {
  const payload = { destinationDeviceId: crypto.randomUUID(), kind: 'file', name: 'file', mime: '', sizeBytes: defaults.file }
  assert.equal(createTransfer.parse(payload).deleteAfterReceipt, true)
  for (const sizeBytes of [0, -1, 1.5, defaults.file + 1]) {
    assert.equal(createTransfer.safeParse({ ...payload, sizeBytes }).success, false)
  }
  assert.equal(createTransfer.safeParse({ ...payload, ownerId: 'spoof' }).success, false)
})
