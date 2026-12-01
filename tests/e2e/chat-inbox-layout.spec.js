import { test, expect } from '@playwright/test'
import { mockApi, other } from './fixtures'

test('inbox keeps name and time together with a compact preview and unread marker', async ({ page }, info) => {
  await mockApi(page)
  const message = 'A long preview that should remain on a single line without pushing the unread marker or timestamp outside the inbox. '.repeat(3)
  await page.route(/\/user\/chat\/room(?:\?|$)/, route => route.fulfill({ json: {
    status: true,
    data: [{ id: 'layout-room', user: { id: other, fname: 'Alexandria'.repeat(8), lname: 'Member' },
      lastMessage: message, lastMessageTime: 1700000000000, unread: true }],
  } }))
  await page.goto('/chat')
  const row = page.locator('.chat-room').first()
  await expect(row.locator('.chat-unread')).toHaveText('Unread')
  await expect(row.locator('time')).not.toBeEmpty()
  await expect(row.locator('.chat-room-message')).toHaveText(message.trim())
  const geometry = await row.evaluate(element => {
    const name = element.querySelector('strong').getBoundingClientRect()
    const time = element.querySelector('time').getBoundingClientRect()
    const preview = element.querySelector('.chat-room-message')
    const unread = element.querySelector('.chat-unread').getBoundingClientRect()
    const bounds = element.getBoundingClientRect()
    return {
      aligned: Math.abs(name.top - time.top) < 1,
      separated: name.right <= time.left,
      contained: time.right <= bounds.right && unread.right <= bounds.right,
      truncated: preview.scrollWidth > preview.clientWidth,
      ellipsis: getComputedStyle(preview).textOverflow,
      previewHeight: preview.getBoundingClientRect().height,
      height: bounds.height,
      overflow: document.documentElement.scrollWidth > innerWidth,
    }
  })
  expect(geometry).toMatchObject({ aligned: true, separated: true, contained: true,
    truncated: true, ellipsis: 'ellipsis', previewHeight: 16, overflow: false })
  expect(geometry.height).toBeLessThanOrEqual(90)
  await page.screenshot({ path: info.outputPath('chat-inbox-layout.png'), fullPage: true })
})
