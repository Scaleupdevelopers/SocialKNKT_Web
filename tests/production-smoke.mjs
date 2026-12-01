import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  await page.goto(origin)
  await page.getByRole('button', { name: 'Login', exact: true }).waitFor()
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.httpServer.close()
}
