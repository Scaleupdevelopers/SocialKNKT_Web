import { expect, test } from '@playwright/test'
import { mockApi, other } from './fixtures'

const firstToken = 'synthetic-test-token'
const secondToken = 'second-test-token'
const countPath = /\/api\/v1\/user\/(connection-request|notifications)\/count$/

function gate() {
  let release
  const pending = new Promise(resolve => { release = resolve })
  return { pending, release }
}

function badge(page, label) {
  return page.locator('.site-header').getByRole('button', { name: label, exact: true }).locator('.header-badge')
}

async function navigate(page, label, pathname) {
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: label, exact: true }).click()
  await expect(page).toHaveURL(pathname)
  await expect(page.locator('.site-header').getByRole('button', { name: 'Connections', exact: true })).toBeVisible()
}

test('header counts share pending and fresh requests across routes', async ({ page }, info) => {
  await mockApi(page)
  const initial = gate()
  const requests = []
  await page.route(countPath, async route => {
    const kind = new URL(route.request().url()).pathname.match(countPath)[1]
    requests.push(kind)
    await initial.pending
    return route.fulfill({ json: { status: true, data: kind === 'notifications' ? 7 : 4 } })
  })

  try {
    const start = new Date('2026-12-03T06:30:00Z')
    await page.clock.setFixedTime(start)
    await page.goto('/home')
    await expect.poll(() => requests.length).toBeGreaterThanOrEqual(2)
    await navigate(page, 'Flicks', '/flicks')
    await navigate(page, 'KNKT(n)', '/knkt')
    initial.release()
    await expect(badge(page, 'Notifications')).toHaveText('7')
    await expect(badge(page, 'Connections')).toHaveText('4')
    await page.screenshot({ path: info.outputPath('header-counts.png') })
    await navigate(page, 'Home', '/home')
    await expect(badge(page, 'Notifications')).toHaveText('7')
    expect(requests.slice().sort()).toEqual(['connection-request', 'notifications'])

    await page.clock.setFixedTime(new Date(start.getTime() + 16_000))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect.poll(() => requests.length).toBe(4)
    await expect(badge(page, 'Connections')).toHaveText('4')
  } finally {
    initial.release()
  }
})

test('header counts clear on account switch and ignore late responses', async ({ page }) => {
  await mockApi(page)
  const delayedOld = gate()
  const delayedNew = gate()
  const sibling = await page.context().newPage()
  await sibling.route('**/account-switch-fixture', route => route.fulfill({
    contentType: 'text/html', body: '<title>Account switch fixture</title>',
  }))
  await page.route('**/user/profile/get-my-profile', route =>
    route.request().headers().authorization === `Bearer ${secondToken}`
      ? route.fulfill({ json: { status: true, data: { id: other, fname: 'Second', lname: 'Member' } } })
      : route.fallback())
  const requests = { first: [], second: [] }
  await page.route(countPath, async route => {
    const kind = new URL(route.request().url()).pathname.match(countPath)[1]
    const second = route.request().headers().authorization === `Bearer ${secondToken}`
    const log = second ? requests.second : requests.first
    log.push(kind)
    if (second) await delayedNew.pending
    else if (log.length > 2) await delayedOld.pending
    const data = second ? { notifications: 2, 'connection-request': 3 }
      : { notifications: 7, 'connection-request': 4 }
    return route.fulfill({ json: { status: true, data: data[kind] } })
  })

  try {
    await page.goto('/home')
    await expect(badge(page, 'Notifications')).toHaveText('7')
    await expect(badge(page, 'Connections')).toHaveText('4')
    await page.evaluate(() => window.dispatchEvent(new Event('connections-change')))
    await expect.poll(() => requests.first.length).toBeGreaterThanOrEqual(4)
    await sibling.goto(new URL('/account-switch-fixture', page.url()).href)
    await sibling.evaluate(({ id, token }) => {
      localStorage.setItem('socialknkt_auth', JSON.stringify({ user: { id }, token }))
    }, { id: other, token: secondToken })
    await expect.poll(() => requests.second.length).toBe(2)
    await expect(badge(page, 'Notifications')).toHaveCount(0)
    await expect(badge(page, 'Connections')).toHaveCount(0)

    delayedNew.release()
    await expect(badge(page, 'Notifications')).toHaveText('2')
    await expect(badge(page, 'Connections')).toHaveText('3')
    delayedOld.release()
    await navigate(page, 'Flicks', '/flicks')
    await expect(badge(page, 'Notifications')).toHaveText('2')
    await expect(badge(page, 'Connections')).toHaveText('3')
    expect(requests.second.slice().sort()).toEqual(['connection-request', 'notifications'])

    await page.evaluate(token => window.dispatchEvent(new CustomEvent('notifications-read', { detail: { token } })), firstToken)
    await expect(badge(page, 'Notifications')).toHaveText('2')
    await page.evaluate(token => window.dispatchEvent(new CustomEvent('notifications-read', { detail: { token } })), secondToken)
    await expect(badge(page, 'Notifications')).toHaveCount(0)
    await expect(badge(page, 'Connections')).toHaveText('3')
  } finally {
    delayedOld.release()
    delayedNew.release()
    await sibling.close()
  }
})

test('header count changes supersede the first pending response', async ({ page }) => {
  await mockApi(page)
  const initial = gate()
  const beforeRead = gate()
  const calls = { notifications: 0, 'connection-request': 0 }
  await page.route(countPath, async route => {
    const kind = new URL(route.request().url()).pathname.match(countPath)[1]
    const attempt = ++calls[kind]
    if (attempt === 1) await initial.pending
    if (kind === 'notifications' && attempt === 3) await beforeRead.pending
    return route.fulfill({ json: { status: true, data: attempt === 2 ? 2 : 8 } })
  })

  try {
    await page.goto('/home')
    await expect.poll(() => calls).toEqual({ notifications: 1, 'connection-request': 1 })
    await page.evaluate(() => window.dispatchEvent(new Event('connections-change')))
    await expect(badge(page, 'Connections')).toHaveText('2')
    await expect(badge(page, 'Notifications')).toHaveText('2')
    initial.release()
    await navigate(page, 'Flicks', '/flicks')
    await expect(badge(page, 'Connections')).toHaveText('2')
    await expect(badge(page, 'Notifications')).toHaveText('2')
    expect(calls).toEqual({ notifications: 2, 'connection-request': 2 })

    await page.evaluate(() => window.dispatchEvent(new Event('connections-change')))
    await expect.poll(() => calls.notifications).toBe(3)
    await page.locator('.site-header').getByRole('button', { name: 'Notifications', exact: true }).click()
    await expect(badge(page, 'Notifications')).toHaveCount(0)
    const lateCount = page.waitForResponse(response => response.url().endsWith('/user/notifications/count'))
    beforeRead.release()
    await lateCount
    await navigate(page, 'Home', '/home')
    await expect(badge(page, 'Notifications')).toHaveCount(0)
    await expect(badge(page, 'Connections')).toHaveText('8')
  } finally {
    initial.release()
    beforeRead.release()
  }
})
