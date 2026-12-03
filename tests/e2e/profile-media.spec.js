import { expect, test } from '@playwright/test'
import { me, mockApi, other } from './fixtures'

const oldId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const image = '/assets/logo_icons/profile_alt.avif'
const secondToken = 'second-test-token'
const sample = {
  id: oldId, userId: me, description: 'Old photo', postType: 1, media: image, mediaType: 'image',
}
async function mockMediaApi(page, {
  failFirstRead = false, failFirstUpdate = false, beforeUpdateResponse, onHomeRead,
} = {}) {
  await mockApi(page, {
    resume: 'https://example.test/resume.pdf',
    headshot: [image],
    certificates_or_licences: ['https://example.test/certificate.pdf'],
  })
  let posts = [
    sample,
    { ...sample, id: other, userId: other, description: 'Another member’s photo' },
    { id: me, userId: me, description: 'Text-only post' },
  ]
  let failRead = failFirstRead
  let failUpdate = failFirstUpdate
  const changes = []
  const isSecondAccount = (route) => route.request().headers().authorization === `Bearer ${secondToken}`
  await page.route('**/user/profile/get-my-profile', (route) => isSecondAccount(route)
    ? route.fulfill({ json: { status: true, data: { id: other, fname: 'Second', lname: 'Member' } } })
    : route.fallback())
  await page.route('**/user/post/get-my-all-post?*', (route) => {
    if (failRead) {
      failRead = false
      return route.fulfill({ status: 503, json: { status: false } })
    }
    const data = isSecondAccount(route) ? posts.filter((post) => post.userId === other) : posts
    return route.fulfill({ json: { status: true, data } })
  })
  await page.route('**/user/flick/get-all-my-flick?*', (route) => route.fulfill({
    json: { status: true, data: [
      { ...sample, id: 'cccccccccccccccccccccccc', description: 'My Flick', media: '/video.mp4', thumbnail: image, mediaType: 'flicks' },
    ] },
  }))
  await page.route('**/upload/sign?*', (route) => {
    changes.push({ method: 'UPLOAD' })
    return route.abort()
  })
  await page.route(/\/user\/post(?:\?.*)?$/, async (route) => {
    const request = route.request()
    if (['POST', 'DELETE'].includes(request.method())) {
      changes.push({ method: request.method() })
      return route.abort()
    }
    if (request.method() === 'GET' && onHomeRead) {
      onHomeRead()
      return route.fulfill({ json: { status: true, data: [posts[0]] } })
    }
    if (request.method() === 'PUT') {
      const { postId, ...fields } = request.postDataJSON()
      changes.push({ method: 'PUT', body: { postId, ...fields } })
      await beforeUpdateResponse?.()
      if (failUpdate) {
        failUpdate = false
        return route.fulfill({ status: 503, json: { status: false } })
      }
      posts = posts.map((post) => post.id === postId ? { ...post, ...fields } : post)
      return route.fulfill({ json: { status: true, data: posts.find((post) => post.id === postId) } })
    }
    return route.fallback()
  })
  return changes
}

async function openMedia(page) {
  await page.goto('/edit-profile')
  await page.getByRole('navigation', { name: 'Edit profile sections' }).getByRole('button', { name: 'Media', exact: true }).click()
  return page.getByRole('region', { name: 'Media posts' })
}

test('edit profile Media uses square shimmer and loads the next page on scroll', async ({ page }, info) => {
  await mockApi(page)
  let releaseInitial
  const initial = new Promise((resolve) => { releaseInitial = resolve })
  let releaseNext
  const next = new Promise((resolve) => { releaseNext = resolve })
  let nextRequests = 0
  await page.route('**/user/flick/get-all-my-flick?*', (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page'))
    const data = number === 0
      ? Array.from({ length: 12 }, (_, index) => ({
        ...sample, id: `flick-${index}`, description: `Flick ${index}`,
        mediaType: 'flicks', thumbnail: image,
      }))
      : []
    return route.fulfill({ json: { status: true, data } })
  })
  await page.route('**/user/post/get-my-all-post?*', async (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page'))
    if (number > 0) nextRequests++
    await (number === 0 ? initial : next)
    const posts = number === 0
      ? Array.from({ length: 12 }, (_, index) => ({ ...sample, id: `tile-${index}`, description: `Photo ${index}` }))
      : [{ ...sample, description: 'Next photo' }]
    await route.fulfill({ json: { status: true, data: posts } })
  })
  try {
    const media = await openMedia(page)
    const loading = media.getByRole('status', { name: 'Loading media…', exact: true })
    const shimmer = media.locator('.loading-skeleton-item').first()
    await expect(loading).toBeAttached()
    await shimmer.screenshot({ path: info.outputPath('initial-shimmer.png') })
    const initialSize = await shimmer.boundingBox()
    expect(Math.abs(initialSize.width - initialSize.height)).toBeLessThanOrEqual(1)
    expect(await shimmer.evaluate((tile) => getComputedStyle(tile, '::after').animationName))
      .toBe('app-loading-shimmer')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await shimmer.evaluate((tile) => getComputedStyle(tile, '::after').animationName))
      .toBe('none')
    await page.emulateMedia({ reducedMotion: 'no-preference' })

    const pageScroller = page.locator('.settings-page')
    const pageOffset = () => pageScroller.evaluate((element) => element.scrollTop + window.scrollY)
    await pageScroller.evaluate((element) => {
      element.scrollTop = 0
      window.scrollTo(0, 0)
    })
    releaseInitial()
    const first = media.getByRole('button', { name: 'Preview Photo 0', exact: true })
    await expect(first).toBeVisible()
    await expect(media.getByRole('button', { name: /Load more/i })).toHaveCount(0)
    await page.keyboard.press('End')
    await expect.poll(pageOffset).toBeGreaterThan(0)
    await page.screenshot({ path: info.outputPath('media-scroll-viewport.png') })
    const grid = media.getByRole('region', { name: 'Media grid', exact: true })
    await expect(grid).toHaveCSS('overflow-y', 'auto')
    await expect(grid).toHaveCSS('overscroll-behavior-y', 'contain')
    await expect.poll(() => grid.evaluate((element) => element.scrollHeight - element.clientHeight))
      .toBeGreaterThan(0)
    const sentinel = media.locator('[data-pagination-sentinel="media posts pagination"]')
    expect(nextRequests).toBe(0)
    await grid.focus()
    const outerOffset = await pageOffset()
    await grid.press('End')
    await expect.poll(() => grid.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    await expect(loading).toBeAttached()
    await expect(first).toBeVisible()
    await shimmer.screenshot({ path: info.outputPath('pagination-shimmer.png') })
    const size = await shimmer.boundingBox()
    const tile = await first.boundingBox()
    expect(Math.abs(size.width - size.height)).toBeLessThanOrEqual(1)
    expect(Math.abs(size.width - tile.width)).toBeLessThanOrEqual(1)

    releaseNext()
    await expect(media.getByRole('button', { name: 'Preview Next photo', exact: true })).toBeVisible()
    await expect.poll(pageOffset).toBe(outerOffset)
    await expect(loading).toHaveCount(0)
    await expect(sentinel).toHaveCount(0)
    expect(nextRequests).toBe(1)
  } finally {
    releaseInitial()
    releaseNext()
  }
})

test('edit profile Media shows owned posts without Add or management controls', async ({ page }, info) => {
  const changes = await mockMediaApi(page)
  const media = await openMedia(page)
  await expect(media.getByRole('button', { name: 'Preview Old photo', exact: true })).toBeVisible()
  const grid = media.getByRole('region', { name: 'Media grid' })
  await grid.press('End')
  await media.screenshot({ path: info.outputPath('media-grid.png') })
  await expect(media.getByRole('button', { name: 'Preview My Flick' })).toBeVisible()
  await expect(media.getByRole('button', { name: /Another member|Text-only/ })).toHaveCount(0)
  await expect(media.getByRole('button', { name: /^(Add|Edit media|Manage media removal|Remove Old photo)$/ })).toHaveCount(0)
  await expect(media.getByLabel('Add media file', { exact: true })).toHaveCount(0)
  const editor = page.locator('.settings-content-body')
  await expect(editor.getByRole('heading', { name: 'Profile attachments' })).toHaveCount(0)
  for (const label of ['Profile photo', 'Headshots', 'Resume', 'Certificates or licences']) {
    await expect(editor.getByLabel(label, { exact: true })).toHaveCount(0)
  }
  expect(await media.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  expect(changes).toEqual([])
})

test('edit profile Media saves edits directly from the published post dialog', async ({ page }, info) => {
  const changes = await mockMediaApi(page, { failFirstUpdate: true })
  const media = await openMedia(page)
  const dialog = page.getByRole('dialog', { name: 'Post' })
  const caption = dialog.getByRole('textbox', { name: 'Caption' })
  const save = dialog.getByRole('button', { name: 'Save', exact: true })
  const oldPhoto = media.getByRole('button', { name: 'Preview Old photo', exact: true })
  await oldPhoto.click()
  await dialog.screenshot({ path: info.outputPath('published-post-dialog.png') })
  await expect(caption).toBeEditable()
  await expect(caption).toHaveValue('Old photo')
  await expect(dialog.getByRole('button', { name: 'Replace media' })).toHaveCount(0)
  await expect(dialog.getByLabel('Replacement media file')).toHaveCount(0)
  await caption.fill('Discarded caption')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(oldPhoto).toBeFocused()
  expect(changes).toEqual([])

  await oldPhoto.click()
  await expect(caption).toHaveValue('Old photo')
  await caption.fill('Updated photo')
  const audience = dialog.getByRole('button', { name: 'Audience: Professional', exact: true })
  await (info.project.use.hasTouch ? audience.tap() : audience.click())
  const personal = dialog.getByRole('menuitem', { name: 'Personal', exact: true })
  await (info.project.use.hasTouch ? personal.tap() : personal.click())
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('Unable to save this post')
  await expect(caption).toHaveValue('Updated photo')
  await save.click()
  await expect(dialog).toHaveCount(0)
  const updatedPhoto = media.getByRole('button', { name: 'Preview Updated photo', exact: true })
  await expect(updatedPhoto).toBeFocused()
  const update = { method: 'PUT', body: { postId: oldId, description: 'Updated photo', postType: 2 } }
  expect(changes).toEqual([update, update])

  await updatedPhoto.click()
  await dialog.getByRole('button', { name: 'Audience: Personal', exact: true }).click()
  await dialog.getByRole('menuitem', { name: 'Both', exact: true }).click()
  await save.click()
  await expect(dialog).toHaveCount(0)
  expect(changes.at(-1)).toEqual({ method: 'PUT', body: { postId: oldId, postType: 3 } })

  await updatedPhoto.click()
  await expect(caption).toHaveValue('Updated photo')
  await caption.clear()
  await save.click()
  await expect(dialog).toHaveCount(0)
  const cleared = media.getByRole('button', { name: 'Preview media post', exact: true })
  await expect(cleared.locator('img')).toHaveAttribute('src', image)
  expect(changes.slice(3)).toEqual([{ method: 'PUT', body: { postId: oldId, description: '' } }])
  await page.reload()
  await page.getByRole('navigation', { name: 'Edit profile sections' }).getByRole('button', { name: 'Media', exact: true }).click()
  await cleared.click()
  await expect(caption).toHaveValue('')
  await expect(dialog.getByRole('button', { name: 'Audience: Both', exact: true })).toBeVisible()
})

test('edit profile Media updates the warm Home cache after saving a caption', async ({ page }) => {
  let homeReads = 0
  await mockMediaApi(page, { onHomeRead: () => { homeReads += 1 } })
  await page.clock.setFixedTime(new Date('2026-12-03T06:30:00Z'))
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' })
  await page.goto('/home')
  await expect(page.getByText('Old photo', { exact: true })).toBeVisible()
  await navigation.getByRole('button', { name: 'Profile', exact: true }).click()
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click()
  await page.getByRole('navigation', { name: 'Edit profile sections' })
    .getByRole('button', { name: 'Media', exact: true }).click()
  await page.getByRole('button', { name: 'Preview Old photo', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Post' })
  await dialog.getByRole('textbox', { name: 'Caption' }).fill('Caption edited from Media')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  await navigation.getByRole('button', { name: 'Home', exact: true }).click()
  await expect(page.getByText('Caption edited from Media', { exact: true })).toBeVisible()
  expect(homeReads).toBe(1)
})

test('edit profile Media retries a failed read', async ({ page }) => {
  const changes = await mockMediaApi(page, { failFirstRead: true })
  const media = await openMedia(page)
  await media.getByRole('button', { name: 'Try again' }).click()
  await expect(media.getByRole('button', { name: 'Preview Old photo' })).toBeVisible()
  expect(changes).toEqual([])
})

test('edit profile Media unlocks navigation on account change during a save', async ({ page }) => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const changes = await mockMediaApi(page, { beforeUpdateResponse: () => gate })
  try {
    const media = await openMedia(page)
    await media.getByRole('button', { name: 'Preview Old photo', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Post' })
    await dialog.getByRole('textbox', { name: 'Caption' }).fill('First account edit')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => changes.length).toBe(1)
    await page.evaluate(({ id, token }) => {
      localStorage.setItem('socialknkt_auth', JSON.stringify({ token, user: { id } }))
      window.dispatchEvent(new Event('auth-change'))
    }, { id: other, token: secondToken })
    const sections = page.getByRole('navigation', { name: 'Edit profile sections' })
    await expect(sections.getByRole('button', { name: 'Basic Details', exact: true })).toBeEnabled()
    const response = page.waitForResponse((item) => item.request().method() === 'PUT' && item.url().endsWith('/user/post'))
    release()
    await response
    await sections.getByRole('button', { name: 'Media', exact: true }).click()
    await expect(media.getByRole('button', { name: 'Preview Another member’s photo', exact: true })).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await expect(media.getByRole('button', { name: 'Preview First account edit', exact: true })).toHaveCount(0)
    expect(changes).toEqual([{ method: 'PUT', body: { postId: oldId, description: 'First account edit' } }])
  } finally {
    release()
  }
})
