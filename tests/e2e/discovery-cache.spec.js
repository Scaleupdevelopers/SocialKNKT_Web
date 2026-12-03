import { expect, test } from '@playwright/test'
import { me, mockApi, other } from './fixtures'

const start = new Date('2026-12-03T06:30:00Z')

function navigate(page, name) {
  return page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name, exact: true }).click()
}

test('discovery cache keeps KNKT topics separate and revalidates the warm feed', async ({ page }, info) => {
  await mockApi(page)
  let release
  const refresh = new Promise(resolve => { release = resolve })
  const calls = { all: 0, technology: 0 }
  await page.route('**/user/threads?*', async route => {
    const topic = new URL(route.request().url()).searchParams.has('topicId')
    const key = topic ? 'technology' : 'all'
    const attempt = ++calls[key]
    if (!topic && attempt > 1) await refresh
    const title = topic ? 'Technology thread' : attempt === 1 ? 'Cached general thread' : 'Updated general thread'
    return route.fulfill({ json: { status: true, data: [{ id: key, userId: other, fname: 'Sample', title, topic: [] }] } })
  })
  let releaseOlderLike
  const olderLike = new Promise(resolve => { releaseOlderLike = resolve })
  const likeWrites = []
  await page.route('**/user/thread/like', async route => {
    likeWrites.push(route.request().postDataJSON().likeStatus)
    if (likeWrites.length === 2) await olderLike
    return route.fulfill({ json: { status: true } })
  })
  try {
    await page.clock.setFixedTime(start)
    await page.goto('/knkt')
    await expect(page.getByText('Cached general thread', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: /Technology/ }).click()
    await expect(page.getByText('Technology thread', { exact: true })).toBeVisible()
    await expect(page.getByText('Cached general thread', { exact: true })).toHaveCount(0)
    await navigate(page, 'Home')
    await navigate(page, 'KNKT(n)')
    await expect(page.getByText('Cached general thread', { exact: true })).toBeVisible()
    expect(calls).toEqual({ all: 1, technology: 1 })
    await navigate(page, 'Home')
    await page.clock.setFixedTime(new Date(start.getTime() + 31_000))
    await navigate(page, 'KNKT(n)')
    await expect.poll(() => calls.all).toBe(2)
    await expect(page.getByText('Cached general thread', { exact: true })).toBeVisible()
    await page.screenshot({ path: info.outputPath('knkt-background-refresh.png') })
    const like = page.waitForResponse(response => response.url().endsWith('/user/thread/like'))
    await page.getByRole('button', { name: '0 Like', exact: true }).click()
    await like
    release()
    await expect(page.getByText('Updated general thread', { exact: true })).toBeVisible()
    const liked = page.getByRole('button', { name: '1 Like', exact: true })
    await expect(liked).toHaveAttribute('aria-pressed', 'true')
    await liked.click()
    await expect.poll(() => likeWrites).toEqual([true, false])
    await page.getByRole('button', { name: '0 Like', exact: true }).click()
    await expect(liked).toHaveAttribute('aria-pressed', 'true')
    expect(likeWrites).toEqual([true, false])
    const newest = page.waitForResponse(response => response.url().endsWith('/user/thread/like') &&
      response.request().postDataJSON().likeStatus === true)
    releaseOlderLike()
    await newest
    expect(likeWrites).toEqual([true, false, true])
    await navigate(page, 'Home')
    await navigate(page, 'KNKT(n)')
    await expect(liked).toHaveAttribute('aria-pressed', 'true')
  } finally {
    release()
    releaseOlderLike()
  }
})

test('discovery cache isolates Profile audiences and Search query categories', async ({ page }) => {
  await mockApi(page)
  const profileReads = []
  const searchReads = []
  await page.route('**/user/post/get-my-all-post?*', route => {
    const type = new URL(route.request().url()).searchParams.get('postType') || 'all'
    profileReads.push(type)
    const description = { all: 'All profile posts', 1: 'Personal profile posts', 2: 'Professional profile posts' }[type]
    return route.fulfill({ json: { status: true, data: [{ id: type, userId: me, description }] } })
  })
  await page.route('**/user/search?*', route => {
    const params = new URL(route.request().url()).searchParams
    const query = params.get('q')
    const people = params.get('type') === 'people'
    searchReads.push(`${query}:${people ? 'people' : 'media'}`)
    const row = people ? { id: other, fname: `${query} person` } : {
      id: other, fname: `${query} media`, description: `${query} post`, media: '/assets/logo_icons/profile_alt.avif',
    }
    return route.fulfill({ json: { status: true, data: [row] } })
  })
  await page.clock.setFixedTime(start)
  await page.goto('/profile')
  await expect(page.getByText('All profile posts', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Posts', exact: true }).click()
  const personal = page.getByRole('tab', { name: 'Personal', exact: true })
  await personal.click()
  await expect(page.getByText('Personal profile posts', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Professional', exact: true }).click()
  await expect(page.getByText('Professional profile posts', { exact: true })).toBeVisible()
  await expect(page.getByText('Personal profile posts', { exact: true })).toHaveCount(0)
  await personal.click()
  await expect(page.getByText('Personal profile posts', { exact: true })).toBeVisible()
  expect(profileReads).toEqual(['all', '1', '2'])

  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const input = page.getByLabel('Search people, posts and media')
  await input.fill('Alpha')
  await input.press('Enter')
  const categories = page.getByRole('navigation', { name: 'Result categories' })
  const people = categories.getByRole('button', { name: 'People', exact: true })
  await people.click()
  await expect(page.getByRole('link', { name: 'Alpha person' })).toBeVisible()
  const media = categories.getByRole('button', { name: 'Media', exact: true })
  await media.click()
  await expect(page.getByRole('link', { name: 'View post by Alpha media' })).toBeVisible()
  await people.click()
  await expect(page.getByRole('link', { name: 'Alpha person' })).toBeVisible()
  expect(searchReads.filter(read => read === 'Alpha:people')).toHaveLength(1)
  await input.fill('Beta')
  await input.press('Enter')
  await people.click()
  await expect(page.getByRole('link', { name: 'Beta person' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Alpha person' })).toHaveCount(0)
})


test('discovery cache hides a stale viewed profile while access is rechecked', async ({ page }) => {
  await mockApi(page)
  let accesses = 0
  let release
  const validation = new Promise(resolve => { release = resolve })
  await page.route('**/user/profile/get-other-user-profile', async route => {
    const privateProfile = ++accesses > 1
    if (privateProfile) await validation
    return route.fulfill({ json: { status: true, data: { id: other, fname: 'Sample', profileType: privateProfile ? 2 : 1 } } })
  })
  await page.route('**/user/post/get-all-other-user-post', route => route.fulfill({
    json: { status: true, data: [{ id: other, userId: other, description: 'Previously visible post' }] },
  }))
  try {
    await page.clock.setFixedTime(start)
    await page.goto(`/profile?userId=${other}`)
    await expect(page.getByText('Previously visible post', { exact: true })).toBeVisible()
    await navigate(page, 'Home')
    await expect(page.getByRole('region', { name: 'Home feed' })).toBeVisible()
    await page.clock.setFixedTime(new Date(start.getTime() + 31_000))
    await page.goBack()
    await expect(page).toHaveURL(`/profile?userId=${other}`)
    await expect.poll(() => accesses).toBe(2)
    await expect(page.getByText('Previously visible post', { exact: true })).toHaveCount(0)
    release()
    await expect(page.getByRole('region', { name: 'Private account' })).toBeVisible()
  } finally {
    release()
  }
})
