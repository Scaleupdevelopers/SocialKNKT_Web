import { expect, test } from '@playwright/test'
import { mockApi, other } from './fixtures'

const start = new Date('2026-12-03T06:30:00Z')
const homeUrl = '**/user/post?*'
const flicksUrl = '**/user/flick?*'

function gate() {
  let release
  const pending = new Promise(resolve => { release = resolve })
  return { pending, release }
}

async function navigate(page, label, pathname) {
  await page.getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: label, exact: true }).click()
  await expect(page).toHaveURL(pathname)
}

function feedRow(description, flick = false) {
  return {
    id: flick ? 'fixture-flick' : 'fixture-post',
    userId: other,
    fname: 'Sample',
    description,
    createdAt: start.getTime(),
    mediaType: flick ? 'flicks' : 'text',
  }
}

test('feed cache shares pending and fresh requests and revalidates stale results in the background', async ({ page }, info) => {
  await mockApi(page)
  const initialFlicks = gate()
  const refreshingFlicks = gate()
  const refreshingHome = gate()
  const calls = { home: 0, flicks: 0 }
  await page.route(homeUrl, async route => {
    const attempt = ++calls.home
    if (attempt > 1) await refreshingHome.pending
    return route.fulfill({ json: { status: true, data: [feedRow(attempt === 1 ? 'Cached post' : 'Updated post')] } })
  })
  await page.route(flicksUrl, async route => {
    const attempt = ++calls.flicks
    await (attempt === 1 ? initialFlicks.pending : refreshingFlicks.pending)
    return route.fulfill({ json: { status: true, data: [feedRow(attempt === 1 ? 'Cached flick' : 'Updated flick', true)] } })
  })

  try {
    await page.clock.setFixedTime(start)
    await page.goto('/home')
    await expect(page.getByRole('region', { name: 'Home feed' })).toBeVisible()
    await expect.poll(() => calls.flicks).toBeGreaterThanOrEqual(1)

    await navigate(page, 'Flicks', '/flicks')
    await expect(page.getByRole('region', { name: 'Flicks feed' })).toBeVisible()
    await page.screenshot({ path: info.outputPath('pending-flicks.png') })
    expect(calls).toEqual({ home: 1, flicks: 1 })
    initialFlicks.release()
    await expect(page.getByText('Cached flick', { exact: true })).toBeVisible()

    await navigate(page, 'Home', '/home')
    await expect(page.getByText('Cached post', { exact: true })).toBeVisible()
    await navigate(page, 'Flicks', '/flicks')
    await expect(page.getByText('Cached flick', { exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath('warm-flicks.png') })
    expect(calls).toEqual({ home: 1, flicks: 1 })

    await navigate(page, 'Home', '/home')
    await page.clock.setFixedTime(new Date(start.getTime() + 31_000))
    await navigate(page, 'Flicks', '/flicks')
    await expect.poll(() => calls.flicks).toBe(2)
    await expect(page.getByText('Cached flick', { exact: true })).toBeVisible()
    refreshingFlicks.release()
    await expect(page.getByText('Updated flick', { exact: true })).toBeVisible()
    await navigate(page, 'Home', '/home')
    await expect.poll(() => calls.home).toBe(2)
    await expect(page.getByText('Cached post', { exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath('home-background-refresh.png') })
    refreshingHome.release()
    await expect(page.getByText('Updated post', { exact: true })).toBeVisible()
    expect(calls).toEqual({ home: 2, flicks: 2 })
  } finally {
    initialFlicks.release()
    refreshingFlicks.release()
    refreshingHome.release()
  }
})

test('feed cache clears across account changes and ignores a late previous-session refresh', async ({ page }) => {
  await mockApi(page)
  const sibling = await page.context().newPage()
  const oldRefresh = gate()
  const newHome = gate()
  const newFlicks = gate()
  const calls = { home: 0, flicks: 0 }
  const token = 'second-feed-test-token'
  await sibling.route('**/feed-switch-fixture', route => route.fulfill({
    contentType: 'text/html', body: '<title>Feed switch fixture</title>',
  }))
  for (const [url, kind, newRead] of [[homeUrl, 'home', newHome], [flicksUrl, 'flicks', newFlicks]]) {
    await page.route(url, async route => {
      const second = route.request().headers().authorization === `Bearer ${token}`
      const refresh = !second && ++calls[kind] > 1
      if (second) await newRead.pending
      if (refresh) await oldRefresh.pending
      const name = second ? 'New account' : refresh ? 'Late old account' : 'Old account'
      return route.fulfill({ json: { status: true, data: [feedRow(`${name} ${kind}`, kind === 'flicks')] } })
    })
  }

  try {
    await page.clock.setFixedTime(start)
    await page.goto('/home')
    await expect(page.getByText('Old account home', { exact: true })).toBeVisible()
    await navigate(page, 'Flicks', '/flicks')
    await expect(page.getByText('Old account flicks', { exact: true })).toBeVisible()
    await page.clock.setFixedTime(new Date(start.getTime() + 31_000))
    await navigate(page, 'Home', '/home')
    await expect.poll(() => calls).toEqual({ home: 2, flicks: 2 })
    await sibling.goto(new URL('/feed-switch-fixture', page.url()).href)
    await sibling.evaluate(({ id, token }) => {
      localStorage.setItem('socialknkt_auth', JSON.stringify({ user: { id }, token }))
    }, { id: other, token })

    await expect(page.getByText('Old account home', { exact: true })).toHaveCount(0)
    oldRefresh.release()
    newHome.release()
    await expect(page.getByText('New account home', { exact: true })).toBeVisible()
    await expect(page.getByText('Late old account home', { exact: true })).toHaveCount(0)
    await navigate(page, 'Flicks', '/flicks')
    await expect(page.getByText('Old account flicks', { exact: true })).toHaveCount(0)
    newFlicks.release()
    await expect(page.getByText('New account flicks', { exact: true })).toBeVisible()
    await expect(page.getByText('Late old account flicks', { exact: true })).toHaveCount(0)
  } finally {
    oldRefresh.release()
    newHome.release()
    newFlicks.release()
    await sibling.close()
  }
})

test('feed cache clears cached results immediately when feed access changes', async ({ page }) => {
  await mockApi(page)
  const refresh = gate()
  let hasAccess = true
  const calls = { home: 0, flicks: 0 }
  for (const [url, kind] of [[homeUrl, 'home'], [flicksUrl, 'flicks']]) {
    await page.route(url, async route => {
      calls[kind] += 1
      if (!hasAccess) await refresh.pending
      const data = hasAccess ? [feedRow(`Restricted ${kind}`, kind === 'flicks')] : []
      return route.fulfill({ json: { status: true, data } })
    })
  }

  try {
    await page.clock.setFixedTime(start)
    await page.goto('/home')
    await expect(page.getByText('Restricted home', { exact: true })).toBeVisible()
    await navigate(page, 'Flicks', '/flicks')
    await expect(page.getByText('Restricted flicks', { exact: true })).toBeVisible()
    hasAccess = false
    await page.evaluate(() => window.dispatchEvent(new Event('connections-change')))
    await expect(page.getByText('Restricted flicks', { exact: true })).toHaveCount(0)
    await navigate(page, 'Home', '/home')
    await expect(page.getByText('Restricted home', { exact: true })).toHaveCount(0)
    await expect.poll(() => calls).toEqual({ home: 2, flicks: 2 })
    refresh.release()
    await expect(page.getByRole('heading', { name: 'Explore and Connect' })).toBeVisible()
  } finally {
    refresh.release()
  }
})
