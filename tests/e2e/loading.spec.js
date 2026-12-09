import { test, expect } from '@playwright/test'
import { mockApi, me, other, postId } from './fixtures'

test('Connections opens the cross menu after a slow response even after repeat taps', async ({ page }, info) => {
  await mockApi(page)
  const profileRequests = []
  await page.route('**/api/v1/user/profile/get-other-user-profile', route => {
    profileRequests.push(route)
  })
  await page.goto('/connections')
  const manage = page.getByRole('button', { name: /Manage connection with Sample Member/ })
  const pressManage = () => info.project.name === 'mobile' ? manage.tap() : manage.click()
  await pressManage()
  await expect.poll(() => profileRequests.length).toBe(1)
  await page.screenshot({ path: info.outputPath('connection-menu-request-pending.png'), fullPage: true })
  const loader = page.getByRole('status').filter({ hasText: 'Loading connection…' })
  await expect(loader).toBeVisible()
  await expect(loader.locator('.connection-menu-spinner')).toBeVisible()
  const loadingBox = await loader.boundingBox()
  const buttonBox = await manage.boundingBox()
  expect(loadingBox.y).toBeGreaterThan(buttonBox.y + buttonBox.height)
  await expect(manage).toHaveAttribute('aria-expanded', 'true')
  await expect(manage).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByRole('menu', { name: 'Manage Connection' })).toHaveCount(0)
  await pressManage()
  await expect(manage).toHaveAttribute('aria-busy', 'true')
  expect(profileRequests).toHaveLength(1)
  await profileRequests.shift().fallback()
  const menu = page.getByRole('menu', { name: 'Manage Connection' })
  await expect(menu.getByRole('menuitem')).toHaveText(['Remove Personal', 'Add Professional'])
  const menuBox = await menu.boundingBox()
  expect(menuBox.x).toBeCloseTo(loadingBox.x)
  expect(menuBox.y).toBeCloseTo(loadingBox.y)
  await expect(manage).toHaveAttribute('aria-expanded', 'true')
  await expect(manage).toHaveAttribute('aria-busy', 'false')
  await expect(loader).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('connection-menu-open.png'), fullPage: true })
  await pressManage()
  await expect(manage).toHaveAttribute('aria-expanded', 'false')
})

test('Connections keeps rows steady on refresh and closes a failed menu', async ({ page }, info) => {
  await mockApi(page)
  let refresh
  let holdRefresh = false
  let failMenu = true
  await page.route('**/api/v1/user/profile/connections?*', route => {
    if (!holdRefresh) return route.fallback()
    refresh = route
  })
  await page.route('**/api/v1/user/profile/get-other-user-profile', route => failMenu
    ? route.fulfill({ status: 503, json: { status: false, message: 'Synthetic outage' } })
    : route.fallback())

  await page.goto('/connections')
  const row = page.locator('.connection-row').filter({ hasText: 'Sample Member' })
  await expect(row).toBeVisible()
  holdRefresh = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(() => Boolean(refresh)).toBe(true)
  await page.screenshot({ path: info.outputPath('connections-refresh.png'), fullPage: true })
  await expect(page.getByRole('status', { name: 'Loading connections…' })).toHaveCount(0)
  await expect(row).toBeVisible()
  holdRefresh = false
  await refresh.fallback()

  const manage = row.getByRole('button', { name: /Manage connection with Sample Member/ })
  const failedProfile = page.waitForResponse(response => response.url().endsWith('/profile/get-other-user-profile') && response.status() === 503)
  await manage.click()
  await failedProfile
  await expect(page.getByText('Unable to open connection options.', { exact: true })).toBeVisible()
  await expect(manage).toHaveAttribute('aria-expanded', 'false')
  await page.screenshot({ path: info.outputPath('connections-menu-failure.png'), fullPage: true })
  await expect(row.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0)
  await expect(row).toBeVisible()

  failMenu = false
  await manage.click()
  await expect(row.getByRole('menu', { name: 'Manage Connection' })).toBeVisible()
  await expect(row.getByRole('menuitem', { name: 'Remove Personal' })).toBeVisible()
})

test('Connections and Home omit inline retry cards when feeds fail', async ({ page }, info) => {
  await mockApi(page)
  const failedPaths = ['/api/v1/user/profile/connections', '/api/v1/user/post', '/api/v1/user/flick']
  let unavailable = true
  await page.route(url => failedPaths.includes(url.pathname), route => unavailable
    ? route.fulfill({ status: 503, json: { status: false, message: 'Synthetic outage' } })
    : route.fallback())

  await page.goto('/connections')
  await expect(page.getByRole('heading', { name: 'Connections' })).toBeVisible()
  await expect(page.getByText('Unable to load connections.', { exact: true })).toBeAttached()
  await page.screenshot({ path: info.outputPath('connections-outage.png'), fullPage: true })
  await expect.soft(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0, { timeout: 1000 })

  await page.goto('/home')
  const home = page.getByRole('region', { name: 'Home feed' })
  await expect(home).toBeVisible()
  await expect(home.getByText('Unable to load the Home feed.', { exact: true })).toBeAttached()
  await page.screenshot({ path: info.outputPath('home-outage.png'), fullPage: true })
  await expect.soft(home.getByRole('button', { name: /^(?:try again|retry)$/i })).toHaveCount(0, { timeout: 1000 })

  unavailable = false
  await page.reload()
  await expect(home.getByRole('heading', { name: 'Explore and Connect' })).toBeVisible()
  await page.goto('/connections')
  await expect(page.getByText('Sample Member', { exact: true })).toBeVisible()
})

async function deferredPage(page, endpoint, rows) {
  const pending = []
  await page.route(`**/${endpoint}?*`, async (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page'))
    if (number > 0) pending.push(route)
    else
      await route.fulfill({
        json: { status: true, data: rows, totalCount: rows.length + 1 },
      })
  })
  return async (data = []) => {
    await expect.poll(() => pending.length).toBeGreaterThan(0)
    await Promise.all(
      pending.splice(0).map((route) =>
        route.fulfill({
          json: { status: true, data, totalCount: rows.length + data.length },
        }),
      ),
    )
  }
}

async function visibleShimmer(loading) {
  await expect(loading.page().getByRole('button', { name: /^Load (more|older)/i })).toHaveCount(
    0,
  )
  await loading.scrollIntoViewIfNeeded()
  await expect(loading).toBeVisible()
  const bounds = await loading.boundingBox()
  expect(bounds.width).toBeGreaterThan(0)
  expect(bounds.height).toBeGreaterThan(0)
  await test.info().attach('shimmer-bounds', {
    body: JSON.stringify({ url: loading.page().url(), bounds }),
    contentType: 'application/json',
  })
  await expect(loading).toBeInViewport()
}

const rows = (make, count = 10) => Array.from({ length: count }, (_, index) => make(index))
const post = (index) => ({
  _id: `post-${index}`,
  userId: other,
  fname: 'Synthetic',
  description: `Post ${index}`,
  mediaType: 'text',
  createdAt: 1700000000000,
})

test('Add Media shows no shimmer or layout shift while profile loads', async ({
  page,
}, info) => {
  await mockApi(page)
  const pending = []
  await page.route('**/user/profile/get-my-profile', (route) => pending.push(route))
  await page.goto('/add-media')
  await expect(page.locator('.loading-skeleton')).toHaveCount(0)
  const form = page.locator('.media-form')
  const before = await form.boundingBox()
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  await page.screenshot({ path: info.outputPath('add-media-loading-no-shimmer.png'), fullPage: true })
  await expect.poll(() => pending.length).toBeGreaterThan(0)
  await Promise.all(
    pending.splice(0).map((route) =>
      route.fulfill({
        json: { status: true, data: { id: me, fname: 'Synthetic', lname: 'Member' } },
      }),
    ),
  )
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled()
  await expect(page.locator('.loading-skeleton')).toHaveCount(0)
  const after = await form.boundingBox()
  expect(after.y).toBe(before.y)
  await expect(page.getByLabel('Profile Picture', { exact: true })).toBeAttached()
})

test('profile posts and media retain loaded entries during pagination', async ({ page }) => {
  await mockApi(page)
  const finishPosts = await deferredPage(page, 'user/post/get-my-all-post', rows(post))
  await page.goto('/profile')
  await expect(page.getByText('Post 0', { exact: true })).toBeVisible()
  await page.locator('[data-pagination-sentinel="posts pagination"]').scrollIntoViewIfNeeded()
  await visibleShimmer(page.getByRole('status', { name: 'Loading posts…' }))
  await expect(page.getByText('Post 0', { exact: true })).toBeAttached()
  await finishPosts([post(10)])
  await expect(page.getByText('Post 10', { exact: true })).toBeAttached()
  const finishMedia = await deferredPage(
    page,
    'user/post/get-all-my-feed',
    rows((index) => ({
      _id: `media-${index}`,
      mediaType: 'image',
      media: '/assets/logo_icons/profile_alt.avif',
    })),
  )
  const finishProfileFlicks = await deferredPage(
    page,
    'user/flick/get-all-my-flick',
    rows((index) => ({ _id: `flick-${index}`, media: '/synthetic-video.mp4' })),
  )
  await page.getByRole('button', { name: 'Media', exact: true }).click()
  const feedPane = page.getByRole('region', { name: 'My Feed media', exact: true })
  const flickPane = page.getByRole('region', { name: 'Your Flicks media', exact: true })
  await feedPane.press('ArrowRight')
  await feedPane.locator('[data-pagination-sentinel]').scrollIntoViewIfNeeded()
  const loading = feedPane.getByRole('status', { name: 'Loading feed media…' })
  await expect(loading).toBeAttached()
  await visibleShimmer(feedPane.locator('.profile-media-skeleton-cell').first())
  await expect(page.getByAltText('Feed media 1', { exact: true })).toBeAttached()
  await finishMedia()
  await expect(loading).toBeHidden()
  await flickPane.locator('[data-pagination-sentinel]').scrollIntoViewIfNeeded()
  const flickLoading = flickPane.getByRole('status', { name: 'Loading flicks…' })
  await expect(flickLoading).toBeAttached()
  await visibleShimmer(flickPane.locator('.profile-media-skeleton-cell'))
  await expect(flickPane.getByLabel('Preview Flick 1', { exact: true })).toBeAttached()
  await finishProfileFlicks()
  await expect(flickLoading).toBeHidden()
  for (const pane of [feedPane, flickPane]) {
    await expect(pane).toHaveCSS('overflow-x', 'auto')
    await expect(pane).toHaveCSS('overflow-y', 'hidden')
  }
  await expect(page.getByRole('button', { name: /^Load more/i })).toHaveCount(0)
})

test('flicks and saved flicks keep their cards while the next page loads', async ({ page }) => {
  await mockApi(page)
  for (const saved of [false, true]) {
    const endpoint = saved ? 'user/post/get-saved-posts' : 'user/flick'
    const finish = await deferredPage(
      page,
      endpoint,
      rows((index) => ({
        ...post(index),
        mediaType: 'flicks',
        media: '/synthetic-video.mp4',
      })),
    )
    await page.goto(`/flicks?saved=${saved}`)
    await expect(page.getByText('Post 0', { exact: true })).toBeAttached()
    await page.locator('.flick-feed-card').last().scrollIntoViewIfNeeded()
    const loading = page.getByRole('status', { name: 'Loading more flicks…' })
    await visibleShimmer(loading)
    await expect(page.getByText('Post 0', { exact: true })).toBeAttached()
    await expect
      .poll(async () => (await page.locator('.site-header').boundingBox()).y)
      .toBeGreaterThanOrEqual(0)
    const feedBounds = await page.locator('.flicks-feed').boundingBox()
    expect(feedBounds.height).toBeGreaterThan(page.viewportSize().height / 2)
    expect(feedBounds.y + feedBounds.height).toBeLessThanOrEqual(page.viewportSize().height + 1)
    if (saved) {
      const navigation = page.getByRole('navigation', { name: 'Primary navigation' })
      await expect(navigation.getByRole('button', { name: 'Flicks', exact: true })).toBeInViewport()
    }
    await page.screenshot({
      path: test.info().outputPath(`flicks-${saved}-pagination-after.png`),
    })
    await finish()
    await expect(loading).toBeHidden()
  }
})

test('search keeps existing results during the next page', async ({ page }) => {
  await mockApi(page)
  const finish = await deferredPage(
    page,
    'user/search',
    rows((index) => ({
      _id: `person-${index}`,
      fname: 'Person',
      lname: String(index),
    })),
  )
  await page.goto('/search?q=Person&type=people')
  await page.locator('[data-pagination-sentinel]').last().scrollIntoViewIfNeeded()
  const loading = page.getByRole('status', { name: 'Loading results…' })
  await visibleShimmer(loading)
  await expect(page.getByRole('link', { name: 'Person 0', exact: true })).toBeAttached()
  await finish([{ _id: 'last-person', fname: 'Last', lname: 'Person' }])
  await expect(loading).toBeHidden()
  await expect(page.getByRole('link', { name: 'Last Person', exact: true })).toBeVisible()
})

test('chat retains history while older messages load', async ({ page }) => {
  await mockApi(page)
  const finish = await deferredPage(
    page,
    'user/chat/messages',
    rows(
      (index) => ({
        id: `message-${index}`,
        roomId: 'room',
        userId: other,
        message: `History ${index}`,
        createdAt: 1700000000000 + index,
      }),
      20,
    ),
  )
  await page.goto('/chat')
  await page.getByRole('button', { name: /Sample Member/ }).click()
  const olderRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname.endsWith('/user/chat/messages') && url.searchParams.get('page') === '1'
  })
  await page.locator('[data-pagination-sentinel="Older messages pagination"]').scrollIntoViewIfNeeded()
  await olderRequest
  await expect(page.getByRole('status', { name: 'Loading messages…' })).toHaveCount(0)
  await expect(page.getByText('History 0', { exact: true })).toBeAttached()
  await expect(page.getByRole('button', { name: /Load older messages/ })).toHaveCount(0)
  await finish([
    { id: 'oldest', userId: other, message: 'Oldest message', createdAt: 1600000000000 },
  ])
  await expect(page.getByText('Oldest message')).toBeAttached()
})

test('comments and replies retain loaded rows during pagination', async ({ page }) => {
  await mockApi(page)
  const comment = (index) => ({
    id: `comment-${index}`,
    userId: other,
    username: 'Member',
    comment: `Comment ${index}`,
    commentReplies: 11,
  })
  const finishComments = await deferredPage(page, 'user/post/comment', rows(comment))
  const finishReplies = await deferredPage(
    page,
    'user/post/comment/reply',
    rows((index) => ({
      ...comment(index),
      id: `reply-${index}`,
      comment: `Reply ${index}`,
    })),
  )
  await page.goto(`/home?postId=${postId}`)
  await page.getByRole('button', { name: /\d+ Comments/ }).click()
  await page.locator('[data-pagination-sentinel="More comments"]').scrollIntoViewIfNeeded()
  const loading = page.getByRole('status', { name: 'Loading more comments...' })
  await visibleShimmer(loading)
  await expect(page.getByText('Comment 0', { exact: true })).toBeAttached()
  await finishComments()
  await expect(loading).toBeHidden()
  await page.getByRole('button', { name: 'View 11 Replies' }).first().click()
  await page.locator('[data-pagination-sentinel="More replies"]').scrollIntoViewIfNeeded()
  const replyLoading = page.getByRole('status', { name: 'Loading replies…' })
  await visibleShimmer(replyLoading)
  await expect(page.getByText('Reply 0', { exact: true })).toBeAttached()
  await finishReplies()
  await expect(replyLoading).toBeHidden()
})

test('notification and request panels retain their rows while loading more', async ({
  page,
}) => {
  await mockApi(page)
  for (const kind of ['notifications', 'requests']) {
    const notifications = kind === 'notifications'
    const endpoint = notifications ? 'user/notifications' : 'user/connection-request'
    const finish = await deferredPage(
      page,
      endpoint,
      rows((index) => ({
        _id: `row-${index}`,
        userId: other,
        fname: `Panel ${index}`,
        type: 'like',
        entityId: postId,
        user1: { fname: `Panel ${index}` },
      })),
    )
    await page.goto('/connections')
    await page
      .getByLabel(notifications ? 'Notifications' : 'Connections', { exact: true })
      .click()
    const panel = page.getByRole('complementary', {
      name: notifications ? 'Notifications' : 'Connection requests',
    })
    await panel.locator('[data-pagination-sentinel]').scrollIntoViewIfNeeded()
    const loading = panel.getByRole('status', { name: `Loading ${kind}…` })
    await visibleShimmer(loading)
    await expect(panel.getByText(/Panel 0 /)).toBeAttached()
    await finish()
    await expect(loading).toBeHidden()
  }
})

test('KNKT keeps threads while its scroll pagination is pending', async ({ page }) => {
  await mockApi(page)
  const finish = await deferredPage(
    page,
    'user/threads',
    rows((index) => ({
      _id: `thread-${index}`,
      userId: other,
      fname: 'Member',
      type: 1,
      question: `Synthetic question ${index}`,
      description: 'Thread body',
      createdAt: 1700000000000,
    })),
  )
  await page.goto('/knkt')
  const feed = page.locator('.knkt-threads')
  await expect(feed.getByText('Synthetic question 0', { exact: true })).toBeAttached()
  await feed.getByText('Synthetic question 9', { exact: true }).scrollIntoViewIfNeeded()
  const loading = page.getByLabel('Loading more threads', { exact: true })
  await visibleShimmer(loading)
  await expect(feed.getByText('Synthetic question 0', { exact: true })).toBeAttached()
  await finish(
    [0, 10].map((index) => ({
      _id: `thread-${index}`,
      userId: other,
      fname: 'Member',
      type: 1,
      question: `Synthetic question ${index}`,
      createdAt: 1700000000000,
    })),
  )
  await expect(loading).toBeHidden()
  await expect(feed.getByText('Synthetic question 0', { exact: true })).toHaveCount(1)
  await expect(feed.getByText('Synthetic question 10', { exact: true })).toHaveCount(1)
})

test('shimmer replaces initial and pagination text without removing loaded connections', async ({
  page,
}, info) => {
  await mockApi(page)
  const pending = []
  await page.route('**/user/profile/connections?*', (route) => {
    pending.push(route)
  })
  await page.goto('/connections')
  const loading = page.getByRole('status', { name: 'Loading connections…' })
  await expect(loading).toBeVisible()
  await expect.poll(() => pending.length).toBeGreaterThan(0)
  const placeholder = loading.locator('.loading-skeleton-item').first()
  await expect
    .poll(() => placeholder.evaluate((node) => getComputedStyle(node, '::after').animationName))
    .toBe('app-loading-shimmer')
  expect(
    await loading
      .locator('.loading-skeleton-label')
      .evaluate((node) => getComputedStyle(node).clipPath),
  ).toBe('inset(50%)')
  await page.screenshot({
    path: info.outputPath('shimmer-initial-after.png'),
    fullPage: true,
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect
    .poll(() => placeholder.evaluate((node) => getComputedStyle(node, '::after').animationName))
    .toBe('none')
  await Promise.all(
    pending.splice(0).map((route) =>
      route.fulfill({
        json: {
          status: true,
          data: Array.from({ length: 10 }, (_, index) => ({
            userId: `synthetic-${index}`,
            fname: 'Member',
            lname: String(index),
            personalConnection: true,
          })),
        },
      }),
    ),
  )
  await expect(page.getByText('Member 0', { exact: true })).toBeVisible()
  await page
    .locator('[data-pagination-sentinel="Connections pagination"]')
    .scrollIntoViewIfNeeded()
  await expect.poll(() => pending.length).toBeGreaterThan(0)
  await visibleShimmer(loading)
  await expect(page.getByText('Member 0', { exact: true })).toBeAttached()
  await expect(page.getByRole('button', { name: /^Load more/i })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
    true,
  )
  await page.screenshot({
    path: info.outputPath('shimmer-pagination-after.png'),
    fullPage: true,
  })
  await pending.shift().fulfill({ json: { status: true, data: [] } })
  await expect(loading).toBeHidden()
  await expect(page.getByText('Member 0', { exact: true })).toBeAttached()
})

test('automatic pagination stops on failure and retries only when requested', async ({
  page,
}) => {
  await mockApi(page)
  let nextPageCalls = 0
  const member = (index) => ({
    userId: `member-${index}`,
    fname: 'Member',
    lname: String(index),
  })
  await page.route('**/user/profile/connections?*', async (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page'))
    if (number === 0) return route.fulfill({ json: { status: true, data: rows(member) } })
    nextPageCalls++
    if (nextPageCalls === 1) return route.fulfill({ status: 503, json: { status: false } })
    return route.fulfill({ json: { status: true, data: [member(10)] } })
  })
  await page.goto('/connections')
  await expect(page.getByText('Member 0', { exact: true })).toBeVisible()
  await page.waitForTimeout(350)
  expect(nextPageCalls).toBe(0)
  await page
    .locator('[data-pagination-sentinel="Connections pagination"]')
    .scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible()
  await page.mouse.wheel(0, 800)
  await page.waitForTimeout(350)
  expect(nextPageCalls).toBe(1)
  await expect(page.getByText('Member 0', { exact: true })).toBeAttached()
  await expect(page.getByRole('button', { name: /^Load more/i })).toHaveCount(0)
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(page.getByText('Member 10', { exact: true })).toBeVisible()
  expect(nextPageCalls).toBe(2)
  await expect(page.locator('[data-pagination-sentinel]')).toHaveCount(0)
})
