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

test('Home loads past 10 and 20 posts, including after a cached return', async ({ page }, info) => {
  await mockApi(page)
  await page.clock.setFixedTime(start)
  const posts = Array.from({ length: 28 }, (_, index) => ({
    ...feedRow(`Home post ${index + 1}`), id: `home-post-${index + 1}`,
  }))
  const pages = []
  await page.route(homeUrl, route => {
    const params = new URL(route.request().url()).searchParams
    const pageNumber = Number(params.get('page'))
    const limit = Number(params.get('limit'))
    pages.push(pageNumber)
    const offset = pageNumber * limit
    return route.fulfill({ json: { status: true, data: posts.slice(offset, offset + limit) } })
  })

  await page.goto('/home')
  const feed = page.getByRole('region', { name: 'Home feed' })
  const cards = feed.locator('.feed-post:not(.feed-post-skeleton)')
  const scrollNearEnd = () => feed.evaluate(element => {
    element.scrollTop = element.scrollHeight - element.clientHeight - 100
  })

  await expect(cards).toHaveCount(10)
  expect(pages).toEqual([0])
  await scrollNearEnd()
  await feed.screenshot({ path: info.outputPath('home-near-end-of-first-page.png') })
  await expect(cards).toHaveCount(20)

  await navigate(page, 'Flicks', '/flicks')
  await expect(page.getByRole('region', { name: 'Flicks feed' })).toBeVisible()
  await navigate(page, 'Home', '/home')
  await expect(cards).toHaveCount(20)
  expect(pages).toEqual([0, 1])

  await scrollNearEnd()
  await expect(cards).toHaveCount(28)
  await expect(cards.last()).toContainText('Home post 28')
  await expect(feed.getByText('Home post 1', { exact: true })).toBeAttached()
  await expect(feed.locator('[data-pagination-sentinel="Home feed pagination"]')).toHaveCount(0)
  await cards.last().scrollIntoViewIfNeeded()
  await feed.screenshot({ path: info.outputPath('home-after-third-page.png') })
  expect(pages).toEqual([0, 1, 2])
})

test('Home keeps loaded posts and resumes pagination after returning to the tab', async ({ page }) => {
  await mockApi(page)
  const posts = Array.from({ length: 28 }, (_, index) => ({
    ...feedRow(`Home post ${index + 1}`), id: `home-post-${index + 1}`,
  }))
  let unavailable = true
  let thirdPageAttempts = 0
  await page.route(homeUrl, route => {
    const params = new URL(route.request().url()).searchParams
    const pageNumber = Number(params.get('page'))
    if (pageNumber === 2) {
      thirdPageAttempts++
      if (unavailable) return route.fulfill({ status: 503, json: { status: false } })
    }
    const limit = Number(params.get('limit'))
    return route.fulfill({ json: { status: true, data: posts.slice(pageNumber * limit, (pageNumber + 1) * limit) } })
  })

  await page.goto('/home')
  const home = page.getByRole('region', { name: 'Home feed' })
  const cards = home.locator('.feed-post:not(.feed-post-skeleton)')
  const scrollNearEnd = () => home.evaluate(element => {
    element.scrollTop = element.scrollHeight - element.clientHeight - 100
  })
  await expect(cards).toHaveCount(10)
  await scrollNearEnd()
  await expect(cards).toHaveCount(20)
  await scrollNearEnd()
  await expect(home.getByText('Unable to load the Home feed.', { exact: true })).toBeAttached()
  expect(thirdPageAttempts).toBe(2)
  await expect(cards).toHaveCount(20)
  await expect(home.getByRole('button', { name: /^(?:try again|retry)$/i })).toHaveCount(0)

  unavailable = false
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect(home.getByText('Unable to load the Home feed.', { exact: true })).toHaveCount(0)
  await scrollNearEnd()
  await expect(cards).toHaveCount(28)
})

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

test('Home and Flicks share immediate likes and send every tap in order', async ({ page }, info) => {
  await mockApi(page)
  const firstWrite = gate()
  const flickRead = gate()
  const id = '444444444444444444444444'
  const writes = []
  for (const [url, isFlick] of [[homeUrl, false], [flicksUrl, true]]) {
    await page.route(url, async route => {
      if (isFlick) await flickRead.pending
      return route.fulfill({ json: { status: true, data: [
        { ...feedRow('Shared post', isFlick), id, likeCount: isFlick ? 8 : 5 },
      ] } })
    })
  }
  await page.route('**/user/post/like', async route => {
    writes.push(route.request().postDataJSON())
    if (writes.length === 1) await firstWrite.pending
    return route.fulfill({ json: { status: true } })
  })
  try {
    await page.goto('/home')
    const home = page.getByRole('region', { name: 'Home feed' })
    const like = home.getByRole('button', { name: '5 Like', exact: true })
    const unlike = home.getByRole('button', { name: '6 Like', exact: true })
    await like.screenshot({ path: info.outputPath('home-before-like.png') })
    await like.click()
    await unlike.screenshot({ path: info.outputPath('home-liked-while-request-pending.png') })
    await unlike.click()
    await expect(home.getByRole('button', { name: '5 Like', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => writes).toEqual([{ postId: id, likeStatus: true }])

    await navigate(page, 'Flicks', '/flicks')
    flickRead.release()
    const flick = page.getByRole('region', { name: 'Flicks feed' })
    await flick.getByRole('button', { name: 'Like', exact: true }).click()
    const likedFlick = flick.getByRole('button', { name: 'Unlike', exact: true })
    await expect(likedFlick).toHaveText('9')
    await likedFlick.screenshot({ path: info.outputPath('flick-liked-while-request-pending.png') })
    await navigate(page, 'Home', '/home')
    await expect(home.getByRole('button', { name: '6 Like', exact: true })).toHaveAttribute('aria-pressed', 'true')
    expect(writes).toHaveLength(1)

    const finalWrite = page.waitForResponse(response => response.url().endsWith('/user/post/like') && writes.length === 3)
    firstWrite.release()
    await finalWrite
    expect(writes).toEqual([true, false, true].map(likeStatus => ({ postId: id, likeStatus })))
    await expect(home.getByRole('button', { name: '6 Like', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await navigate(page, 'Flicks', '/flicks')
    await expect(flick.getByRole('button', { name: 'Unlike', exact: true })).toHaveText('9')
  } finally {
    firstWrite.release()
    flickRead.release()
  }
})

test('feed cache clears across account changes and ignores a late previous-session refresh', async ({ page }) => {
  await mockApi(page)
  const sibling = await page.context().newPage()
  const oldRefresh = gate()
  const newHome = gate()
  const newFlicks = gate()
  const oldLike = gate()
  const likeWrites = []
  const calls = { home: 0, flicks: 0 }
  const token = 'second-feed-test-token'
  await page.route('**/user/post/like', async route => {
    const second = route.request().headers().authorization === `Bearer ${token}`
    likeWrites.push({ second, liked: route.request().postDataJSON().likeStatus })
    if (!second) await oldLike.pending
    return route.fulfill({ json: { status: true } })
  })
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
    const home = page.getByRole('region', { name: 'Home feed' })
    const like = home.getByRole('button', { name: '0 Like', exact: true })
    const unlike = home.getByRole('button', { name: '1 Like', exact: true })
    await like.click()
    await unlike.click()
    await like.click()
    await expect.poll(() => likeWrites).toEqual([{ second: false, liked: true }])
    await sibling.goto(new URL('/feed-switch-fixture', page.url()).href)
    await sibling.evaluate(({ id, token }) => {
      localStorage.setItem('socialknkt_auth', JSON.stringify({ user: { id }, token }))
    }, { id: other, token })

    await expect(page.getByText('Old account home', { exact: true })).toHaveCount(0)
    oldRefresh.release()
    newHome.release()
    await expect(page.getByText('New account home', { exact: true })).toBeVisible()
    await expect(page.getByText('Late old account home', { exact: true })).toHaveCount(0)
    await expect(like).toHaveAttribute('aria-pressed', 'false')
    const oldResponse = page.waitForResponse(response => response.url().endsWith('/user/post/like') &&
      response.request().headers().authorization !== `Bearer ${token}`)
    oldLike.release()
    await oldResponse
    await like.click()
    await expect.poll(() => likeWrites).toEqual([{ second: false, liked: true }, { second: true, liked: true }])
    await navigate(page, 'Flicks', '/flicks')
    await expect(page.getByText('Old account flicks', { exact: true })).toHaveCount(0)
    newFlicks.release()
    await expect(page.getByText('New account flicks', { exact: true })).toBeVisible()
    await expect(page.getByText('Late old account flicks', { exact: true })).toHaveCount(0)
  } finally {
    oldRefresh.release()
    newHome.release()
    newFlicks.release()
    oldLike.release()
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
