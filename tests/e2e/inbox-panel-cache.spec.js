import { expect, test } from '@playwright/test'
import { mockApi, other, relationId } from './fixtures'

const start = new Date('2026-12-03T06:30:00Z')

function headerButton(page, name) {
  return page.locator('.site-header').getByRole('button', { name, exact: true })
}

test('Home restores the unread Messages badge after refresh and clears a read inbox', async ({ page }, info) => {
  await mockApi(page)
  let unread = 1
  await page.route('**/user/chat/count', route =>
    route.fulfill({ json: { status: true, data: unread } }))
  const messages = headerButton(page, 'Messages')
  const badge = messages.locator('.header-badge')
  await page.goto('/home')
  await expect(badge).toHaveText('1')
  await page.reload()
  await expect(badge).toHaveText('1')
  await page.screenshot({ path: info.outputPath('home-unread-badge.png') })

  await messages.click()
  await expect(page.getByRole('heading', { name: 'All Messages' })).toBeVisible()
  unread = 0
  const count = page.waitForResponse('**/user/chat/count')
  await page.getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: 'Home', exact: true }).click()
  await count
  await expect(badge).toHaveCount(0)
  const reloadedCount = page.waitForResponse('**/user/chat/count')
  await page.reload()
  await reloadedCount
  await expect(badge).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('home-read-inbox.png') })
})

test('panel cache reuses rows while Notifications only marks read on an explicit open', async ({ page }, info) => {
  await mockApi(page)
  let unread = 5
  let release
  const pending = new Promise(resolve => { release = resolve })
  const reads = { notifications: 0, requests: 0 }
  await page.route('**/user/notifications/count', route =>
    route.fulfill({ json: { status: true, data: unread } }))
  await page.route('**/user/notifications?*', async route => {
    const attempt = ++reads.notifications
    if (attempt === 2) await pending
    unread = 0
    const fname = attempt === 1 ? 'Cached sender' : 'New sender'
    return route.fulfill({ json: { status: true, data: [{
      id: 'notice', type: 'like', user1: { fname }, connectionExists: true, createdAt: start.getTime(),
    }] } })
  })
  await page.route('**/user/connection-request?*', route => {
    reads.requests += 1
    return route.fulfill({ json: { status: true, data: [{ id: relationId, userId: other, fname: 'Pending member' }] } })
  })
  try {
    await page.clock.setFixedTime(start)
    await page.goto('/home')
    const notifications = headerButton(page, 'Notifications')
    const connections = headerButton(page, 'Connections')
    const badge = notifications.locator('.header-badge')
    await expect(badge).toHaveText('5')
    expect(reads).toEqual({ notifications: 0, requests: 0 })
    await notifications.click()
    await expect(page.getByText(/Cached sender liked/)).toBeVisible()
    await expect(badge).toHaveCount(0)
    await notifications.click()

    await connections.click()
    await expect(page.getByText(/Pending member sent/)).toBeVisible()
    await connections.click()
    await connections.click()
    await expect(page.getByText(/Pending member sent/)).toBeVisible()
    expect(reads.requests).toBe(1)
    await connections.click()

    unread = 3
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    expect(reads.notifications).toBe(1)
    await expect(badge).toHaveCount(0)
    await notifications.click()
    await expect.poll(() => reads.notifications).toBe(2)
    await expect(page.getByText(/Cached sender liked/)).toBeVisible()
    await page.screenshot({ path: info.outputPath('notifications-background-refresh.png') })
    release()
    await expect(page.getByText(/New sender liked/)).toBeVisible()
    await expect(badge).toHaveCount(0)
  } finally {
    release()
  }
})

test('inbox cache restores warm previews then refreshes stale rooms in the background', async ({ page }, info) => {
  await mockApi(page)
  let reads = 0
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/user/chat/room', async route => {
    const attempt = ++reads
    if (attempt > 1) await pending
    return route.fulfill({ json: { status: true, data: [{
      id: 'room', user: { id: other, fname: 'Inbox member' },
      lastMessage: attempt === 1 ? 'Cached inbox message' : 'Updated inbox message',
    }] } })
  })
  const home = () => page.getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: 'Home', exact: true }).click()
  try {
    await page.clock.setFixedTime(start)
    await page.goto('/chat')
    await expect(page.getByText('Cached inbox message', { exact: true })).toBeVisible()
    await home()
    await headerButton(page, 'Messages').click()
    await expect(page.getByText('Cached inbox message', { exact: true })).toBeVisible()
    expect(reads).toBe(1)
    await home()
    await page.clock.setFixedTime(new Date(start.getTime() + 16_000))
    await headerButton(page, 'Messages').click()
    await expect.poll(() => reads).toBe(2)
    await expect(page.getByText('Cached inbox message', { exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath('inbox-background-refresh.png') })
    release()
    await expect(page.getByText('Updated inbox message', { exact: true })).toBeVisible()
    expect(reads).toBe(2)
  } finally {
    release()
  }
})
