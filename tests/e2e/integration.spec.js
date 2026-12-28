import { test, expect } from '@playwright/test'
import { mockApi, me, other, relationId, postId } from './fixtures'

for (const provider of ['Google', 'Apple']) {
  test(`${provider} sign-in defers Firebase and email login survives a load failure`, async ({ page }) => {
    let firebaseRequests = 0
    let releaseFirebase
    const firebaseResponse = new Promise(resolve => { releaseFirebase = resolve })
    await page.route('**/src/config/firebase.js*', async route => {
      firebaseRequests++
      await firebaseResponse
      await route.fulfill({ status: 503 })
    })
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname
      const data = path.endsWith('/login')
        ? { id: me, token: 'synthetic-email-session', isEmailVerified: true }
        : []
      return route.fulfill({ json: { status: true, data } })
    })

    await page.goto('/')
    const emailLogin = page.getByRole('button', { name: 'Login', exact: true })
    await expect(emailLogin).toBeEnabled()
    expect(firebaseRequests).toBe(0)

    await page.getByRole('button', { name: `Sign in with ${provider}` }).click()
    try {
      await expect.poll(() => firebaseRequests).toBe(1)
      await expect(emailLogin).toBeDisabled()
    } finally {
      releaseFirebase()
    }
    await expect(page.getByText('Unable to load social sign-in. Refresh the page and try again.')).toBeVisible()
    await expect(emailLogin).toBeEnabled()

    await page.getByLabel('Email Id').fill('synthetic@example.invalid')
    await page.getByLabel('Password', { exact: true }).fill('synthetic-password')
    const loginRequest = page.waitForRequest('**/api/v1/login')
    await emailLogin.click()
    expect((await loginRequest).postDataJSON().email).toBe('synthetic@example.invalid')
    await expect(page).toHaveURL(/\/home$/)
    expect(firebaseRequests).toBe(1)
  })
}

test('connections persist requests, filter correctly and stay responsive', async ({
  page,
}, info) => {
  const { calls, updateConnection } = await mockApi(page)
  await page.goto('/connections')
  await expect(page.getByText('Sample Member', { exact: true })).toBeVisible()
  await expect(page.getByText('Product Designer • 24 Connections', { exact: true })).toBeVisible()
  await expect(page.getByText('Indore, India', { exact: true })).toBeVisible()
  const detailsBox = await page.locator('.connection-info').boundingBox()
  expect(detailsBox.width).toBeGreaterThan(200)
  await expect(page.getByText('SocialKNKT member', { exact: false })).toHaveCount(0)
  await page.getByLabel('Filter connections').click()
  await page.getByRole('button', { name: 'Professional', exact: true }).click()
  await expect
    .poll(() =>
      calls.some((c) => c.path === 'user/profile/connections' && c.query.filter === '1'),
    )
    .toBeTruthy()
  await page.getByRole('button', { name: 'Add Professional' }).click()
  await expect(page.getByRole('button', { name: 'Requested' })).toBeDisabled()
  await page.getByLabel('Filter connections').click()
  await page.getByRole('button', { name: 'Personal', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Requested' })).toBeDisabled()
  await page.getByLabel('Search connections').fill('Sample')
  await expect(page.getByLabel('Filter connections')).toHaveCount(0)
  await expect.poll(() => calls.some(c => c.path === 'user/profile/connections' && c.query.q === 'Sample' && !c.query.filter)).toBe(true)
  await expect(page.getByRole('button', { name: 'Requested' })).toBeDisabled()
  expect(
    calls.find((c) => c.path === 'user/connection-request' && c.method === 'POST').body,
  ).toEqual({ connectUserId: other, connectionType: 'professional' })
  await expect(page.getByLabel('Messages', { exact: true })).toBeInViewport()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy()
  await page.screenshot({ path: info.outputPath('connections-requested.png'), fullPage: true })

  await page.reload()
  await expect(page.getByRole('button', { name: 'Requested' })).toBeDisabled()
  updateConnection({ isRequested: false })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('button', { name: 'Add Professional' })).toBeEnabled()
  await page.screenshot({ path: info.outputPath('connections-declined.png'), fullPage: true })

  updateConnection({ isRequested: false, professionalConnection: true })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('button', { name: /^Add / })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Requested' })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('connections-accepted.png'), fullPage: true })
})
test('connection request choices explain post visibility and accept the request (#1440)', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  await page.goto('/connections')
  await page.getByLabel('Connections', { exact: true }).click()
  const requestPanel = page.getByRole('complementary', { name: 'Connection requests' })
  expect(await requestPanel.evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true)
  await page.getByRole('button', { name: 'Accept', exact: true }).click()
  const menu = requestPanel.locator('.request-accept-menu')
  for (const [label, audience] of [
    ['Personal', 'Personal'],
    ['Professional', 'Professional'],
    ['Both', 'Personal and Professional'],
  ]) {
    const description = `See each other’s ${audience} posts.`
    const choice = menu.getByRole('button', { name: label, exact: true })
    await expect(choice).toHaveAccessibleDescription(description)
    await expect(choice.getByText(description)).toBeVisible()
  }
  await requestPanel.screenshot({ path: info.outputPath('connection-request-audiences.png') })
  const avatar = await page.locator('.connection-request > img').boundingBox()
  const content = await page.locator('.connection-request-content').boundingBox()
  expect(Math.abs(avatar.y - content.y)).toBeLessThan(1)
  const buttons = menu.getByRole('button')
  const boxes = await buttons.evaluateAll((elements) => elements.map((element) => {
    const box = element.getBoundingClientRect()
    return { top: box.top, bottom: box.bottom, left: box.left, right: box.right,
      fits: element.scrollWidth <= element.clientWidth }
  }))
  expect(boxes).toHaveLength(3)
  await expect(buttons.first()).toHaveCSS('min-height', '52px')
  await expect(requestPanel.locator('.panel-heading')).toHaveCSS('border-bottom-width', '1px')
  const acceptBox = await requestPanel.getByRole('button', { name: 'Accept', exact: true }).boundingBox()
  expect(boxes[0].top).toBeGreaterThan(acceptBox.y + acceptBox.height)
  expect(Math.abs(boxes[0].left - acceptBox.x)).toBeLessThan(1)
  for (let index = 0; index < boxes.length; index++) {
    expect(boxes[index].fits).toBe(true)
    await expect(buttons.nth(index)).toBeInViewport()
    if (index) expect(boxes[index].top).toBeGreaterThanOrEqual(boxes[index - 1].bottom)
  }
  await expect(page.getByRole('button', { name: 'View connections', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Accept', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Decline', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(buttons.nth(0)).toBeFocused()
  await page.getByRole('button', { name: 'Both', exact: true }).click()
  await expect(page.getByText('No pending requests.')).toBeVisible()
  expect(
    calls.find((c) => c.path === 'user/connection-request' && c.method === 'PUT').body,
  ).toEqual({ connectionId: relationId, status: 3 })
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('complementary', { name: 'Connection requests' }),
  ).not.toBeVisible()
})
test('three-dot action menus share the Accept dropdown appearance', async ({ page }, info) => {
  await mockApi(page)
  await page.route('**/user/post?*', route => route.fulfill({ json: { status: true, data: [
    { id: postId, userId: me, fname: 'Test', description: 'Example post', mediaType: 'text' },
  ] } }))
  await page.route('**/user/post/comment?*', route => route.fulfill({ json: { status: true, data: [
    { id: 'example-comment', userId: other, comment: 'Example comment', canDelete: true, isReportedByViewer: true },
  ] } }))
  await page.route('**/user/flick?*', route => route.fulfill({ json: { status: true, data: [
    { id: 'example-flick', userId: other, username: 'example', description: 'Example Flick' },
  ] } }))
  await page.route('**/user/threads?*', route => route.fulfill({ json: { status: true, data: [
    { id: 'example-thread', userId: other, title: 'Example thread', topic: [] },
  ] } }))
  await page.goto('/home')
  const postOptions = page.getByRole('button', { name: 'More options', exact: true })
  await postOptions.click()
  await page.screenshot({ path: info.outputPath('post-options.png') })

  const appearance = (menu, includeRowHeight = true) => menu.evaluate((element, includeRowHeight) => {
    const panel = getComputedStyle(element)
    const row = getComputedStyle(element.querySelector('button'))
    return {
      backgroundColor: panel.backgroundColor,
      borderRadius: panel.borderRadius,
      boxShadow: panel.boxShadow,
      fontSize: row.fontSize,
      paddingInlineStart: row.paddingInlineStart,
      height: includeRowHeight ? row.height : undefined,
    }
  }, includeRowHeight)
  const expectFilterColors = async menu => {
    for (const option of await menu.getByRole('button').all()) {
      await expect(option).toHaveCSS('color', 'rgb(238, 238, 238)')
    }
    await expect(menu.locator('button.active')).toHaveCSS('background-color', 'rgb(41, 41, 41)')
  }
  const postMenu = page.locator('.post-options-menu')
  const expected = await appearance(postMenu)
  await expect(postMenu).toHaveCSS('width', '138px')
  await page.getByRole('menuitem', { name: 'Delete Post' }).click()
  const confirmation = page.getByRole('dialog', { name: 'Delete Post' })
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByLabel('Connections', { exact: true }).click()
  await page.getByRole('button', { name: 'Accept', exact: true }).click()
  expect(await appearance(page.locator('.request-accept-menu'), false)).toEqual({ ...expected, height: undefined })

  await page.getByLabel('Connections', { exact: true }).click()
  await page.getByRole('button', { name: /\d+ Comments/ }).click()
  await page.getByRole('button', { name: 'Comment options' }).click()
  const commentMenu = page.locator('.comment-options-menu')
  expect(await appearance(commentMenu)).toEqual(expected)
  await commentMenu.screenshot({ path: info.outputPath('comment-options.png') })
  await expect(commentMenu.getByRole('button', { name: 'Delete', exact: true })).toBeVisible()
  const commentsDialog = page.getByRole('dialog', { name: 'Comments' })
  const outsideMenu = commentsDialog.getByRole('heading', { name: 'Comments', exact: true })
  if (info.project.name === 'mobile') await outsideMenu.tap()
  else await outsideMenu.click()
  await commentsDialog.screenshot({ path: info.outputPath('comment-menu-outside-click.png') })
  await expect(commentMenu).toHaveCount(0)
  await expect(commentsDialog).toBeVisible()
  await commentsDialog.getByRole('button', { name: 'Comment options' }).click()
  await commentMenu.getByRole('button', { name: 'Delete', exact: true }).click()
  const deleteCommentDialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Delete Comment' }) })
  await expect(deleteCommentDialog).toBeVisible()
  await deleteCommentDialog.getByRole('button', { name: 'No', exact: true }).click()

  await page.goto('/home')
  await page.locator('.create-post').getByRole('button', { name: 'Add', exact: true }).click()
  const homeAddMenu = page.locator('.home-add-menu')
  const addAppearance = await appearance(homeAddMenu)
  await expect(homeAddMenu).toHaveCSS('width', '264px')
  await expect(homeAddMenu.getByRole('button', { name: 'Take a video' })).toBeVisible()
  await page.getByRole('button', { name: 'New Post', exact: true }).click()
  const composer = page.getByRole('dialog', { name: 'Post', exact: true })
  await composer.getByRole('button', { name: 'Audience: Professional' }).click()
  expect(await appearance(composer.getByRole('menu', { name: 'Audience' }))).toEqual(expected)
  await composer.getByRole('button', { name: 'Add', exact: true }).click()
  expect(await appearance(composer.locator('.post-add-menu'))).toEqual(addAppearance)

  await page.goto('/flicks')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  expect(await appearance(page.locator('.flick-options-menu'))).toEqual(expected)

  await page.goto('/knkt')
  await page.getByRole('button', { name: 'Thread options' }).click()
  expect(await appearance(page.locator('.post-options-menu'))).toEqual(expected)

  await page.getByRole('button', { name: 'Filter threads' }).click()
  const threadFilter = page.locator('.knkt-filter-menu')
  expect(await appearance(threadFilter)).toEqual(expected)
  await expectFilterColors(threadFilter)
  await page.screenshot({ path: info.outputPath('knkt-filter-colors.png') })

  await page.goto('/connections')
  await page.getByRole('button', { name: 'Filter connections' }).click()
  const connectionFilter = page.locator('.connections-filter-menu')
  expect(await appearance(connectionFilter)).toEqual(expected)
  await expectFilterColors(connectionFilter)

  await page.goto('/chat')
  await page.getByRole('button', { name: /Sample Member/ }).click()
  await page.getByRole('button', { name: 'Conversation options' }).click()
  expect(await appearance(page.locator('.chat-options'))).toEqual(expected)

  await page.goto(`/profile?userId=${other}`)
  await page.getByRole('button', { name: 'More profile actions' }).click()
  expect(await appearance(page.locator('.profile-more-menu'))).toEqual(expected)
  await expect(page.locator('.profile-more-menu').getByRole('button', { name: 'Report' }))
    .toHaveCSS('border-bottom-color', 'rgb(85, 85, 85)')
})

test('edit profile loads real values, saves and preserves unrelated data', async ({
  page,
}, info) => {
  const { calls } = await mockApi(page)
  let releaseSave
  const saveGate = new Promise(resolve => { releaseSave = resolve })
  await page.route('**/user/profile', async route => {
    if (route.request().method() === 'PUT') await saveGate
    await route.fallback()
  })
  await page.goto('/edit-profile')
  await expect(page.getByLabel('First Name', { exact: true })).toHaveValue('Test')
  await page.getByLabel('First Name', { exact: true }).fill('Updated')
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true })
  const save = page.getByRole('button', { name: 'Save', exact: true })
  const cancelBox = await cancel.boundingBox()
  const saveBox = await save.boundingBox()
  expect(Math.abs(cancelBox.y - saveBox.y)).toBeLessThan(1)
  expect(cancelBox.height).toBe(saveBox.height)
  await save.click()
  const saving = page.getByRole('button', { name: 'Saving…', exact: true })
  await expect(saving).toBeDisabled()
  await expect(saving).toHaveCSS('cursor', 'default')
  await expect(cancel).toBeDisabled()
  releaseSave()
  await expect(page.locator('.Toastify__toast-container--top-center')).toContainText('Profile saved.')
  await expect(page.locator('.edit-profile-details')).not.toContainText('Profile saved.')
  const payload = calls.find((c) => c.path === 'user/profile' && c.method === 'PUT').body
  expect(payload).toMatchObject({
    fname: 'Updated',
    bio: 'Original bio',
    website: 'https://example.com',
  })
  await page.reload()
  await expect(page.getByLabel('First Name', { exact: true })).toHaveValue('Updated')
  await page.screenshot({ path: info.outputPath('profile-after.png'), fullPage: true })
})
test('search is reachable and editable through real route', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/connections')
  await page.getByLabel('Search', { exact: true }).click()
  await page.getByLabel('Search people, posts and media').fill('Sample')
  await expect(page.locator('header').getByRole('search')).toBeVisible()
  await expect(page.getByRole('search')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Threads', exact: true })).toHaveCount(0)
  await page.getByRole('search').getByRole('button', { name: 'Submit search' }).click()
  await page.getByRole('button', { name: 'People', exact: true }).last().click()
  await expect(page.getByRole('link', { name: 'Search Result', exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('search-after.png'), fullPage: true })
})
test('header action icons highlight the open panel or chat page', async ({ page }) => {
  await mockApi(page)
  await page.goto('/home')
  for (const name of ['Connections', 'Notifications']) {
    const action = page.getByRole('button', { name, exact: true }).and(page.getByLabel(name, { exact: true }))
    await action.click()
    await expect(action).toHaveAttribute('aria-expanded', 'true')
    await expect(action.locator('img')).toHaveCSS('filter', /drop-shadow\(rgba\(255, 255, 255, 0\.7\)/)
    await action.click()
    await expect(action.locator('img')).toHaveCSS('filter', 'none')
  }
  const messages = page.getByRole('button', { name: 'Messages', exact: true })
  await messages.click()
  await expect(messages).toHaveAttribute('aria-current', 'page')
  await expect(messages.locator('img')).toHaveCSS('filter', /drop-shadow\(rgba\(255, 255, 255, 0\.7\)/)
})

test('header New Post keeps the heading and Add options reachable', async ({ page }, info) => {
  await mockApi(page)
  await page.setViewportSize({ width: info.project.name === 'mobile' ? 320 : 969, height: 740 })
  await page.goto('/home')
  await page.getByRole('button', { name: 'New Post', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Post', exact: true })
  const initialBounds = await dialog.boundingBox()
  const add = dialog.getByRole('button', { name: 'Add', exact: true })
  await add.click()
  expect(await dialog.boundingBox()).toEqual(initialBounds)
  const addBounds = await add.boundingBox()
  const menuBounds = await dialog.locator('.post-add-menu').boundingBox()
  const actionsBounds = await dialog.locator('.post-modal-actions').boundingBox()
  expect(menuBounds.width).toBe(Math.min(264, actionsBounds.width))
  expect(menuBounds.x).toBe(addBounds.x)
  expect(menuBounds.y).toBeGreaterThanOrEqual(addBounds.y + addBounds.height)
  const lastOption = dialog.getByRole('button', { name: 'Add Video Link', exact: true })
  await page.screenshot({ path: info.outputPath('new-post-menu.png') })
  await expect(dialog.getByRole('heading', { name: 'Post', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByRole('button', { name: 'Add a photo' })).toBeInViewport({ ratio: 1 })

  await page.setViewportSize({ width: info.project.name === 'mobile' ? 320 : 969, height: 360 })
  await lastOption.scrollIntoViewIfNeeded()
  await expect(lastOption).toBeInViewport({ ratio: 1 })
  await lastOption.click()
  await expect(page.getByRole('heading', { name: 'Add Video Link' })).toBeVisible()
})

for (const surface of ['Header', 'Home', 'Profile']) {
  test(`${surface} rejects an empty post`, async ({ page }, info) => {
    const { calls } = await mockApi(page)
    await page.goto(surface === 'Profile' ? '/profile' : '/home')
    if (surface === 'Profile') await page.getByRole('button', { name: 'Posts', exact: true }).click()
    if (surface === 'Header') await page.getByRole('button', { name: 'New Post', exact: true }).click()
    const composer = surface === 'Header' ? page.getByRole('dialog', { name: 'Post' }) : page.locator('.create-post')
    if (surface !== 'Header') await composer.locator('textarea').fill('   ')
    await composer.getByRole('button', { name: 'Post', exact: true }).click()

    const error = page.getByText('Add text or an attachment before posting.', { exact: true })
    const success = page.getByText('Post created successfully.', { exact: true })
    await expect(error.or(success)).toBeVisible()
    await page.screenshot({ path: info.outputPath('empty-post.png') })
    expect(calls.filter(call => call.path === 'user/post' && call.method === 'POST')).toHaveLength(0)
    await expect(error).toBeVisible()
    await expect(composer).toBeVisible()
  })

  test(`${surface} shows a top success toast after posting`, async ({ page }) => {
    const { calls } = await mockApi(page)
    await page.goto(surface === 'Profile' ? '/profile' : '/home')
    if (surface === 'Profile') await page.getByRole('button', { name: 'Posts', exact: true }).click()
    if (surface === 'Header') await page.getByRole('button', { name: 'New Post', exact: true }).click()
    const composer = surface === 'Header' ? page.getByRole('dialog', { name: 'Post' }) : page.locator('.create-post')
    await composer.locator('textarea').fill('Test success toast')
    await composer.getByRole('button', { name: 'Post', exact: true }).click()
    const toast = page.locator('.Toastify__toast-container--top-center').getByText('Post created successfully.')
    await expect(toast).toBeVisible()
    expect(calls.filter(call => call.path === 'user/post' && call.method === 'POST')).toHaveLength(1)
    await page.reload()
    await expect(toast).toHaveCount(0)
  })

  test(`${surface} composer previews photos and shows Posting during upload and save`, async ({ page }, info) => {
    await mockApi(page)
    const uploadUrl = new URL('/test-photo-upload.png', info.project.use.baseURL).href
    await page.route('**/api/v1/upload/sign?**', route =>
      route.fulfill({ json: { status: true, data: uploadUrl } }))
    let finishUpload
    const uploadPending = new Promise(resolve => { finishUpload = resolve })
    await page.route(uploadUrl, async route => {
      await uploadPending
      await route.fulfill({ status: 200 })
    })
    let finishPost
    const postPending = new Promise(resolve => { finishPost = resolve })
    await page.route('**/api/v1/user/post', async route => {
      expect(route.request().postDataJSON()).toMatchObject({ media: uploadUrl, mediaType: 'image' })
      await postPending
      await route.fulfill({ json: { status: false, message: 'Test post failed' } })
    })

    await page.goto(surface === 'Profile' ? '/profile' : '/home')
    if (surface === 'Profile') await page.getByRole('button', { name: 'Posts', exact: true }).click()
    if (surface === 'Header') await page.getByRole('button', { name: 'New Post', exact: true }).click()
    const composer = surface === 'Header' ? page.getByRole('dialog', { name: 'Post' }) : page.locator('.create-post')
    const input = composer.getByLabel('Choose photo')
    await input.setInputFiles({
      name: 'preview.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64'),
    })
    const preview = composer.getByRole('img', { name: 'Selected photo preview' })
    await preview.evaluate(image => image.decode())
    await expect(preview).toBeVisible()
    const addBounds = await composer.getByRole('button', { name: 'Add', exact: true }).boundingBox()
    expect((await preview.boundingBox()).y).toBeGreaterThanOrEqual(addBounds.y + addBounds.height)
    await page.screenshot({ path: info.outputPath('attachment-preview.png') })

    await composer.getByRole('button', { name: 'Post', exact: true }).click()
    const posting = composer.getByRole('button', { name: 'Posting...' })
    await expect(posting).toBeDisabled()
    await expect(posting.locator('img, .post-submit-spinner')).toHaveCount(0)
    const postRequest = page.waitForRequest(request => request.url().endsWith('/user/post') && request.method() === 'POST')
    finishUpload()
    await postRequest
    await expect(posting).toBeDisabled()
    finishPost()
    await expect(composer.getByRole('button', { name: 'Post', exact: true })).toBeEnabled()
    await expect(preview).toBeVisible()
    await composer.getByRole('button', { name: 'Remove attachment' }).click()
    await expect(preview).toHaveCount(0)
  })
}

test('a text-only post keeps the author photo out of the post body', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  const authorImage = '/assets/logo_icons/profile_alt.avif'
  const caption = 'QA plain-text post'
  await page.route('**/user/post?*', route => {
    const published = calls.find(call => call.path === 'user/post' && call.method === 'POST')
    const data = published ? [{
      id: postId, fname: 'Test', lname: 'Author', userId: me,
      ...published.body, userImage: authorImage, image: authorImage,
    }] : []
    return route.fulfill({ json: { status: true, data } })
  })

  await page.goto('/home')
  await page.getByRole('button', { name: 'New Post', exact: true }).click()
  const composer = page.getByRole('dialog', { name: 'Post' })
  await composer.locator('textarea').fill(caption)
  await composer.getByRole('button', { name: 'Post', exact: true }).click()

  const card = page.getByRole('article').filter({ hasText: caption })
  await expect(card.getByRole('img', { name: 'Test Author', exact: true })).toHaveAttribute('src', authorImage)
  await card.screenshot({ path: info.outputPath('text-only-post.png') })
  await expect(card.locator('.post-image')).toHaveCount(0)
  const write = calls.find(call => call.path === 'user/post' && call.method === 'POST')
  expect(write.body).toEqual({ description: caption, postType: 1 })
})

test('profile photos have no purple ring', async ({ page }, info) => {
  await mockApi(page, { image: '/assets/logo_icons/profile_alt.avif' })
  await page.goto('/home')
  await page.getByRole('button', { name: 'Open account menu' }).click()
  for (const selector of ['.header-account-avatar img', '.account-menu-profile > img', '.profile-avatar img']) {
    const avatar = page.locator(selector)
    await expect(avatar).toBeAttached()
    await expect(avatar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(avatar).toHaveCSS('padding', '0px')
  }
  await page.screenshot({ path: info.outputPath('profile-avatar-without-ring.png') })
  await page.getByRole('button', { name: 'View Profile', exact: true }).click()
  await expect(page.locator('.settings-profile-image img')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
})

test('header highlights the current navigation section', async ({ page }) => {
  await mockApi(page)
  await page.goto('/home')
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' })
  for (const name of ['Home', 'KNKT(n)', 'Flicks', 'Profile']) {
    const tab = navigation.getByRole('button', { name, exact: true })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect(tab).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(tab.locator('img')).toHaveCSS('filter', 'none')
    await expect(navigation.locator('[aria-current="page"]')).toHaveCount(1)
  }
})

test('search trailing slash keeps header input and narrow navigation visible', async ({ page }) => {
  await mockApi(page)
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/search/?q=Sample&type=people')
  const input = page.getByLabel('Search people, posts and media')
  await expect(input).toHaveValue('Sample')
  const profile = page.locator('.header-navigation').getByRole('button', { name: 'Profile', exact: true })
  await expect(profile).toBeVisible()
  const box = await profile.boundingBox()
  expect(box.x + box.width).toBeLessThanOrEqual(320)
  await input.fill('New query')
  await input.press('Enter')
  await expect(input).toHaveValue('New query')
  await page.goBack()
  await expect(input).toHaveValue('Sample')
})

test('notification panel groups activity and answers a connection request inline', async ({ page }, info) => {
  await mockApi(page)
  const dates = await page.evaluate(() => [[11, 3], [11, 2], [11, 1], [10, 30]].map(([month, day]) =>
    new Date(2026, month, day, 10).getTime()))
  await page.clock.setFixedTime(new Date(dates[0]))
  await page.route('**/user/notifications?*', route => route.fulfill({ json: {
    status: true,
    data: [
      { id: 'recent', entityId: 'request-id', type: 'connection', connectionStatus: 0,
        connectionType: 'initial', connectionUser: { id: other, fname: 'Sample' }, createdAt: dates[0] },
      { id: 'yesterday', entityId: postId, type: 'post', user1: { fname: 'Another' },
        createdAt: dates[1], mediaType: 'image', media: '/assets/logo_icons/profile_alt.avif' },
      { id: 'older', entityId: postId, type: 'post', user1: { fname: 'Earlier' }, createdAt: dates[2] },
      { id: 'oldest', entityId: postId, type: 'post', user1: { fname: 'Oldest' }, createdAt: dates[3] },
    ],
  } }))
  let answer
  await page.route('**/user/connection-request', route => {
    answer = route.request().postDataJSON()
    return route.fulfill({ json: { status: true, data: { status: answer.status } } })
  })
  await page.goto('/home')
  await page.getByRole('button', { name: /^Notifications/ }).click()
  const panel = page.getByRole('complementary', { name: 'Notifications' })
  const headings = panel.getByRole('heading', { level: 3 })
  await expect(headings).toHaveText(['Today', 'Yesterday', '1 Dec 2026', '30 Nov 2026'])
  for (const heading of await headings.all()) await expect(heading).toHaveCSS('border-bottom-width', '1px')
  await expect(panel.getByRole('region', { name: '1 Dec 2026' }).getByText('Earlier liked your post.')).toBeVisible()
  await expect(panel.locator('.notification-thumbnail')).toBeVisible()
  expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await panel.screenshot({ path: info.outputPath('notification-panel.png') })
  await panel.getByRole('button', { name: 'Accept', exact: true }).click()
  const both = panel.getByRole('button', { name: 'Both', exact: true })
  await expect(both).toHaveAccessibleDescription('See each other’s Personal and Professional posts.')
  await expect(both).toBeInViewport()
  await panel.screenshot({ path: info.outputPath('notification-request-audiences.png') })
  await both.click()
  await expect(panel.getByText('Accepted', { exact: true })).toBeVisible()
  expect(answer).toEqual({ connectionId: 'request-id', status: 3 })
})

test('header panels omit three-dot menus and still switch and close', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/home')
  const notifications = page.getByLabel('Notifications', { exact: true })
  const connections = page.getByLabel('Connections', { exact: true })
  const notificationsPanel = page.getByRole('complementary', { name: 'Notifications' })
  const connectionsPanel = page.getByRole('complementary', { name: 'Connection requests' })

  await notifications.click()
  const notificationHeading = notificationsPanel.locator('.panel-heading')
  await expect(notificationHeading.getByRole('heading', { name: 'Notification', exact: true })).toBeVisible()
  await notificationHeading.screenshot({ path: info.outputPath('notifications-heading.png') })
  await expect.soft(notificationHeading.getByRole('button')).toHaveCount(0, { timeout: 500 })

  await connections.click()
  await expect(notificationsPanel).toHaveCount(0)
  const connectionHeading = connectionsPanel.locator('.panel-heading')
  await expect(connectionHeading.getByRole('heading', { name: 'Connection Requests' })).toBeVisible()
  await connectionHeading.screenshot({ path: info.outputPath('connection-requests-heading.png') })
  await expect.soft(connectionHeading.getByRole('button')).toHaveCount(0, { timeout: 500 })

  await connections.click()
  await expect(connectionsPanel).toHaveCount(0)
  await notifications.click()
  await expect(notificationsPanel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(notificationsPanel).toHaveCount(0)
})

test('notifications open a real post detail link', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/connections')
  await page.getByLabel('Notifications', { exact: true }).click()
  await page.getByRole('button', { name: /Sample Member liked/ }).click()
  await expect(page).toHaveURL(new RegExp('postId=' + postId))
  await expect(page.getByText('Shared post detail', { exact: true })).toBeVisible()
  const backLink = page.getByRole('link', { name: /^Back to Feed$/i })
  await backLink.screenshot({ path: info.outputPath('back-to-feed.png') })
  await expect(backLink).toHaveCSS('text-decoration-line', 'none')
  await expect(backLink).toHaveCSS('background-image', /linear-gradient/)
  await expect(backLink).toHaveAccessibleName('Back to Feed')
  await page.keyboard.press('Tab')
  await backLink.focus()
  await expect(backLink).toHaveCSS('outline-style', 'solid')
  await expect(backLink).toHaveCSS('outline-offset', '-3px')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/home')
  await expect(page.getByRole('textbox', { name: 'Post content' })).toBeVisible()
})

const notificationCommentId = '666666666666666666666666'
async function mockCommentNotifications(page) {
  await page.route('**/user/notifications?*', (route) =>
    route.fulfill({
      json: {
        status: true,
        data: [
          {
            _id: 'comment-notice',
            type: 'comment-like',
            entityId: notificationCommentId,
            user1: { fname: 'Sample', lname: 'Member' },
          },
          {
            _id: 'thread-notice',
            type: 'thread-like',
            entityId: '777777777777777777777777',
            user1: { fname: 'Thread', lname: 'Member' },
          },
        ],
      },
    }),
  )
  await page.goto('/connections')
  await page.getByLabel('Notifications', { exact: true }).click()
}

test('comment notification resolves parent post and labels thread accurately', async ({
  page,
}, info) => {
  await mockApi(page)
  let release
  let lookups = 0
  const pending = new Promise((resolve) => {
    release = resolve
  })
  await page.route('**/user/post/comment/' + notificationCommentId, async (route) => {
    lookups++
    expect(route.request().method()).toBe('GET')
    await pending
    await route.fulfill({
      json: { status: true, data: { id: notificationCommentId, postId, isBlocked: false } },
    })
  })
  await mockCommentNotifications(page)
  await expect(
    page.getByRole('button', { name: 'Thread Member liked your thread.' }),
  ).toBeVisible()
  await page.screenshot({
    path: info.outputPath('notification-labels-after.png'),
    fullPage: true,
  })
  const row = page.getByRole('button', { name: 'Sample Member liked your comment.' })
  await row.click()
  await expect(row).toBeDisabled()
  await expect(page.getByRole('status', { name: 'Opening notification…' })).toHaveClass(
    /loading-skeleton/,
  )
  await page.screenshot({
    path: info.outputPath('notification-lookup-shimmer-after.png'),
    fullPage: true,
  })
  release()
  await expect(page).toHaveURL(new RegExp('postId=' + postId))
  await expect(page.getByText('Shared post detail', { exact: true })).toBeVisible()
  expect(lookups).toBe(1)
  await page.screenshot({
    path: info.outputPath('notification-parent-post-after.png'),
    fullPage: true,
  })
})

test('comment notification retries an HTTP lookup failure', async ({ page }, info) => {
  await mockApi(page)
  let attempts = 0
  await page.route('**/user/post/comment/' + notificationCommentId, (route) => {
    attempts++
    return route.fulfill(
      attempts === 1
        ? { status: 503, json: { status: false, message: 'Synthetic internal failure' } }
        : { json: { status: true, data: { postId } } },
    )
  })
  await mockCommentNotifications(page)
  const row = page.getByRole('button', { name: /Sample Member liked your comment/ })
  await row.click()
  await expect(page.getByRole('alert')).toHaveText(
    'Unable to open notification. Select it to retry.',
  )
  await expect(page).toHaveURL(/\/connections$/)
  await expect(row).toBeEnabled()
  await page.screenshot({
    path: info.outputPath('notification-retry-after.png'),
    fullPage: true,
  })
  await row.click()
  await expect(page.getByText('Shared post detail', { exact: true })).toBeVisible()
  expect(attempts).toBe(2)
})

test('comment notification keeps deleted content unavailable without navigating', async ({
  page,
}, info) => {
  await mockApi(page)
  await page.route('**/user/post/comment/' + notificationCommentId, (route) =>
    route.fulfill({ json: { status: true } }),
  )
  await mockCommentNotifications(page)
  const row = page.getByRole('button', { name: /Sample Member liked your comment/ })
  await row.click()
  await expect(row).toContainText('Content is no longer available.')
  await expect(row).toBeDisabled()
  await expect(page).toHaveURL(/\/connections$/)
  await page.screenshot({
    path: info.outputPath('notification-unavailable-after.png'),
    fullPage: true,
  })
})

test('chat history and offline recovery render', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/chat')
  await page.getByRole('button', { name: /Sample Member/ }).click()
  await expect(page.getByText('Hello from history')).toBeVisible()
  const star = page.getByRole('button', { name: 'Favorite chat', exact: true })
  await expect(star).toBeVisible()
  const search = page.getByRole('button', { name: 'Search messages', exact: true })
  expect((await star.boundingBox()).x).toBeLessThan((await search.boundingBox()).x)
  let finishFavorite
  const favoriteGate = new Promise(resolve => { finishFavorite = resolve })
  await page.route('**/user/chat/room/favorite', async (route) => {
    await favoriteGate
    await route.fallback()
  }, { times: 1 })
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(star).toBeEnabled()
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  const savedUnfavorite = page.waitForResponse(response =>
    response.url().endsWith('/user/chat/room/favorite') &&
    response.request().postDataJSON()?.isFavorite === false,
  )
  finishFavorite()
  await savedUnfavorite
  await expect(page.getByLabel('Send message', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Reconnect', exact: true })).toHaveCount(0)
  await expect(page.getByText('Chat is offline.', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New message', exact: true })).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Refresh conversations', exact: true }),
  ).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Delete chat', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Conversation options' }).click()
  await expect(page.getByRole('button', { name: 'Report', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Report User' })).toBeVisible()
  await page.getByRole('button', { name: 'Close Report User' }).click()
  await page.getByRole('button', { name: 'Conversation options' }).click()
  await page.getByRole('button', { name: 'Block', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Block Sample Member' })).toBeVisible()
  await page.getByRole('button', { name: 'Close Block Sample Member' }).click()
  await page.getByRole('button', { name: 'Conversation options' }).click()
  await expect(page.getByRole('button', { name: 'Delete chat', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Refresh messages', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Conversation options' }).press('Escape')
  await page.getByRole('button', { name: 'Search messages' }).click()
  const messageSearch = page.getByLabel('Search loaded messages')
  await expect(messageSearch).toBeFocused()
  await expect(messageSearch).toHaveCSS('background-clip', 'padding-box, border-box')
  const history = page.locator('.chat-history')
  const noMatches = history.getByRole('status').filter({ hasText: 'No matching messages.' })
  await messageSearch.fill('hello')
  await expect(history.getByText('Hello from history')).toBeVisible()
  await messageSearch.fill('qa-no-chat-message-16')
  await expect(history.getByText('Hello from history')).toHaveCount(0)
  await expect(noMatches).toBeVisible()
  await page.screenshot({ path: info.outputPath('1331-no-matching-messages.png'), fullPage: true })
  await messageSearch.clear()
  await expect(noMatches).toHaveCount(0)
  await expect(history.getByText('Hello from history')).toBeVisible()
  await messageSearch.fill('qa-no-chat-message-16')
  await page.getByRole('button', { name: 'Search messages' }).click()
  await expect(noMatches).toHaveCount(0)
  await expect(page.getByText('Hello from history')).toBeVisible()
  await page.getByRole('button', { name: 'Choose emoji' }).click()
  await page.locator('.chat-conversation-title .chat-identity').click()
  await expect(page.getByRole('button', { name: 'Choose emoji' })).toHaveAttribute('aria-expanded', 'false')
  const options = page.getByRole('button', { name: 'Conversation options' })
  await options.click()
  await page.locator('.chat-conversation-title .chat-identity').click()
  await expect(options).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'Choose emoji' }).click()
  const emojiSearch = page.locator('em-emoji-picker').getByRole('searchbox')
  await emojiSearch.fill('rocket')
  const rocket = page.locator('em-emoji-picker').getByRole('button', { name: '🚀', exact: true })
  await rocket.click()
  const message = page.getByLabel('Message', { exact: true })
  await expect(message).toHaveValue('🚀')
  await expect(message).toHaveAttribute('maxlength', '1200')
  await message.fill('a'.repeat(1200))
  await page.getByRole('button', { name: 'Choose emoji' }).click()
  await emojiSearch.fill('rocket')
  await rocket.click()
  await expect(page.getByText('Message is too long to add this emoji.')).toBeVisible()
  await expect(message).toHaveValue('a'.repeat(1200))
  await page.getByRole('button', { name: 'Choose emoji' }).click()
  await message.fill('😊')
  await expect(message).toHaveCSS('background-clip', 'padding-box, border-box')
  const sizes = {
    'chat-search.svg': 32.1409,
    'chat-more.svg': 32.1409,
    'chat-emoji.svg': 32,
    'chat-add.svg': 32,
    'chat-send.svg': 38,
  }
  for (const [file, size] of Object.entries(sizes)) {
    const icon = page.locator(`.chat-conversation img[src$="${file}"]`)
    await expect(icon).toBeVisible()
    const box = await icon.boundingBox()
    expect(box.width).toBeCloseTo(size, 1)
    expect(box.height).toBeCloseTo(size, 1)
    expect(await icon.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true)
  }

  await page.screenshot({ path: info.outputPath('chat-after.png'), fullPage: true })
})
test('Sign Up explains empty required fields and unchecked terms (#1472)', async ({ page }, info) => {
  const { calls } = await mockApi(page, {}, { seedSession: false })
  await page.route('**/api/v1/user/signup', route => route.fulfill({ json: {
    status: true, data: { id: me, email: 'signup@example.test' },
  } }))
  const signupRequest = (call) => call.path === 'user/signup' && call.method === 'POST'
  await page.goto('/')
  await page.getByRole('button', { name: 'Register Now', exact: true }).click()
  const submit = page.getByRole('button', { name: 'Sign Up', exact: true })
  const terms = page.getByRole('checkbox', { name: /I accept the Terms and conditions/i })
  const fields = [
    ['First Name', 'First name is required.', 'Test'],
    ['Last Name', 'Last name is required.', 'Member'],
    ['User Name', 'Username is required.', 'signup-qa'],
    ['Email address', 'Email address is required.', 'signup@example.test'],
    ['Birth date', 'Birth date is required.', '1998-08-21'],
    ['Number', 'Phone number is required.', '+12025550123'],
    ['Password', 'Password is required.', 'Synthetic-password1!'],
    ['Confirm Password', 'Confirm your password.', 'Synthetic-password1!'],
  ]
  const termsError = 'Accept the Terms and conditions to continue.'
  await expect(page.locator('.signup-field-error')).toHaveCount(0)
  await submit.click()
  for (const [name, message] of fields) {
    const field = page.getByLabel(name, { exact: true })
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(message)
    await expect(page.getByText(message, { exact: true })).toBeVisible()
  }
  await expect(terms).toHaveAccessibleDescription(termsError)
  await expect(page.getByText(termsError, { exact: true })).toBeVisible()
  expect(calls.filter(signupRequest)).toHaveLength(0)
  await page.screenshot({ path: info.outputPath('1472-empty-signup-errors.png'), fullPage: true })

  for (const [name, message, value] of fields) {
    await page.getByLabel(name, { exact: true }).fill(value)
    await expect(page.getByText(message, { exact: true })).toHaveCount(0)
  }
  await submit.click()
  await expect(page.locator('.signup-field-error')).toHaveCount(1)
  await expect(page.getByText(termsError, { exact: true })).toBeVisible()
  expect(calls.filter(signupRequest)).toHaveLength(0)

  await terms.check()
  await expect(page.getByText(termsError, { exact: true })).toHaveCount(0)
  const successfulRequest = page.waitForRequest('**/api/v1/user/signup')
  await submit.click()
  expect((await successfulRequest).postDataJSON()).toMatchObject({ email: 'signup@example.test' })
  await expect(page).toHaveURL(/\/verify-account$/)
})

test('Sign Up only shows a username toast when the username is unavailable', async ({ page }, info) => {
  const { calls } = await mockApi(page, {}, { seedSession: false })
  // Override the check endpoint and exercise the same duplicate response as the backend.
  await page.route('**/api/v1/check-user', (route) => {
    const { username } = route.request().postDataJSON()
    if (username === 'taken-qa') {
      return route.fulfill({ status: 400, json: { status: false, message: 'User already exists' } })
    }
    return route.fulfill({ json: { status: true, message: 'Success' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Register Now', exact: true }).click()
  await page.getByLabel('Email address', { exact: true }).fill('test@example.test')
  const username = page.getByLabel('User Name', { exact: true })
  const availableToast = page.getByRole('alert').filter({ hasText: 'Username is available.' })
  const availableCheck = page.waitForResponse('**/api/v1/check-user')
  await username.fill('available-qa')
  await username.press('Tab')
  expect((await availableCheck).ok()).toBe(true)
  await expect(availableToast).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('available-without-toast.png'), fullPage: true })

  await username.fill('taken-qa')
  await username.press('Tab')
  const message = 'Username is not available.'
  await expect(username).toHaveAccessibleDescription(message)
  await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible()
  await expect(availableToast).toHaveCount(0)
  expect(calls.some((call) => call.path === 'user/signup')).toBe(false)
  await page.screenshot({ path: info.outputPath('unavailable-error-toast.png'), fullPage: true })
})

test('Forgot Password validates the email and keeps API diagnostics out of the UI (#1448)', async ({ page }, info) => {
  const otpRequests = []
  const diagnostic = 'Developer diagnostic: invalid parameter on POST /api/v1/forget-password/send-otp'
  await mockApi(page, {}, { seedSession: false })
  await page.route('**/api/v1/forget-password/send-otp', route => {
    otpRequests.push(route.request().postDataJSON())
    if (otpRequests.length === 1) {
      return route.fulfill({
        status: 400,
        json: { status: false, code: 'E_MISSING_OR_INVALID_PARAMS', message: diagnostic },
      })
    }
    return route.fulfill({ json: { status: true, message: 'OTP sent successfully.' } })
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'Forgot Password?' }).click()
  const form = page.getByRole('region', { name: 'Forgot password?' })
  const email = form.getByLabel('Email Id', { exact: true })
  const submit = form.getByRole('button', { name: 'Submit', exact: true })

  await submit.click()
  await expect(form.getByRole('alert')).toHaveText('Email is required')
  expect(otpRequests).toEqual([])
  for (const invalid of ['not-an-email', 'person@example', 'first..last@example.com']) {
    await email.fill(invalid)
    await expect(form.getByRole('alert')).toHaveCount(0)
    await submit.click()
    await expect(form.getByRole('alert')).toHaveText('Enter a valid email address.')
    await expect(email).toHaveAccessibleDescription('Enter a valid email address.')
    await expect(submit).toBeEnabled()
    expect(otpRequests).toEqual([])
  }
  await form.screenshot({ path: info.outputPath('1448-invalid-email.png') })

  await email.fill('  QA+Reset@Example.COM  ')
  await expect(form.getByRole('alert')).toHaveCount(0)
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('Unable to send the verification code. Please try again.')
  await expect(page.getByText(diagnostic, { exact: true })).toHaveCount(0)
  await expect(page).toHaveURL(/\/forgot-password$/)
  expect(otpRequests).toEqual([{ email: 'qa+reset@example.com' }])

  await submit.click()
  await expect(page).toHaveURL(/\/verify-code$/)
  await expect(page.getByLabel('OTP digit 1')).toBeVisible()
  expect(otpRequests).toEqual([{ email: 'qa+reset@example.com' }, { email: 'qa+reset@example.com' }])
})

test('Forgot Password distinguishes a missing account from an OTP send failure', async ({ page }, info) => {
  await mockApi(page, {}, { seedSession: false })
  const deliveryError = 'Mail transport failed.'
  const requests = []
  await page.route('**/api/v1/forget-password/send-otp', (route) => {
    const { email } = route.request().postDataJSON()
    requests.push(email)
    if (email === 'missing@example.test') {
      return route.fulfill({ json: { status: false, message: 'User not found with email' } })
    }
    return route.fulfill({ status: 400, json: { status: false, message: deliveryError } })
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'Forgot Password?' }).click()
  const email = page.getByLabel('Email Id', { exact: true })
  const submit = page.getByRole('button', { name: 'Submit', exact: true })
  const retry = page.getByRole('alert').filter({ hasText: 'Unable to send the verification code. Please try again.' })

  await email.fill('missing@example.test')
  await submit.click()
  const noAccount = page.getByRole('alert').filter({ hasText: 'No account found for this email.' })
  await expect(noAccount).toBeVisible()
  await expect(retry).toHaveCount(0)
  await expect(page).toHaveURL(/\/forgot-password$/)
  await page.screenshot({ path: info.outputPath('forgot-password-account-not-found.png'), fullPage: true })

  await email.fill('delivery-failure@example.test')
  await submit.click()
  await expect(retry).toBeVisible()
  await expect(page.getByText(deliveryError, { exact: true })).toHaveCount(0)
  await expect(page).toHaveURL(/\/forgot-password$/)
  await expect(submit).toBeEnabled()
  expect(requests).toEqual(['missing@example.test', 'delivery-failure@example.test'])
})

test('contact form offers email composition without displaying the mailbox or draft instructions', async ({
  page,
}, info) => {
  await page.route('**/api/v1/user/profile/admin', (route) =>
    route.fulfill({
      json: { status: true, data: { contactHTML: '<p>Email primary@example.invalid</p>' } },
    }),
  )
  await page.goto('/contact-us')
  await expect(page.getByRole('button', { name: 'Open email app' })).toBeEnabled()
  await page.screenshot({ path: info.outputPath('1329-contact-copy.png'), fullPage: true })
  await expect(page.getByText('primary@example.invalid')).toHaveCount(0)
  await expect(page.getByText('Opens your email app with a draft.', { exact: false })).toHaveCount(0)
})

test('contact form labels are visible and aligned with the left edge of their fields', async ({
  page,
}, info) => {
  await page.route('**/api/v1/user/profile/admin', (route) =>
    route.fulfill({ json: { status: true } }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Forgot Password?' }).click()
  await page.getByRole('link', { name: 'Contact Us' }).click()

  for (const labelText of ['Name or Username', 'Email', 'Message']) {
    const label = page.locator('label').getByText(labelText, { exact: true })
    const field = page.getByLabel(labelText, { exact: true })
    await expect(label).toBeInViewport()
    await expect(label).toHaveCSS('text-align', 'start')
    const labelBox = await label.boundingBox()
    const fieldBox = await field.boundingBox()
    expect(labelBox.width).toBeGreaterThan(1)
    expect(labelBox.x).toBeCloseTo(fieldBox.x, 0)
    expect(labelBox.y + labelBox.height).toBeLessThan(fieldBox.y)
  }

  await page.screenshot({ path: info.outputPath('1329-contact-left-aligned-labels.png'), fullPage: true })
})

test('contact form keeps its dark fields when Chrome autofills name and email', async ({ page }, info) => {
  await page.route('**/api/v1/user/profile/admin', (route) =>
    route.fulfill({ json: { status: true } }),
  )
  await page.goto('/contact-us')
  const name = page.getByLabel('Name or Username')
  const email = page.getByLabel('Email', { exact: true })
  await email.waitFor()

  const session = await page.context().newCDPSession(page)
  const { root } = await session.send('DOM.getDocument')
  const { nodeId } = await session.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: '#contact-email',
  })
  const { node } = await session.send('DOM.describeNode', { nodeId })
  await session.send('Autofill.trigger', {
    fieldId: node.backendNodeId,
    address: {
      fields: [
        { name: 'NAME_FULL', value: 'QA Example' },
        { name: 'EMAIL_ADDRESS', value: 'qa@example.invalid' },
      ],
    },
  })

  await expect(email).toHaveValue('qa@example.invalid')
  await expect(email).toHaveCSS('-webkit-text-fill-color', 'rgb(255, 255, 255)')
  await expect(email).toHaveCSS('box-shadow', 'rgb(27, 27, 27) 0px 0px 0px 1000px inset')
  await expect(name).toHaveValue('QA Example')
  await expect(name).toHaveCSS('-webkit-text-fill-color', 'rgb(255, 255, 255)')
  await expect(name).toHaveCSS('box-shadow', 'rgb(27, 27, 27) 0px 0px 0px 1000px inset')
  await name.focus()
  await expect(name).toHaveCSS('border-top-color', 'rgb(255, 79, 104)')
  await expect(name).toHaveCSS(
    'box-shadow',
    'rgb(27, 27, 27) 0px 0px 0px 1000px inset, rgba(255, 79, 104, 0.2) 0px 0px 0px 2px',
  )
  await page.screenshot({ path: info.outputPath('1329-contact-autofill-after.png'), fullPage: true })
})

test('signed-out password recovery can compose support email when contact details are empty', async ({
  page,
}, info) => {
  await page.route('**/api/v1/user/profile/admin', (route) =>
    route.fulfill({ json: { status: true } }),
  )
  const directSubmissions = []
  await page.route('**/api/v1/contact-us', (route) => {
    directSubmissions.push(route.request().method())
    return route.abort()
  })
  const session = await page.context().newCDPSession(page)
  await session.send('Page.enable')
  const draftUrls = []
  session.on('Page.frameRequestedNavigation', ({ url }) => {
    if (url.startsWith('mailto:')) draftUrls.push(url)
  })
  await page.goto('/forgot-password')
  await page.getByRole('link', { name: 'Contact Us' }).click()
  await expect(page.getByRole('button', { name: 'Open email app' })).toBeEnabled()
  await expect(page.getByText('support@example.invalid')).toHaveCount(0)

  const name = page.getByLabel('Name or Username')
  const email = page.getByLabel('Email', { exact: true })
  const message = page.getByLabel('Message', { exact: true })
  await name.fill('QA Example')
  await email.fill('invalid')
  await message.fill('Help with signing in')
  const submit = page.getByRole('button', { name: 'Open email app' })
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(email).toBeFocused()
  expect(draftUrls).toHaveLength(0)
  await expect(name).toHaveValue('QA Example')
  await expect(email).toHaveValue('invalid')
  await expect(message).toHaveValue('Help with signing in')

  await email.fill('qa@example.invalid')
  await page.screenshot({ path: info.outputPath('1329-contact-with-fallback.png'), fullPage: true })
  await submit.click()
  await expect.poll(() => draftUrls.length).toBe(1)
  const draft = new URL(draftUrls[0])
  expect(draft.pathname).toBe('support@example.invalid')
  expect(draft.searchParams.get('subject')).toBe('SocialKNKT support request')
  expect(draft.searchParams.get('body')).toBe(
    'Name: QA Example\nEmail: qa@example.invalid\n\nHelp with signing in',
  )
  expect(directSubmissions).toHaveLength(0)
  await expect(name).toHaveValue('')
  await expect(email).toHaveValue('')
  await expect(message).toHaveValue('')
  await page.screenshot({ path: info.outputPath('1329-contact-reset-after-draft.png'), fullPage: true })
})

test('profile report keeps a failed draft and retries through the user-report endpoint', async ({
  page,
}, info) => {
  const { calls } = await mockApi(page)
  let attempts = 0
  await page.route('**/user/chat/report', async (route) => {
    attempts++
    if (attempts === 1) {
      await route.fulfill({ status: 500, json: { status: false } })
    } else {
      await route.fallback()
    }
  })
  await page.goto(`/profile?userId=${other}`)
  await page.getByRole('button', { name: 'More profile actions' }).click()
  await page.getByRole('button', { name: 'Report', exact: true }).click()
  await page.getByLabel('Report description').fill('Synthetic report for browser verification')
  await page.getByRole('dialog').getByRole('button', { name: 'Report', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Unable to report' })).toBeVisible()
  await expect(page.getByLabel('Report description')).toHaveValue(
    'Synthetic report for browser verification',
  )
  await page.screenshot({ path: info.outputPath('report-retry-after.png'), fullPage: true })
  await page.getByRole('dialog').getByRole('button', { name: 'Report', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(calls.find((call) => call.path === 'user/chat/report').body).toEqual({
    userId: other,
    description: 'Synthetic report for browser verification',
  })
})

test('pronunciation editor saves and clears using the mobile contract', async ({
  page,
}, info) => {
  const { calls } = await mockApi(page)
  await page.goto('/edit-profile')
  await page.getByRole('button', { name: 'Name Pronunciation', exact: true }).click()
  await page.getByLabel('Phonetic spelling', { exact: true }).fill('Test')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Profile saved.')).toBeVisible()
  await page.getByLabel('Phonetic spelling', { exact: true }).clear()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(() => calls.filter((call) => call.path === 'user/complete-profile').length)
    .toBe(2)
  expect(calls.filter((call) => call.path === 'user/complete-profile').at(-1).body).toEqual({
    phonetic_spelling: '',
    record_name: '',
  })
  await page.screenshot({
    path: info.outputPath('pronunciation-editor-after.png'),
    fullPage: true,
  })
})

test('onboarding media saves profile photo and banner without publishing feed content', async ({
  page,
}, info) => {
  const { calls } = await mockApi(page)
  let uploads = 0
  await page.route('**/upload/sign?*', (route) =>
    route.fulfill({
      json: {
        status: true,
        data: 'http://127.0.0.1:5175/synthetic-upload/image.png?signature=test',
      },
    }),
  )
  await page.route('**/synthetic-upload/**', (route) => {
    if (route.request().method() === 'PUT') uploads++
    return route.fulfill({ status: 200, body: '' })
  })
  await page.goto('/add-media')
  const file = {
    name: 'profile.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  }
  await page.getByLabel('Profile Picture', { exact: true }).setInputFiles(file)
  await page
    .getByLabel('Banner', { exact: true })
    .setInputFiles({ ...file, name: 'banner.png' })
  await expect(page.getByLabel('Select Photo')).toBeEnabled()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy()
  await page.screenshot({ path: info.outputPath('onboarding-media-after.png'), fullPage: true })
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/\/home$/)
  expect(uploads).toBe(2)
  expect(
    calls.find((call) => call.path === 'user/profile' && call.method === 'PUT').body,
  ).toMatchObject({
    image: 'http://127.0.0.1:5175/synthetic-upload/image.png',
    bio: 'Original bio',
  })
  expect(calls.find((call) => call.path === 'user/update-banner-image').body).toEqual({
    banner_image: 'http://127.0.0.1:5175/synthetic-upload/image.png',
  })
  expect(calls.some((call) => call.path === 'user/post' && call.method === 'POST')).toBe(false)
})

test('private profile shows the mobile lock state without content requests', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  await page.route('**/user/profile/get-other-user-profile**', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ status: true, data: {
      id: other, fname: 'Private', lname: 'Member', username: 'private_member',
      profileType: 2, bio: 'Profile bio stays visible', personalConnection: null,
    } }),
  }))
  await page.goto(`/profile?userId=${other}`)
  const locked = page.getByRole('region', { name: 'Private account' })
  await expect(locked).toBeVisible()
  await expect(locked).toContainText('This account is private, to see the content connect with @private_member')
  const icon = locked.locator('img')
  expect(await icon.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true)
  for (const tab of ['Media', 'Posts', 'All']) {
    await page.getByRole('button', { name: tab, exact: true }).click()
    await expect(locked).toBeVisible()
  }
  expect(calls.filter(call => /get-all-other/.test(call.path))).toHaveLength(0)
  const stateBox = await locked.boundingBox()
  const iconBox = await icon.boundingBox()
  const copyBox = await locked.locator('p').boundingBox()
  expect(Math.abs((iconBox.y + copyBox.y + copyBox.height) / 2 -
    (stateBox.y + stateBox.height / 2))).toBeLessThan(2)
  expect(stateBox.height).toBeGreaterThanOrEqual(320)
  await expect(page.getByText('Retry posts', { exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('private-profile.png'), fullPage: true })
})

test('duplicate connection request shows backend toast without inline error', async ({ page }, info) => {
  await mockApi(page)
  await page.route('**/user/connection-request', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await route.fulfill({ json: { status: false, message: 'Request already exists' } })
  })
  await page.goto('/connections')
  const button = page.getByRole('button', { name: 'Add Professional' })
  await button.click()
  await expect(page.getByRole('alert')).toHaveText('Request already exists')
  await expect(page.locator('.Toastify__toast-container--top-center')).toBeVisible()
  await expect(page.locator('.connection-row [role="alert"]')).toHaveCount(0)
  await expect(button).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Request sent' })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('connection-error-toast.png'), fullPage: true })
})

test('other profile explains when no posts are available to the viewer (#1445)', async ({ page }, info) => {
  await mockApi(page)
  let totalPosts = 1
  let hasPersonalConnection = false
  await page.route('**/user/profile/get-other-user-profile', route => route.fulfill({ json: {
    status: true, data: {
      id: other, fname: 'QA', lname: 'Personal', username: 'qa_personal', profileType: 1,
      postCount: totalPosts, personalConnection: hasPersonalConnection ? relationId : null,
    },
  } }))
  await page.route('**/user/post/get-all-other-user-post', route => route.fulfill({ json: {
    status: true, data: hasPersonalConnection
      ? [{ id: postId, userId: other, fname: 'QA', mediaType: 'text', description: 'Visible Personal post' }]
      : [],
  } }))

  await page.goto('/profile?userId=' + other)
  const postCount = page.locator('.settings-stats strong').first()
  const visiblePosts = page.getByRole('region', { name: 'Profile posts', exact: true })
  const empty = visiblePosts.getByRole('heading', { name: 'No posts available to you', exact: true })
  await expect(postCount).toHaveText('1')
  await expect(empty).toBeVisible()
  await page.getByRole('button', { name: 'Posts', exact: true }).click()
  await expect(empty).toBeVisible()
  await expect(visiblePosts.getByText('This user hasn’t shared any posts yet.')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('1445-no-viewable-posts.png') })

  await page.getByRole('button', { name: 'Media', exact: true }).click()
  await expect(page.getByText('No media or flicks available yet.', { exact: true })).toBeVisible()
  await expect(postCount).toHaveText('1')

  hasPersonalConnection = true
  await page.reload()
  await expect(visiblePosts.getByText('Visible Personal post', { exact: true })).toBeVisible()
  await expect(empty).toHaveCount(0)

  totalPosts = 0
  hasPersonalConnection = false
  await page.reload()
  await expect(postCount).toHaveText('0')
  await expect(visiblePosts.getByText('This user hasn’t shared any posts yet.', { exact: true })).toBeVisible()
})

test('accepted private profile loads mobile audience API and locks unaccepted filter', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  const contentCalls = []
  await page.route('**/user/profile/get-other-user-profile**', route => route.fulfill({ json: {
    status: true, data: { id: other, fname: 'Private', lname: 'Member', profileType: 2, personalConnection: relationId },
  } }))
  await page.route('**/user/profile/posts?**', route => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams)
    contentCalls.push(query)
    return route.fulfill({ json: { status: true, data: [{
      _id: postId, userId: other, fname: 'Private', lname: 'Member', postType: 2,
      description: 'Accepted personal content', mediaType: 'text', likeCount: 0, commentCount: 0,
    }] } })
  })
  await page.goto(`/profile?userId=${other}`)
  await expect(page.getByText('Accepted personal content', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Private account' })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('connected-private-profile.png'), fullPage: true })
  await page.getByRole('button', { name: 'Posts', exact: true }).click()
  await page.getByRole('tab', { name: 'Professional', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Private account' })).toBeVisible()
  await page.getByRole('tab', { name: 'Personal', exact: true }).click()
  await expect(page.getByText('Accepted personal content', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Media', exact: true }).click()
  await expect(page.getByText('No records found', { exact: true })).toBeVisible()
  expect(contentCalls.length).toBeGreaterThan(2)
  expect(contentCalls.every(query => query.userId === other && query.postType === '2' && query.media === 'false')).toBe(true)
  expect(calls.filter(call => /get-all-other/.test(call.path))).toHaveLength(0)
})

test('profile manage connection uses an anchored dropdown and confirms removal', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  await page.goto(`/profile?userId=${other}`)
  const trigger = page.getByRole('button', { name: 'Manage Connection', exact: true })
  await trigger.click()
  const menu = page.getByRole('menu', { name: 'Manage Connection' })
  await expect(menu).toBeVisible()
  await expect(menu).toHaveClass(/connection-type-menu/)
  await expect(menu).toHaveCSS('background-color', 'rgb(21, 21, 21)')
  await expect(menu).toHaveCSS('border-radius', '4px')
  const firstOption = menu.getByRole('menuitem').first()
  await expect(firstOption).toHaveCSS('height', '52px')
  await expect(firstOption).toHaveCSS('border-radius', '0px')
  await expect(firstOption).toHaveCSS('border-bottom-width', '1px')
  await expect(menu.getByRole('menuitem').last()).toHaveCSS('border-bottom-width', '0px')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Remove Personal', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Add Professional', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Remove Both', exact: true })).toHaveCount(0)
  const buttonBox = await trigger.boundingBox()
  const menuBox = await menu.boundingBox()
  expect(menuBox.y).toBeGreaterThanOrEqual(buttonBox.y + buttonBox.height)
  await expect(menu).toBeInViewport()
  await page.screenshot({ path: info.outputPath('profile-connection-dropdown.png'), fullPage: true })
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Remove Personal', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Remove Connection' })
  await expect(dialog).toContainText('Are you sure you want to remove this connection?')
  expect(calls.filter(c => c.method === 'DELETE')).toHaveLength(0)
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(calls.find(c => c.method === 'DELETE' && c.path === 'user/connection-request').body).toEqual({ connectionId: relationId, connectionType: 'personal' })
})

test('pending profile connection request cannot be dismissed and resubmitted', async ({ page }) => {
  await mockApi(page)
  let release
  let sends = 0
  const pendingResponse = new Promise(resolve => { release = resolve })
  await page.route('**/user/connection-request', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    sends++
    await pendingResponse
    await route.fulfill({ json: { status: true, data: {} } })
  })
  await page.goto(`/profile?userId=${other}`)
  const trigger = page.getByRole('button', { name: 'Manage Connection', exact: true })
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Add Professional', exact: true }).click()
  await expect(trigger).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByText('Bio', { exact: true }).click()
  await expect(page.getByRole('menu', { name: 'Manage Connection' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Add Professional' })).toBeDisabled()
  expect(sends).toBe(1)
  release()
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('search post and media audience tabs preserve all preview results', async ({ page }, info) => {
  await mockApi(page)
  await page.route('**/user/search?**', route => {
    const people = new URL(route.request().url()).searchParams.get('type') === 'people'
    return route.fulfill({ json: { status: true, data: people ? [] : [
      { _id: postId, postType: 2, description: 'Personal search result', fname: 'Personal', mediaType: 'image', media: '/assets/logo_icons/profile_alt.avif' },
      { _id: other, postType: 1, description: 'Professional search result', fname: 'Professional', mediaType: 'image', media: '/assets/logo_icons/profile_alt.avif' },
    ] } })
  })
  await page.goto('/search?q=Sample&type=posts')
  await expect(page.getByText('Personal search result', { exact: true })).toBeVisible()
  await page.getByRole('navigation', { name: 'Post audience' }).getByRole('button', { name: 'Professional', exact: true }).click()
  await expect(page.getByText('Personal search result', { exact: true })).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Result categories' }).getByRole('button', { name: 'All', exact: true }).click()
  await expect(page.getByText('Personal search result', { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('search-all-after.png'), fullPage: true })
  await page.getByRole('navigation', { name: 'Result categories' }).getByRole('button', { name: 'Media', exact: true }).click()
  await expect(page.getByRole('link', { name: 'View post by Personal' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Post audience' }).getByRole('button', { name: 'Professional', exact: true }).click()
  await expect(page.getByRole('link', { name: 'View post by Personal' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'View post by Professional' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('search-media-after.png'), fullPage: true })
})

test('Search All and Posts find text-only captions without showing them in Media', async ({ page }, info) => {
  await mockApi(page)
  const text = [
    { _id: postId, postType: 1, fname: 'Aman', mediaType: '', description: 'QA Dec 16 — text-only regression' },
    { _id: other, postType: 3, fname: 'Sample', mediaType: '', description: 'QA Dec 16 — shared post, both audiences' },
  ]
  await page.route('**/user/search?*', route => {
    const params = new URL(route.request().url()).searchParams
    const query = params.get('q')
    const data = params.get('type') === 'feeds' && params.get('includeTextPosts') === 'true'
      ? text.filter(post => post.description.includes(query))
      : []
    return route.fulfill({ json: { status: true, data } })
  })

  await page.goto('/search?q=QA+Dec+16&type=all')
  const results = page.getByRole('region', { name: 'Posts', exact: true })
  const categories = page.getByRole('navigation', { name: 'Result categories' })
  const regression = results.getByText(text[0].description, { exact: true })
  const shared = results.getByText(text[1].description, { exact: true })
  await expect(regression).toBeVisible()
  await expect(shared).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Media', exact: true })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('text-posts-search-all.png') })
  await categories.getByRole('button', { name: 'Posts', exact: true }).click()
  await expect(regression).toBeVisible()
  await expect(shared).toBeVisible()

  const input = page.getByLabel('Search people, posts and media')
  await input.fill('text-only regression')
  await input.press('Enter')
  await expect(page).toHaveURL(/type=posts$/)
  await expect(regression).toBeVisible()
  await expect(shared).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('text-posts-partial.png') })
  await categories.getByRole('button', { name: 'Media', exact: true }).click()
  await expect(page.getByText('No media found.')).toBeVisible()
})

test('Search reports another member’s post from the three-dot menu (#1435)', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  const query = 'QA test image'
  await page.route('**/user/search?*', route => {
    const params = new URL(route.request().url()).searchParams
    const data = params.get('type') === 'feeds' && params.get('q') === query ? [
      {
        _id: postId, userId: other, fname: 'SK', lname: 'Aman Two', description: query,
        mediaType: 'image', media: '/assets/logo_icons/profile_alt.avif',
      },
      { _id: relationId, userId: me, fname: 'Test', description: 'My own QA test image' },
    ] : []
    return route.fulfill({ json: { status: true, data } })
  })

  await page.goto('/home')
  await page.getByLabel('Search', { exact: true }).click()
  const search = page.getByLabel('Search people, posts and media')
  await search.fill(query)
  await search.press('Enter')

  const results = page.getByRole('region', { name: 'Posts', exact: true })
  const post = results.getByRole('article').filter({ has: page.getByText(query, { exact: true }) })
  const actions = post.locator('.post-actions').getByRole('button')
  await expect(actions).toHaveText(['0 Like', '0 Comments', 'Share'])
  await page.getByRole('navigation', { name: 'Result categories' })
    .getByRole('button', { name: 'Posts', exact: true }).click()
  await expect(page).toHaveURL(/type=posts$/)
  await expect(actions).toHaveText(['0 Like', '0 Comments', 'Share'])

  await post.getByRole('button', { name: 'More options' }).click()
  const report = post.getByRole('menuitem', { name: 'Report', exact: true })
  await expect(report).toBeVisible()
  await post.screenshot({ path: info.outputPath('1435-search-report-menu.png') })
  await report.click()
  const dialog = page.getByRole('dialog', { name: 'Report Post' })
  const submit = dialog.getByRole('button', { name: 'Post', exact: true })
  await dialog.screenshot({ path: info.outputPath('1439-no-reason.png') })
  await expect(submit).toBeDisabled()
  await dialog.getByRole('radio', { name: 'Other', exact: true }).check()
  const description = dialog.getByRole('textbox', { name: 'Report description' })
  await expect(submit).toBeDisabled()
  await description.fill('   ')
  await expect(submit).toBeDisabled()
  await description.fill('  Synthetic explanation  ')
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(dialog).toBeHidden()
  expect(calls.find(call => call.path === 'user/post/report')?.body).toEqual({
    postId,
    description: 'Synthetic explanation',
  })

  const ownPost = results.getByRole('article').filter({ hasText: 'My own QA test image' })
  await ownPost.getByRole('button', { name: 'More options' }).click()
  await expect(ownPost.getByRole('menuitem', { name: 'Delete Post' })).toBeVisible()
  await expect(ownPost.getByRole('menuitem', { name: 'Report' })).toHaveCount(0)
})

test('Media search finds a Flick by caption and opens its video', async ({ page }, info) => {
  await mockApi(page)
  const caption = 'flicks test 5'
  const flick = {
    _id: postId, description: caption, fname: 'Sample', postType: 1,
    mediaType: 'flicks', media: '/search-caption-flick.webm',
  }
  await page.route('**/search-caption-flick.webm', route =>
    route.fulfill({ path: 'tests/e2e/media/flick-preview.webm', contentType: 'video/webm' }))
  await page.route('**/user/search?*', route => {
    const query = new URL(route.request().url()).searchParams
    const matches = query.get('q') === caption && query.get('type') === 'feeds' &&
      query.get('media') === 'true' && query.get('includeFlicks') === 'true'
    return route.fulfill({ json: { status: true, data: matches ? [flick] : [] } })
  })
  await page.route(`**/user/post/${postId}`, route => route.fulfill({ json: { status: true, data: flick } }))

  await page.goto('/search?q=flicks+test+5&type=media')
  const result = page.getByRole('link', { name: 'View Flick: flicks test 5' })
  await expect(result.locator('video')).toHaveAttribute('src', flick.media)
  await page.screenshot({ path: info.outputPath('media-search-flick.png') })
  await result.click()
  await expect(page.getByText(caption, { exact: true })).toBeVisible()
  const video = page.getByLabel("Sample's video")
  await expect(video).toHaveAttribute('src', flick.media)
  await expect(video).toHaveAttribute('controls', '')
})

test('search See All and selected categories use the design gradient', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/search?q=Sample&type=all')
  const categories = page.getByRole('navigation', { name: 'Result categories' })
  const all = categories.getByRole('button', { name: 'All', exact: true })
  await expect(all).toHaveCSS('background-image', /linear-gradient.*255, 103, 54.*255, 25, 215.*115, 93, 208/)
  await expect(all).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const people = page.getByRole('region', { name: 'People', exact: true })
  const seeAll = people.getByRole('button', { name: 'See All', exact: true })
  await expect(seeAll).toHaveCSS('background-image', /linear-gradient.*255, 103, 54.*255, 25, 215.*115, 93, 208/)
  await seeAll.focus()
  await expect(seeAll).toHaveCSS('outline-color', 'rgb(255, 25, 215)')
  await page.screenshot({ path: info.outputPath('search-colors-all.png'), fullPage: true })
  await seeAll.press('Enter')
  await expect(categories.getByRole('button', { name: 'People', exact: true })).toHaveCSS('background-image', /linear-gradient.*255, 103, 54.*255, 25, 215.*115, 93, 208/)
  await expect(all).toHaveCSS('color', 'rgb(208, 208, 208)')
  await page.screenshot({ path: info.outputPath('search-colors-people.png'), fullPage: true })
})

for (const kind of ['posts', 'media']) {
  test(`search ${kind} pagination deduplicates pages and stops after the last page`, async ({ page }) => {
    await mockApi(page)
    const rows = Array.from({ length: 22 }, (_, index) => ({
      _id: (index + 100).toString(16).padStart(24, '0'),
      userId: other,
      fname: 'Pagination',
      lname: 'Fixture',
      postType: 2,
      description: `Pagination item ${index}`,
      mediaType: 'image',
      media: '/assets/logo_icons/profile_alt.avif',
      likeCount: 0,
      commentCount: 0,
    }))
    const batches = [rows.slice(0, 10), rows.slice(9, 19), rows.slice(19)]
    const requests = []
    let releaseSecondPage
    const secondPage = new Promise(resolve => { releaseSecondPage = resolve })
    await page.route('**/user/search?**', async route => {
      const query = Object.fromEntries(new URL(route.request().url()).searchParams)
      if (query.type === 'people') return route.fulfill({ json: { status: true, data: [] } })
      if (kind === 'media' ? query.includeFlicks === 'true' : query.includeTextPosts === 'true') requests.push(query)
      if (query.page === '1') await secondPage
      return route.fulfill({ json: { status: true, data: batches[Number(query.page)] || [] } })
    })
    await page.goto('/search?q=Pagination&type=all')
    const heading = kind === 'posts' ? 'Posts' : 'Media'
    await page.getByRole('heading', { name: heading, exact: true })
      .locator('..').getByRole('button', { name: 'See All', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`type=${kind}$`))
    const items = page.locator(kind === 'posts' ? '.search-items > .feed-post' : '.search-media > a')
    await expect(items).toHaveCount(10)
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect.poll(() => requests.map(query => query.page)).toEqual(['0', '1'])
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(100)
    }
    expect(requests.map(query => query.page)).toEqual(['0', '1'])
    await expect(items).toHaveCount(10)
    releaseSecondPage()
    await expect.poll(() => items.count()).toBeGreaterThanOrEqual(19)
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(items).toHaveCount(22)
    await expect(page.locator('[data-pagination-sentinel]')).toHaveCount(0)
    const identities = kind === 'posts'
      ? await items.locator('.post-copy').allTextContents()
      : await items.evaluateAll(elements => elements.map(element => element.getAttribute('href')))
    expect(identities).toHaveLength(22)
    expect(new Set(identities).size).toBe(22)
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(100)
    }
    expect(requests.map(query => query.page)).toEqual(['0', '1', '2'])
    expect(requests.every(query => query.q === 'Pagination' && query.limit === '10' && query.media === 'true' && query.type === 'feeds')).toBe(true)
  })
}

for (const [type, label, query, resultName, result] of [
  ['people', 'People', 'Aman', 'Aman QA', { _id: other, fname: 'Aman', lname: 'QA' }],
  ['media', 'Media', 'flicks test 5', 'View Flick: flicks test 5', {
    _id: postId, fname: 'Sample', description: 'flicks test 5', mediaType: 'flicks',
    thumbnail: '/assets/logo_icons/profile_alt.avif',
  }],
]) {
  test(`clearing ${label} search removes the URL query and keeps it cleared on refresh`, async ({ page }, info) => {
    await mockApi(page)
    const requests = []
    await page.route('**/user/search?*', route => {
      const q = new URL(route.request().url()).searchParams.get('q')
      requests.push(q)
      return route.fulfill({ json: { status: true, data: q === query ? [result] : [] } })
    })
    await page.goto('/home')
    await page.goto('/search?' + new URLSearchParams({ q: query, type }))
    const input = page.getByLabel('Search people, posts and media')
    const clear = page.getByRole('button', { name: 'Clear search', exact: true })
    const match = page.getByRole('link', { name: resultName, exact: true })
    const category = page.getByRole('navigation', { name: 'Result categories' }).getByRole('button', { name: label, exact: true })
    await expect(match).toBeVisible()
    await expect(input).toHaveValue(query)
    await input.focus()
    await expect(page.getByRole('search')).toHaveCSS('background-image', /linear-gradient.*255, 103, 54/)
    await expect(clear.locator('span')).toHaveCSS('background-color', 'rgb(119, 119, 119)')
    await page.screenshot({ path: info.outputPath('before-clear.png') })

    await clear.click()
    await expect(input).toHaveValue('')
    await expect(input).toBeFocused()
    await expect(clear).toHaveCount(0)
    await expect(page).toHaveURL(`/search?type=${type}`)
    await expect(category).toHaveAttribute('aria-pressed', 'true')
    await expect(match).toHaveCount(0)

    await page.reload()
    await expect(page).toHaveURL(`/search?type=${type}`)
    await expect(input).toHaveValue('')
    await expect(category).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('status').filter({ hasText: 'Use the search bar' })).toBeVisible()
    expect(requests).toEqual([query])
    await page.screenshot({ path: info.outputPath('after-refresh.png') })

    await input.fill('Unsubmitted draft')
    await clear.press('Enter')
    await expect(input).toHaveValue('')
    await expect(input).toBeFocused()
    await page.goBack()
    await expect(page).toHaveURL('/home')
  })
}

test('search Connect directly sends initial request with top error feedback', async ({ page }, info) => {
  await mockApi(page)
  const submissions = []
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/user/connection-request', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    submissions.push(route.request().postDataJSON())
    if (submissions.length === 1) {
      return route.fulfill({ json: { status: false, message: 'Request already exists' } })
    }
    await pending
    return route.fulfill({ json: { status: true, data: {} } })
  })
  await page.goto('/search?q=Sample&type=people')
  const connect = page.getByRole('button', { name: 'Connect', exact: true })
  await connect.click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Request already exists', { exact: true })).toBeVisible()
  await expect(page.locator('.Toastify__toast-container--top-center')).toBeVisible()
  await expect(connect).toBeEnabled()
  await connect.focus()
  await connect.press('Enter')
  await expect(connect).toBeDisabled()
  await connect.press('Enter')
  expect(submissions).toEqual([
    { connectUserId: other, connectionType: 'initial' },
    { connectUserId: other, connectionType: 'initial' },
  ])
  release()
  await expect(page.getByRole('button', { name: 'Request sent', exact: true })).toBeDisabled()
  await expect(page.getByText('Connection request sent successfully.', { exact: true })).toBeVisible()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(submissions).toHaveLength(2)
  await page.screenshot({ path: info.outputPath('search-direct-connect.png'), fullPage: true })
})

test('search pending request remains locked across tab and query navigation', async ({ page }) => {
  await mockApi(page)
  let release
  const pending = new Promise(resolve => { release = resolve })
  const submissions = []
  await page.route('**/user/connection-request', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    submissions.push(route.request().postDataJSON())
    await pending
    return route.fulfill({ json: { status: true, data: {} } })
  })
  await page.goto('/search?q=Sample&type=people')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect.poll(() => submissions.length).toBe(1)
  const tabs = page.getByRole('navigation', { name: 'Result categories' })
  await tabs.getByRole('button', { name: 'Posts', exact: true }).click()
  await tabs.getByRole('button', { name: 'People', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeDisabled()
  await page.getByLabel('Search people, posts and media').fill('Another')
  await page.getByRole('button', { name: 'Submit search' }).click()
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeDisabled()
  release()
  await expect(page.getByRole('button', { name: 'Request sent', exact: true })).toBeDisabled()
  expect(submissions).toEqual([{ connectUserId: other, connectionType: 'initial' }])
})


for (const section of ['Basic Details', 'Work Experience', 'Education', 'Location', 'Name Pronunciation']) {
  test(`edit profile ${section} actions align and save feedback stays at top`, async ({ page }, info) => {
    const { calls } = await mockApi(page, {
      workExperiences: [{ jobTitle: 'Engineer', companyName: 'Example', currentlyWorking: true }],
      educations: [{ school: 'Example School', degree: 'Degree', currentlyStudying: true }],
      places: [{ countryId: 'country', stateId: 'state', cityId: 'city', currentlyLiving: true }],
    })
    let releaseSave
    const gate = new Promise(resolve => { releaseSave = resolve })
    await page.route(/\/user\/(profile|complete-profile)$/, async route => {
      if (['PUT', 'POST'].includes(route.request().method())) await gate
      await route.fallback()
    })
    await page.goto('/edit-profile')
    if (section !== 'Basic Details') {
      await page.getByRole('button', { name: section, exact: true }).click()
    }
    const collections = ['Work Experience', 'Education', 'Location']
    if (collections.includes(section)) await page.getByRole('button', { name: 'Edit entry 1', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
    const edit = async () => {
      if (collections.includes(section)) {
        await page.getByRole('button', { name: 'Remove entry 1', exact: true }).click()
      } else {
        const label = section === 'Basic Details' ? 'First Name' : 'Phonetic spelling'
        await page.getByLabel(label, { exact: true }).fill('Updated')
      }
    }
    await edit()
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true })
    const save = page.getByRole('button', { name: 'Save', exact: true })
    await cancel.click()
    expect(calls.filter(call => call.path === 'user/profile' || call.path === 'user/complete-profile')).toHaveLength(0)
    if (collections.includes(section)) {
      await expect(page.getByRole('button', { name: 'Remove entry 1' })).toBeVisible()
    } else {
      await expect(page.getByLabel(section === 'Basic Details' ? 'First Name' : 'Phonetic spelling', { exact: true })).not.toHaveValue('Updated')
    }
    await edit()
    await save.scrollIntoViewIfNeeded()
    const cancelBox = await cancel.boundingBox()
    const saveBox = await save.boundingBox()
    expect(Math.abs(cancelBox.y - saveBox.y)).toBeLessThan(1)
    expect(cancelBox.height).toBe(saveBox.height)
    expect(cancelBox.x).toBeGreaterThanOrEqual(0)
    expect(saveBox.x + saveBox.width).toBeLessThanOrEqual(page.viewportSize().width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath('actions-before-save.png') })
    await save.click()
    const saving = page.getByRole('button', { name: 'Saving…', exact: true })
    await expect(saving).toBeDisabled()
    await expect(cancel).toBeDisabled()
    await expect(saving).toHaveCSS('cursor', 'default')
    releaseSave()
    const toast = page.locator('.Toastify__toast-container--top-center .Toastify__toast--success')
    await expect(toast).toHaveText('Profile saved.')
    await expect(toast).toBeVisible()
    await expect.poll(async () => {
      const box = await toast.boundingBox()
      return box && box.y >= 0 && box.y < 100
    }).toBeTruthy()
    await expect(page.locator('.edit-profile-details')).not.toContainText('Profile saved.')
    expect(calls.filter(call => call.path === 'user/profile' || call.path === 'user/complete-profile')).toHaveLength(1)
    await page.screenshot({ path: info.outputPath('top-success-toast.png') })
  })
}


for (const [section, addLabel, payloadKey] of [
  ['Work Experience', 'Add work experience', 'workExperience'],
  ['Education', 'Add education', 'education'],
  ['Location', 'Add location', 'placesLived'],
]) {
  test(`profile ${section} adds edits and removes entries with dependent geography`, async ({ page }, info) => {
    const { calls } = await mockApi(page)
    const geography = []
    await page.route(/\/user\/get-(country|states|cities)$/, async route => {
      const path = new URL(route.request().url()).pathname
      geography.push({ path, body: route.request().postDataJSON() })
      const data = path.endsWith('country')
        ? [{ id: 'c', name: 'India' }, { id: 'c2', name: 'Canada' }]
        : path.endsWith('states') ? [{ id: 's', name: 'State' }] : [{ id: 't', name: 'City' }]
      await route.fulfill({ json: { status: true, data } })
    })
    await page.goto('/edit-profile')
    await page.getByRole('button', { name: section, exact: true }).click()
    const selectedTab = page.getByRole('button', { name: section, exact: true })
    await expect(selectedTab).toHaveCSS('background-image', /linear-gradient/)
    await expect(selectedTab).toHaveCSS('background-clip', 'text')
    await expect.poll(() => selectedTab.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none')
    const addButton = page.getByRole('button', { name: new RegExp(addLabel, 'i') })
    await expect(addButton).toHaveCSS('background-clip', 'text')
    if (info.project.name === 'desktop') {
      await addButton.hover()
      await expect(addButton).toHaveCSS('color', 'rgb(255, 255, 255)')
      await expect(addButton).toHaveCSS('background-clip', 'border-box')
      await page.screenshot({ path: info.outputPath('add-entry-hover.png'), fullPage: true })
      await page.mouse.move(0, 0)
    }
    await expect(page.locator('.profile-editor-hint')).toHaveCount(0)
    for (const number of [1, 2]) {
      await page.getByRole('button', { name: new RegExp(addLabel, 'i') }).click()
      if (section === 'Work Experience') {
        await page.getByLabel('Job Title', { exact: true }).fill(`Engineer ${number}`)
        await page.getByLabel('Company Name', { exact: true }).fill('Example')
        await selectProfileDropdown(page, 'Employment Type', 'Full Time')
        await page.getByLabel('Start Date', { exact: true }).fill('2020-01-01')
      } else if (section === 'Education') {
        await page.getByLabel('School / College', { exact: true }).fill(`School ${number}`)
        await page.getByLabel('Degree', { exact: true }).fill('Degree')
        await selectProfileDropdown(page, 'Start Year', '2020')
      } else {
        await selectProfileDropdown(page, 'Start Year', '2020')
      }
      await selectProfileDropdown(page, 'Country', 'India')
      await selectProfileDropdown(page, 'State', 'State')
      await selectProfileDropdown(page, 'City', 'City')
      await selectProfileDropdown(page, 'Country', 'Canada')
      await expect(page.getByRole('combobox', { name: 'State', exact: true })).toHaveText('Select state')
      await expect(page.getByRole('combobox', { name: 'City', exact: true })).toHaveText('Select city')
      await selectProfileDropdown(page, 'State', 'State')
      await selectProfileDropdown(page, 'City', 'City')
      await page.getByRole('checkbox').check()
      await expect(page.getByLabel(section === 'Work Experience' ? 'End Date' : 'End Year', { exact: true })).toHaveCount(0)
    }
    await expect(page.getByText('Done editing', { exact: true })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath('collection-form.png'), fullPage: true })
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.Toastify__toast-container--top-center')).toContainText('Profile saved.')
    const writes = () => calls.filter(call => call.path === 'user/profile' && call.method === 'PUT')
    expect(writes()).toHaveLength(1)
    expect(writes()[0].body[payloadKey]).toHaveLength(2)
    expect(writes()[0].body[payloadKey][0]).toMatchObject({ countryId: 'c2', stateId: 's', cityId: 't' })
    expect(geography.some(call => call.path.endsWith('states') && call.body.countryId === 'c2')).toBe(true)
    expect(geography.some(call => call.path.endsWith('cities') && call.body.countryId === 'c2' && call.body.stateId === 's')).toBe(true)
    await page.reload()
    await page.getByRole('button', { name: section, exact: true }).click()
    await expect(page.getByRole('button', { name: 'Edit entry 2' })).toBeVisible()
    await page.getByRole('button', { name: 'Edit entry 1' }).click()
    await page.getByRole('checkbox').uncheck()
    if (section === 'Work Experience') await page.getByLabel('End Date', { exact: true }).fill('2024-01-01')
    else await selectProfileDropdown(page, 'End Year', '2024')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => writes().length).toBe(2)
    expect(writes()[1].body[payloadKey]).toHaveLength(2)
    await page.getByRole('button', { name: 'Remove entry 2' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => writes().length).toBe(3)
    expect(writes()[2].body[payloadKey]).toHaveLength(1)
  })
}

for (const [label, endpoint, value, name] of [
  ['Country', 'country', 'ca', 'Canada'],
  ['State', 'states', 'on', 'Ontario'],
  ['City', 'cities', 'toronto', 'Toronto'],
]) {
  test(`profile ${label} slow loading stays inside dropdown and retains selection`, async ({ page }, info) => {
    await mockApi(page, { places: [{
      countryId: 'ca', countryName: 'Canada',
      stateId: 'on', stateName: 'Ontario', cityId: 'toronto', cityName: 'Toronto',
    }] })
    let release
    const gate = new Promise(resolve => { release = resolve })
    await page.route(`**/user/get-${endpoint}`, async route => {
      await gate
      await route.fulfill({ json: { status: true, data: [{ id: value, name }] } })
    })
    await page.goto('/edit-profile')
    await page.getByRole('button', { name: 'Location', exact: true }).click()
    await page.getByRole('button', { name: 'Edit entry 1', exact: true }).click()
    const dropdown = page.getByRole('combobox', { name: label, exact: true })
    const loading = page.getByText(`Loading ${label.toLowerCase()}…`, { exact: true })
    await expect(dropdown).toBeEnabled()
    await expect(dropdown).toHaveText(name)
    await expect(dropdown).toHaveAttribute('aria-busy', 'true')
    await expect(loading).toHaveCount(0)
    await expect(page.locator('.profile-location-grid .loading-skeleton')).toHaveCount(0)
    await dropdown.click()
    await expect(page.getByRole('listbox')).toContainText(`Loading ${label.toLowerCase()}…`)
    await expect(dropdown).toHaveText(name)
    await expect(dropdown).toHaveAttribute('aria-busy', 'true')
    await page.screenshot({ path: info.outputPath('dropdown-pending.png') })
    release()
    await expect(dropdown).toHaveAttribute('aria-busy', 'false')
    await expect(dropdown).toHaveText(name)
    await expect(loading).toHaveCount(0)
    await expect(page.getByRole('option', { name, exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Escape')
    await expect(dropdown).toHaveText(name)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}


async function selectProfileDropdown(page, label, option) {
  await page.getByRole('combobox', { name: label, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}


test('profile pronunciation player fits the summary card', async ({ page }, info) => {
  await mockApi(page, { record_name: '/test-recording.wav', phonetic_spelling: 'al-eks MOR-gun' })
  await page.goto('/profile')
  const audio = page.getByLabel('Name pronunciation recording')
  await audio.scrollIntoViewIfNeeded()
  await expect(audio).toBeVisible()
  await expect(audio).toHaveCSS('color-scheme', 'dark')
  const layout = await audio.evaluate(element => {
    const player = element.getBoundingClientRect()
    const card = element.closest('.profile-summary').getBoundingClientRect()
    const spelling = element.nextElementSibling.getBoundingClientRect()
    return { fits: player.left >= card.left && player.right <= card.right,
      height: player.height, gap: spelling.top - player.bottom, controls: element.controls }
  })
  expect(layout.fits).toBe(true)
  expect(layout.height).toBe(40)
  expect(layout.gap).toBeGreaterThanOrEqual(16)
  expect(layout.controls).toBe(true)
  await page.locator('.profile-summary').screenshot({ path: info.outputPath('pronunciation-card-after.png') })
})


test('profile pronunciation native audio controls play pause seek and change volume', async ({ page }, info) => {
  const samples = 8000 * 20
  const recording = Buffer.alloc(44 + samples * 2)
  recording.write('RIFF'); recording.writeUInt32LE(recording.length - 8, 4)
  recording.write('WAVEfmt ', 8); recording.writeUInt32LE(16, 16)
  recording.writeUInt16LE(1, 20); recording.writeUInt16LE(1, 22)
  recording.writeUInt32LE(8000, 24); recording.writeUInt32LE(16000, 28)
  recording.writeUInt16LE(2, 32); recording.writeUInt16LE(16, 34)
  recording.write('data', 36); recording.writeUInt32LE(samples * 2, 40)
  await mockApi(page, { record_name: '/test-recording.wav', phonetic_spelling: 'al-eks MOR-gun' })
  await page.route('**/test-recording.wav', route => route.fulfill({ contentType: 'audio/wav', headers: { 'Accept-Ranges': 'bytes', 'Content-Length': String(recording.length) }, body: recording }))
  await page.goto('/profile')
  const audio = page.getByLabel('Name pronunciation recording')
  await audio.scrollIntoViewIfNeeded()
  await audio.click({ position: { x: 27, y: 20 } })
  await expect.poll(() => audio.evaluate(el => el.currentTime)).toBeGreaterThan(0)
  await audio.click({ position: { x: 27, y: 20 } })
  await expect.poll(() => audio.evaluate(el => el.paused)).toBe(true)
  const cdp = await page.context().newCDPSession(page)
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
  const nodes = []
  function collect(node) {
    if (node.attributes?.some(value => value.includes('media-controls'))) nodes.push({ id: node.nodeId, attrs: node.attributes })
    for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) collect(child)
  }
  collect(root)
  const timeline = nodes.find(node => node.attrs.includes('-webkit-media-controls-timeline'))
  const pausedTime = await audio.evaluate(el => el.currentTime)
  const { model: seekBox } = await cdp.send('DOM.getBoxModel', { nodeId: timeline.id })
  expect(seekBox.width).toBeGreaterThan(0)
  expect(seekBox.height).toBeGreaterThan(0)
  await page.mouse.click((seekBox.content[0] + seekBox.content[2]) / 2, (seekBox.content[1] + seekBox.content[5]) / 2)
  await expect.poll(() => audio.evaluate(el => el.currentTime)).toBeCloseTo(10, 0)
  expect(await audio.evaluate(el => el.currentTime)).not.toBeCloseTo(pausedTime, 0)
  const volume = nodes.find(node => node.attrs.includes('-webkit-media-controls-volume-slider'))
  const box = await audio.boundingBox()
  await page.mouse.move(box.x + box.width - 65, box.y + box.height / 2)
  await cdp.send('DOM.focus', { nodeId: volume.id })
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => audio.evaluate(el => el.volume)).toBeLessThan(1)
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => audio.evaluate(el => el.volume)).toBe(1)
  for (const node of [volume]) {
    const { model } = await cdp.send('DOM.getBoxModel', { nodeId: node.id })
    expect(model.width).toBeGreaterThan(0)
    expect(model.height).toBeGreaterThan(0)
    expect(Math.min(...model.border.filter((_, i) => i % 2 === 0))).toBeGreaterThanOrEqual(box.x)
    expect(Math.max(...model.border.filter((_, i) => i % 2 === 0))).toBeLessThanOrEqual(box.x + box.width + 1)
  }
  await cdp.detach()
  await audio.screenshot({ path: info.outputPath('audio-controls.png') })
})

for (const populated of [true, false]) {
  test(`profile summary filters blank records with populated=${populated}`, async ({ page }, info) => {
    await mockApi(page, {
      workExperiences: [{}, { jobTitle: ' ' }, ...(populated ? [{ jobTitle: 'Software Engineer' }] : [])],
      educations: [{}, ...(populated ? [{ school: 'Example University' }] : [])],
      places: [{}, ...(populated ? [{ cityName: 'Bhopal', stateName: 'Madhya Pradesh', countryName: 'India', currentlyLiving: true }] : [])],
    })
    await page.goto('/profile')
    const summary = page.locator('.profile-summary')
    await summary.scrollIntoViewIfNeeded()
    await expect(summary.locator('.profile-summary-item')).toHaveCount(5)
    for (const text of populated ? ['Software Engineer', 'Example University', 'Bhopal, Madhya Pradesh, India'] : ['No work experience to show', 'No education to show', 'No locations to show']) {
      await expect(summary.getByText(text, { exact: false })).toBeVisible()
    }
    if (populated) await expect(summary.getByText(/No work|No education|No locations/)).toHaveCount(0)
    await summary.screenshot({ path: info.outputPath('profile-summary.png') })
  })
}

test('profile work summary shows current status and past dates', async ({ page }, info) => {
  await mockApi(page, { workExperiences: [
    { jobTitle: 'Software Engineer', currentlyWorking: true, startDate: '2024-01-01' },
    { jobTitle: 'Developer', currentlyWorking: false, startDate: '2020-03-01', endDate: '2023-06-30' },
  ] })
  await page.goto('/profile')
  const summary = page.locator('.profile-summary')
  await summary.scrollIntoViewIfNeeded()
  await expect(summary.getByText('Currently working')).toBeVisible()
  await expect(summary.getByText('March 2020 – June 2023')).toBeVisible()
  await expect(summary.getByText('No work experience to show')).toHaveCount(0)
  await summary.screenshot({ path: info.outputPath('work-periods.png') })
})


test('profile education summary shows current status and completed years', async ({ page }, info) => {
  await mockApi(page, { educations: [
    { school: 'Current College', currentlyStudying: true, startYear: '2024' },
    { school: 'Past College', currentlyStudying: false, startYear: '2018', endYear: '2022' },
  ] })
  await page.goto('/profile')
  const summary = page.locator('.profile-summary')
  await summary.scrollIntoViewIfNeeded()
  await expect(summary.getByText('Currently studying')).toBeVisible()
  await expect(summary.getByText('2018 – 2022')).toBeVisible()
  await expect(summary.getByText('No education to show')).toHaveCount(0)
  await summary.screenshot({ path: info.outputPath('education-periods.png') })
})

const profileValidationRed = 'rgb(255, 65, 71)'

for (const [section, source, currentLabel, entry] of [
  ['Work Experience', 'workExperiences', 'I currently work here', { jobTitle: 'Engineer', companyName: 'Example' }],
  ['Education', 'educations', 'I currently study here', { school: 'College', degree: 'BA' }],
  ['Location', 'places', 'I currently live here', { countryId: 'c', stateId: 's', cityId: 't', countryName: 'India', stateName: 'State', cityName: 'City' }],
]) {
  test(`profile ${section} requires end unless current`, async ({ page }, info) => {
    const { calls } = await mockApi(page, { [source]: [entry] })
    await page.goto('/edit-profile')
    await page.getByRole('button', { name: section, exact: true }).click()
    await page.getByRole('button', { name: 'Edit entry 1' }).click()
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
    if (section === 'Work Experience') await page.getByLabel('Start Date', { exact: true }).fill('2020-01-01')
    else await selectProfileDropdown(page, 'Start Year', '2020')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const invalidEnd = page.getByLabel(section === 'Work Experience' ? 'End Date' : 'End Year', { exact: true })
    await expect(invalidEnd).toHaveAttribute('aria-invalid', 'true')
    await expect(invalidEnd).toHaveCSS('border-color', profileValidationRed)
    const message = section === 'Work Experience' ? 'End date is required.' : 'End year is required.'
    await expect(invalidEnd).toHaveAccessibleDescription(message)
    await expect(page.getByText(message, { exact: true })).toBeVisible()
    expect(calls.filter(call => call.path === 'user/profile' && call.method === 'PUT')).toHaveLength(0)
    await page.screenshot({ path: info.outputPath('date-required.png'), fullPage: true })
    await page.getByLabel(currentLabel, { exact: true }).check()
    await expect(page.getByLabel(section === 'Work Experience' ? 'End Date' : 'End Year', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Profile saved.', { exact: true })).toBeVisible()
  })
}

for (const [section, add, fields, correction] of [
  ['Work Experience', 'Add work experience',
    [['Job Title', 'Job title'], ['Company Name', 'Company name']], 'Engineer'],
  ['Education', 'Add education',
    [['School / College', 'School or college'], ['Degree', 'Degree']], 'Example College'],
  ['Location', 'Add location',
    [['Country', 'Country'], ['State', 'State'], ['City', 'City']], null],
]) {
  test(`profile ${section} shows matching red borders and inline required messages`, async ({ page }, info) => {
    const { calls } = await mockApi(page)
    await page.goto('/edit-profile')
    await page.getByRole('button', { name: section, exact: true }).click()
    await page.getByRole('button', { name: add, exact: true }).click()
    const backgrounds = await Promise.all(fields.map(([label]) =>
      page.getByLabel(label, { exact: true }).evaluate((control) => getComputedStyle(control).backgroundColor),
    ))
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    for (const [index, [label, fieldName]] of fields.entries()) {
      const field = page.getByLabel(label, { exact: true })
      const text = `${fieldName} is required.`
      const message = page.getByText(text, { exact: true })
      await expect(field).toHaveAttribute('aria-invalid', 'true')
      await expect(field).toHaveAccessibleDescription(text)
      await expect(field).toHaveCSS('border-color', profileValidationRed)
      await expect(field).toHaveCSS('background-color', backgrounds[index])
      await expect(message).toHaveCSS('color', profileValidationRed)
      await expect(message).toHaveCSS('font-size', '16px')
      await expect(message).toHaveCSS('font-weight', '400')
      const fieldBounds = await field.boundingBox()
      expect((await message.boundingBox()).y).toBeGreaterThanOrEqual(fieldBounds.y + fieldBounds.height)
    }
    expect(calls.filter(call => call.path === 'user/profile' && call.method === 'PUT')).toHaveLength(0)
    await page.screenshot({ path: info.outputPath('required-inline.png'), fullPage: true })
    if (correction) {
      const field = page.getByLabel(fields[0][0], { exact: true })
      await field.fill(correction)
      await expect(field).not.toHaveAttribute('aria-invalid', 'true')
      await expect(page.getByText(`${fields[0][1]} is required.`, { exact: true })).toHaveCount(0)
    }
  })
}


test('profile basic First Name shows an inline error for empty and whitespace-only values', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  await page.goto('/edit-profile')
  const name = page.getByLabel('First Name', { exact: true })
  const error = page.getByText('First name is required.', { exact: true })
  const background = await name.evaluate((input) => getComputedStyle(input).backgroundColor)
  for (const [caseName, value] of [['empty', ''], ['spaces', '   ']]) {
    await name.fill(value)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toHaveCSS('border-color', profileValidationRed)
    await expect(name).toHaveCSS('background-color', background)
    await expect(name).toHaveCSS('box-shadow', 'none')
    await expect(name).toHaveAccessibleDescription('First name is required.')
    await expect(error).toBeVisible()
    await expect(error).toHaveCSS('color', profileValidationRed)
    await expect(error).toHaveCSS('font-size', '16px')
    await expect(error).toHaveCSS('font-weight', '400')
    const fieldBox = await name.boundingBox()
    expect((await error.boundingBox()).y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height)
    expect(calls.filter(call => call.path === 'user/profile' && call.method === 'PUT')).toHaveLength(0)
    await page.screenshot({ path: info.outputPath(`1330-first-name-${caseName}.png`), fullPage: true })
    await name.fill('Valid')
    await expect(error).toBeHidden()
    await expect(name).not.toHaveAttribute('aria-invalid', 'true')
  }
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(name).toHaveValue('Test')
  await expect(name).not.toHaveAttribute('aria-invalid', 'true')
  await expect(name).not.toHaveCSS('border-color', profileValidationRed)
})

test('profile basic details shows required messages for cleared saved fields', async ({ page }, info) => {
  const { calls } = await mockApi(page, { dob: '1990-01-01', phone: '+12025550123' })
  await page.goto('/edit-profile')
  const fields = [
    ['Last Name', 'Last name'],
    ['User Name', 'Username'],
    ['Birth date', 'Birth date'],
    ['Email address', 'Email address'],
    ['Phone', 'Phone number'],
  ]
  const phone = page.locator('.profile-phone-field .PhoneInput')
  const phoneBackground = await phone.evaluate((control) => getComputedStyle(control).backgroundColor)
  for (const [label] of fields) await page.getByLabel(label, { exact: true }).clear()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  for (const [label, name] of fields) {
    const field = page.getByLabel(label, { exact: true })
    const text = `${name} is required.`
    await expect(field).toHaveAccessibleDescription(text)
    await expect(page.getByText(text, { exact: true })).toHaveCSS('color', profileValidationRed)
    const control = label === 'Phone' ? phone : field
    await expect(control).toHaveCSS('border-color', profileValidationRed)
  }
  await expect(phone).toHaveCSS('background-color', phoneBackground)
  expect(calls.filter(call => call.path === 'user/profile' && call.method === 'PUT')).toHaveLength(0)
  await page.screenshot({ path: info.outputPath('basic-required-inline.png'), fullPage: true })
})


test('edit profile title and divider align with profile details', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/edit-profile')
  await expect(page.locator('.profile-editor > h2')).toBeVisible()
  const geometry = await page.evaluate(() => {
    const header = document.querySelector('.settings-profile-details')
    const rect = header.getBoundingClientRect()
    const css = getComputedStyle(header)
    const title = document.querySelector('.profile-editor > h2').getBoundingClientRect()
    const body = document.querySelector('.profile-editor .settings-content-body').getBoundingClientRect()
    return { left: rect.left + parseFloat(css.paddingLeft), right: rect.right - parseFloat(css.paddingRight),
      titleLeft: title.left, titleRight: title.right, bodyLeft: body.left, bodyRight: body.right }
  })
  expect(Math.abs(geometry.titleLeft - geometry.left)).toBeLessThan(1)
  expect(Math.abs(geometry.titleRight - geometry.right)).toBeLessThan(1)
  expect(Math.abs(geometry.bodyLeft - geometry.titleLeft)).toBeLessThan(1)
  expect(Math.abs(geometry.bodyRight - geometry.titleRight)).toBeLessThan(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('.profile-editor > h2').scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('profile-heading-aligned.png') })
})


test('settings icon stays in place when opening edit profile', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/profile')
  const settings = page.getByRole('button', { name: 'Settings', exact: true })
  await expect(settings).toBeVisible()
  const before = await settings.boundingBox()
  await page.screenshot({ path: info.outputPath('profile-actions-before.png') })
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click()
  await expect(page).toHaveURL(/edit-profile/)
  await expect(page.locator('.profile-editor > h2')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit Profile', exact: true })).toHaveCount(0)
  await expect(settings).toBeVisible()
  const after = await settings.boundingBox()
  expect(Math.abs(after.x - before.x)).toBeLessThan(1)
  expect(Math.abs(after.y - before.y)).toBeLessThan(1)
  await page.screenshot({ path: info.outputPath('profile-actions-after.png') })
})


test('profile entry titles wrap without covering edit controls', async ({ page }, info) => {
  const title = 'SoftwareEngineer'.repeat(12)
  await mockApi(page, { workExperiences: [{ jobTitle: title, companyName: 'Example' }] })
  await page.goto('/edit-profile')
  await page.getByRole('button', { name: 'Work Experience', exact: true }).click()
  const heading = page.getByRole('heading', { name: title, level: 4 })
  await expect(heading).toBeVisible()
  const text = await heading.boundingBox()
  const actions = await page.locator('.profile-summary-actions').boundingBox()
  expect(text.x + text.width).toBeLessThanOrEqual(actions.x)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await heading.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('profile-detail-heading.png') })
})

function profilePreviewPdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>',
  ]
  for (let page = 0; page < 3; page++) {
    const content = `${0.2 + page * 0.2} 0.2 0.4 rg 30 30 240 340 re f\n`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents ${4 + page * 2} 0 R >>`)
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`)
  }
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  return Buffer.from(`${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
}

test('profile document viewers fill the preview with shimmer until pages render', async ({ page }, info) => {
  test.setTimeout(60000)
  await mockApi(page, {
    certificates_or_licences: ['https://document-loading.example.test/certificate.pdf'],
    resume: 'https://document-loading.example.test/resume.pdf',
  })
  const loads = new Map(['/certificate.pdf', '/resume.pdf'].map(file => [file, Promise.withResolvers()]))
  await page.route('https://document-loading.example.test/**', async route => {
    const file = new URL(route.request().url()).pathname
    await loads.get(file).promise
    await route.fulfill({
      contentType: 'application/pdf', body: profilePreviewPdf(),
      headers: { 'access-control-allow-origin': '*' },
    })
  })

  await page.goto('/profile')
  await page.getByRole('button', { name: 'Posts', exact: true }).click()
  for (const [button, title, file] of [
    ['View certificate 1', 'Certificates and licenses', '/certificate.pdf'],
    ['View resume', 'Resume', '/resume.pdf'],
  ]) {
    const reducedMotion = title === 'Resume'
    await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' })
    await page.getByRole('button', { name: button, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: title, exact: true })
    const stage = dialog.getByRole('region', { name: `${title} preview` })
    const loading = stage.getByRole('status', { name: 'Loading document', exact: true })
    await expect(loading).toBeVisible()
    try {
      await dialog.screenshot({ path: info.outputPath(`${file.slice(1, -4)}-loading.png`) })
      const bounds = await stage.boundingBox()
      expect(await loading.boundingBox()).toEqual(bounds)
      expect(await loading.evaluate(el => getComputedStyle(el, '::after').animationName))
        .toBe(reducedMotion ? 'none' : 'app-loading-shimmer')
      await expect(stage.getByRole('img')).toHaveCount(0)
    } finally {
      loads.get(file).resolve()
    }
    await expect(stage.getByRole('img', { name: 'Document page 1', exact: true })).toBeVisible({ timeout: 15000 })
    await expect(loading).toHaveCount(0)
    const lastPage = stage.locator('.profile-pdf-page').nth(2)
    const pendingPage = lastPage.locator('.profile-preview-shimmer')
    await expect(pendingPage).toHaveCount(1)
    expect(await pendingPage.evaluate(el => getComputedStyle(el, '::after').animationName)).toBe('none')
    await lastPage.scrollIntoViewIfNeeded()
    await expect(lastPage.getByRole('img', { name: 'Document page 3', exact: true })).toBeVisible()
    await expect(pendingPage).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
})

test('profile media viewer browses all images and scrolls multipage documents', async ({ page }, info) => {
  test.setTimeout(60000)
  const headshots = Array.from({ length: 24 }, (_, index) => `https://media.example.test/headshot-${index}.png`)
  const { calls } = await mockApi(page, {
    headshot: headshots,
    certificates_or_licences: [headshots[0], 'https://media.example.test/certificate.pdf'],
    resume: 'https://media.example.test/resume.pdf',
  })
  await page.route('https://media.example.test/**', route => {
    const pdf = route.request().url().endsWith('.pdf')
    return route.fulfill({ status: 200, contentType: pdf ? 'application/pdf' : 'image/svg+xml',
      headers: { 'access-control-allow-origin': '*' },
      body: pdf ? profilePreviewPdf() : '<svg xmlns="http://www.w3.org/2000/svg" width="571" height="468"><rect width="571" height="468" fill="#9652a5"/><circle cx="285" cy="200" r="100" fill="#eead82"/></svg>' })
  })
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Posts', exact: true }).click()
  await page.locator('.profile-headshot-image').first().waitFor()
  await page.locator('.profile-headshot-image').evaluateAll(images => Promise.all(images.map(image => image.decode())))
  await page.screenshot({ path: info.outputPath('profile-sidebar.png') })
  const layoutBounds = await page.locator('.profile-posts-layout').boundingBox()
  const tabBounds = await page.locator('.profile-tabs').boundingBox()
  for (const card of await page.locator('.profile-sidebar-card').all()) {
    const bounds = await card.boundingBox()
    expect(bounds.x).toBeGreaterThanOrEqual(layoutBounds.x)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(layoutBounds.x + layoutBounds.width + 1)
    expect(Math.abs(bounds.x + bounds.width - tabBounds.x - tabBounds.width)).toBeLessThanOrEqual(1)
  }
  await page.getByRole('button', { name: 'Headshot', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Headshot', exact: true })
  await expect(dialog.getByRole('img', { name: 'Headshot 1', exact: true })).toBeVisible()
  await dialog.getByRole('region', { name: 'Headshot preview' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByRole('region', { name: 'Headshot preview' })).toBeFocused()
  await expect(dialog.getByRole('img', { name: 'Headshot 2', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'View Headshot 24', exact: true }).click()
  await expect(dialog.getByRole('img', { name: 'Headshot 24', exact: true })).toBeVisible()
  expect(await dialog.locator('.profile-viewer-pagination').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('headshot-gallery.png') })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Headshot', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'View certificate 2', exact: true }).click()
  const certificate = page.getByRole('dialog', { name: 'Certificates and licenses' })
  await expect(certificate.getByRole('img', { name: 'Document page 1', exact: true })).toBeVisible({ timeout: 15000 })
  await certificate.locator('.profile-pdf-page').nth(2).scrollIntoViewIfNeeded()
  await expect(certificate.getByRole('img', { name: 'Document page 3', exact: true })).toHaveJSProperty('width', 1000, { timeout: 15000 })
  await page.screenshot({ path: info.outputPath('certificate-document.png') })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'View resume', exact: true }).click()
  const resume = page.getByRole('dialog', { name: 'Resume', exact: true })
  await resume.locator('.profile-pdf-page').nth(2).scrollIntoViewIfNeeded()
  await expect(resume.getByRole('img', { name: 'Document page 3', exact: true })).toHaveJSProperty('width', 1000, { timeout: 15000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('resume-document.png') })
  await page.keyboard.press('Escape')
  expect(calls.filter(call => call.path.endsWith('/user/profile') && call.method === 'PUT')).toHaveLength(0)
})

test('profile media preview failure offers recovery and restores page scrolling', async ({ page }) => {
  await mockApi(page, { headshot: ['https://media.example.test/broken.jpg', 'https://media.example.test/broken-2.jpg'] })
  await page.route('https://media.example.test/**', route => route.fulfill({ status: 404, body: '' }))
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Posts', exact: true }).click()
  await page.getByRole('button', { name: 'Headshot', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Headshot', exact: true })
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'Open original', exact: true })).toHaveAttribute('href', 'https://media.example.test/broken.jpg')
  await dialog.getByRole('button', { name: 'Retry preview' }).click()
  await expect(dialog.getByRole('region', { name: 'Headshot preview' })).toBeFocused()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await dialog.getByRole('link', { name: 'Open original', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByRole('region', { name: 'Headshot preview' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden')
})

test('profile gallery keeps its size and previous image during slow switches', async ({ page }) => {
  await mockApi(page, { headshot: ['https://steady.example.test/portrait.png', 'https://steady.example.test/landscape.png'] })
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route('https://steady.example.test/**', async route => {
    const slow = route.request().url().includes('landscape')
    if (slow) await gate
    await route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${slow ? 1200 : 200}" height="${slow ? 200 : 1200}"><rect width="100%" height="100%" fill="purple"/></svg>` })
  })
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Posts', exact: true }).click()
  await page.getByRole('button', { name: 'Headshot', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Headshot', exact: true })
  await expect(dialog.getByRole('img', { name: 'Headshot 1', exact: true })).toBeVisible()
  const before = await dialog.boundingBox()
  await dialog.getByRole('button', { name: 'Next file' }).click()
  await expect(dialog.locator('.profile-previous-image')).toBeVisible()
  await expect(dialog.getByText('Loading image…', { exact: true })).toBeVisible()
  const pending = await dialog.boundingBox()
  expect(pending).toEqual(before)
  release()
  await expect(dialog.getByRole('img', { name: 'Headshot 2', exact: true })).toBeVisible()
  expect(await dialog.boundingBox()).toEqual(before)
  await expect(dialog.locator('.profile-previous-image')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Previous file' }).click()
  await expect(dialog.getByRole('img', { name: 'Headshot 1', exact: true })).toBeVisible()
  expect(await dialog.boundingBox()).toEqual(before)
})

for (const scenario of [
  { name: 'public', profileType: 1, allowed: true },
  { name: 'private unconnected', profileType: 2, allowed: false },
  { name: 'private pending', profileType: 2, connectionStatus: 0, connectionId: relationId, allowed: false },
  { name: 'private personal connection', profileType: 2, personalConnection: relationId, allowed: true },
  { name: 'private professional connection', profileType: 2, professionalConnection: relationId, allowed: true },
  { name: 'private blocked connection', profileType: 2, personalConnection: relationId, isUserBlocked: true, allowed: false },
]) {
  test(`other profile documents respect ${scenario.name} visibility`, async ({ page }) => {
    await mockApi(page)
    let remoteProfile = {
      id: other, fname: 'Other', lname: 'Member', username: 'other_member',
      headshot: ['https://media.example.test/other-headshot.svg'],
      certificates_or_licences: ['https://media.example.test/other-certificate.pdf'],
      resume: 'https://media.example.test/other-resume.pdf',
      ...scenario,
    }
    const mediaRequests = []
    await page.route('**/user/profile/get-other-user-profile*', route => route.fulfill({
      json: { data: remoteProfile },
    }))
    await page.route('https://media.example.test/**', route => {
      const url = route.request().url()
      mediaRequests.push(url)
      const pdf = url.endsWith('.pdf')
      return route.fulfill({ contentType: pdf ? 'application/pdf' : 'image/svg+xml',
        headers: { 'access-control-allow-origin': '*' },
        body: pdf ? profilePreviewPdf() : '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#9652a5"/></svg>' })
    })
    await page.goto(`/profile?userId=${other}`)
    await expect(page.getByRole('heading', { name: 'Other Member', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Edit Profile', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Posts', exact: true }).click()
    if (!scenario.allowed) {
      await expect(page.getByRole('region', { name: 'Private account' })).toBeVisible()
      await expect(page.getByRole('complementary', { name: 'Profile documents' })).toHaveCount(0)
      expect(mediaRequests).toHaveLength(0)
      return
    }
    for (const title of ['Headshot', 'Certificates And/Or Licenses', 'Resume']) {
      await page.getByRole('button', { name: title, exact: true }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('img').first()).toBeVisible()
      if (title !== 'Headshot') {
        await dialog.locator('.profile-pdf-page').nth(2).scrollIntoViewIfNeeded()
        await expect(dialog.getByRole('img', { name: 'Document page 3', exact: true }))
          .toHaveJSProperty('width', 1000, { timeout: 15_000 })
      }
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    }
    // An in-page relationship refresh must close an already-open preview.
    await page.getByRole('button', { name: 'Headshot', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('img', { name: 'Headshot 1', exact: true })).toBeVisible()
    const requestCount = mediaRequests.length
    remoteProfile = { ...remoteProfile, profileType: 2, personalConnection: null, professionalConnection: null }
    await page.evaluate(() => window.dispatchEvent(new Event('connections-change')))
    await expect(page.getByRole('region', { name: 'Private account' })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Profile documents' })).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden')
    expect(mediaRequests).toHaveLength(requestCount)
    await page.reload()
    await expect(page.getByRole('region', { name: 'Private account' })).toBeVisible()
    await page.getByRole('button', { name: 'Posts', exact: true }).click()
    await expect(page.getByRole('complementary', { name: 'Profile documents' })).toHaveCount(0)
  })
}

test('account verification loads its OTP styles on a direct visit', async ({ page }) => {
  await page.goto('/verify-account')
  const fields = page.locator('.otp-fields')
  await expect(fields).toHaveCSS('display', 'flex')
  await expect(fields.getByRole('textbox')).toHaveCount(6)
})

test('Comments disables Send for empty and whitespace-only drafts (#1441)', async ({ page }, info) => {
  await mockApi(page)
  await page.route('**/user/post/' + postId, route => route.fulfill({ json: { status: true, data: {
    _id: postId, userId: me, fname: 'QA', description: 'Own QA post', mediaType: 'text',
  } } }))
  const writes = []
  await page.route('**/user/post/comment', route => {
    if (route.request().method() !== 'POST') return route.fallback()
    const data = route.request().postDataJSON()
    writes.push(data)
    return route.fulfill({ json: { status: true, data: {
      id: 'synthetic-comment', userId: me, comment: data.comment,
    } } })
  })

  await page.goto('/home?postId=' + postId)
  await page.getByRole('button', { name: /\d+ Comments/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Comments', exact: true })
  const input = dialog.getByRole('textbox', { name: 'Comment', exact: true })
  const send = dialog.getByRole('button', { name: 'Send comment', exact: true })
  await expect(input).toBeEnabled()
  await expect(send).toBeDisabled()
  await input.fill('   ')
  await expect(input).toHaveValue('   ')
  await expect(send).toBeDisabled()
  expect(writes).toHaveLength(0)
  await dialog.screenshot({ path: info.outputPath('1441-whitespace-send-disabled.png') })

  await input.fill('  QA check  ')
  await expect(send).toBeEnabled()
  await send.click()
  await expect(dialog.getByText('QA check', { exact: true })).toBeVisible()
  await expect.poll(() => writes).toEqual([{ postId, comment: 'QA check' }])
  await expect(input).toHaveValue('')
  await expect(send).toBeDisabled()
})

test('Home reports another member’s post from the three-dot menu', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  await page.route('**/api/v1/user/post?*', route => route.fulfill({
    json: {
      status: true,
      data: [
        { _id: postId, userId: other, fname: 'Sample', description: 'Post from another member' },
        { _id: relationId, userId: me, fname: 'Test', description: 'My own post' },
      ],
    },
  }))
  await page.goto('/home')
  const feed = page.getByRole('region', { name: 'Home feed' })
  const otherPost = feed.getByRole('article').filter({ hasText: 'Post from another member' })
  await expect(otherPost).toBeVisible()
  await otherPost.screenshot({ path: info.outputPath('home-report-actions.png') })
  const actions = otherPost.locator('.post-actions')
  await expect(actions.getByRole('button')).toHaveText(['0 Like', '0 Comments', 'Share'])

  const moreOptions = otherPost.getByRole('button', { name: 'More options' })
  await moreOptions.click()
  const menu = otherPost.getByRole('menu')
  await expect(menu.getByRole('menuitem', { name: 'Report' })).toBeVisible()
  await otherPost.screenshot({ path: info.outputPath('home-report-menu.png') })
  await otherPost.getByText('Post from another member').click()
  await expect(menu).toBeHidden()
  await expect(moreOptions).toHaveAttribute('aria-expanded', 'false')

  await moreOptions.click()
  await menu.getByRole('menuitem', { name: 'Report' }).click()
  const dialog = page.getByRole('dialog', { name: 'Report Post' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('radio', { name: 'Spam or misleading content' }).check()
  await dialog.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(calls.find(call => call.path === 'user/post/report')?.body).toEqual({
    postId,
    description: 'Spam or misleading content',
  })

  const ownPost = feed.getByRole('article').filter({ hasText: 'My own post' })
  await ownPost.getByRole('button', { name: 'More options' }).click()
  await expect(ownPost.getByRole('menuitem', { name: 'Delete Post' })).toBeVisible()
  await expect(ownPost.getByRole('menuitem', { name: 'Report' })).toHaveCount(0)
})

test('KNKTFund fits the viewport and scrolls to the last paragraph', async ({ page }, info) => {
  const mobile = info.project.name === 'mobile'
  await page.setViewportSize(mobile ? { width: 390, height: 700 } : { width: 1440, height: 600 })
  await mockApi(page)
  await page.goto('/knktfund')
  const fund = page.getByRole('region', { name: /Welcome to the Heart of SocialKnkt/ })
  const lastParagraph = fund.getByText('Stay tuned for more updates on SocialKnkt and the launch of the Knkt Fund!')
  await expect(fund.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath('knktfund-top.png') })
  await expect(lastParagraph).not.toBeInViewport()
  const box = await fund.boundingBox()
  const x = Math.round(box.x + box.width / 2)
  if (mobile) {
    const touch = await page.context().newCDPSession(page)
    const start = Math.round(box.y + box.height * 0.8)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: start }] })
    for (let step = 1; step <= 10; step++) {
      const y = start - Math.round(box.height * 0.65 * step / 10)
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else {
    await page.mouse.move(x, Math.round(box.y + box.height / 2))
    await page.mouse.wheel(0, box.height)
  }
  await expect(lastParagraph).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath('knktfund-bottom.png') })

  if (mobile) await page.setViewportSize({ width: 320, height: 640 })
  await expect.poll(() => fund.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )).toBe(0)
  await fund.focus()
  await page.keyboard.press('Home')
  await expect(fund.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('End')
  await expect(lastParagraph).toBeInViewport({ ratio: 1 })
})

test('Home defers distant feed media until the reader approaches it', async ({ page }, info) => {
  await mockApi(page)
  const photos = Array.from({ length: 8 }, (_, i) => ({
    id: `media-post-${i}`, description: `Photo post ${i}`, mediaType: 'image', media: `/feed-performance/photo-${i}.svg`,
  }))
  const video = {
    id: 'poster-video', description: 'Poster video', mediaType: 'video',
    media: '/feed-performance/movie.webm', thumbnail: '/feed-performance/poster.svg',
  }
  await page.route('**/user/post?*', route => route.fulfill({ json: { status: true, data: [...photos, video] } }))
  const requested = new Set()
  await page.route('**/feed-performance/*', (route) => {
    const path = new URL(route.request().url()).pathname
    requested.add(path)
    if (path.endsWith('.webm')) return route.fulfill({ path: 'tests/e2e/media/flick-preview.webm', contentType: 'video/webm' })
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="750" height="490"><rect width="100%" height="100%" fill="#65467d"/></svg>',
    })
  })

  await page.goto('/home')
  const feed = page.getByRole('region', { name: 'Home feed' })
  const first = feed.locator('img[src="/feed-performance/photo-0.svg"]')
  const last = feed.locator('img[src="/feed-performance/photo-7.svg"]')
  const player = feed.locator('video[src="/feed-performance/movie.webm"]')
  await expect.poll(() => first.evaluate(image => image.naturalWidth)).toBe(750)
  expect(await first.getAttribute('loading')).toBeNull()
  await expect(last).toHaveAttribute('loading', 'lazy')
  await expect(player).toHaveAttribute('preload', 'none')
  expect(requested.has('/feed-performance/photo-7.svg')).toBe(false)
  expect(requested.has('/feed-performance/movie.webm')).toBe(false)
  await page.screenshot({ path: info.outputPath('home-feed-first-viewport.png') })
  await last.scrollIntoViewIfNeeded()
  await expect.poll(() => last.evaluate(image => image.naturalWidth)).toBe(750)
  expect(requested.has('/feed-performance/photo-7.svg')).toBe(true)
  await player.scrollIntoViewIfNeeded()
  await player.evaluate(async (video) => {
    video.muted = true
    await video.play()
  })
  expect(requested.has('/feed-performance/movie.webm')).toBe(true)
  await expect.poll(() => player.evaluate(video => video.videoWidth)).toBeGreaterThan(0)
})

test('Home puts Flicks after five posts and keeps the remaining posts below', async ({ page }) => {
  await mockApi(page)
  let postCount = 8
  await page.route('**/user/post?*', route => route.fulfill({ json: { status: true, data:
    Array.from({ length: postCount }, (_, index) => ({
      id: `example-post-${index}`, description: `Post ${index + 1}`, mediaType: 'text',
    })),
  } }))
  await page.route('**/user/flick?*', route => route.fulfill({ json: { status: true, data: [
    { id: 'example-flick', thumbnail: '/assets/logo_icons/profile_alt.avif' },
  ] } }))
  await page.goto('/home')
  const feed = page.getByRole('region', { name: 'Home feed' })
  const order = () => feed.locator('.feed-post, .flicks-section').evaluateAll(elements =>
    elements.map(element => element.classList.contains('flicks-section') ? 'Flicks' :
      element.querySelector('.post-copy')?.textContent?.trim()),
  )
  await expect.poll(order).toEqual([
    'Post 1', 'Post 2', 'Post 3', 'Post 4', 'Post 5', 'Flicks', 'Post 6', 'Post 7', 'Post 8',
  ])
  postCount = 1
  await page.reload()
  await expect.poll(order).toEqual(['Post 1', 'Flicks'])
  postCount = 0
  await page.reload()
  await expect.poll(order).toEqual(['Flicks'])
  await expect(feed.getByRole('heading', { name: 'Explore and Connect' })).toHaveCount(0)
})

test('Home Flicks use video previews when thumbnail images are unavailable', async ({ page }, info) => {
  await mockApi(page)
  const video = '/test-flick-preview.webm'
  const thumbnail = '/test-flick-thumbnail.png'
  await page.route('**/user/flick?*', route => route.fulfill({ json: { status: true, data: [
    { id: 'broken', username: 'Broken thumbnail', media: video, thumbnail: '/missing-thumb.png' },
    { id: 'missing', username: 'Missing thumbnail', media: video },
    { id: 'valid', username: 'Valid thumbnail', media: video, thumbnail },
  ] } }))
  await page.route('**/missing-thumb.png', route => route.fulfill({ status: 404 }))
  await page.route('**/test-flick-preview.webm', route =>
    route.fulfill({ path: 'tests/e2e/media/flick-preview.webm', contentType: 'video/webm' }))
  await page.route('**/test-flick-thumbnail.png', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="green"/></svg>' }))
  await page.goto('/home')
  const flicks = page.locator('.flicks-grid')
  await expect(flicks).toHaveCSS('scrollbar-width', 'none')
  await expect(flicks).toHaveCSS('overflow-x', 'auto')
  for (const name of [/^Broken thumbnail/, /^Missing thumbnail/]) {
    const card = flicks.getByRole('button', { name })
    const preview = card.locator('video')
    await card.scrollIntoViewIfNeeded()
    await expect(preview).toBeAttached()
    await expect.poll(() => preview.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2)
    await expect(card.locator('img')).toHaveCount(0)
  }
  await flicks.getByRole('button', { name: /^Valid thumbnail/ }).locator('img').evaluate(img => img.decode())
  await page.screenshot({ path: info.outputPath('home-flicks-previews.png') })
  await flicks.getByRole('button', { name: /^Broken thumbnail/ }).click()
  await expect(page.getByRole('dialog', { name: 'Play flick' }).locator('video')).toHaveAttribute('src', video)
})

test('Flicks settle on the adjacent card without a second scroll', async ({ page }, info) => {
  await mockApi(page)
  await page.route('**/user/flick?*', route => route.fulfill({ json: { status: true, data:
    ['first', 'second', 'third'].map(id => ({ id, description: id, media: '/test-flick-preview.webm' })),
  } }))
  await page.route('**/test-flick-preview.webm', route =>
    route.fulfill({ path: 'tests/e2e/media/flick-preview.webm', contentType: 'video/webm' }))
  await page.goto('/flicks')
  const feed = page.getByRole('region', { name: 'Flicks feed' })
  await expect(feed.locator('.flick-feed-card')).toHaveCount(3)
  await feed.evaluate(element => {
    element.scrollTo = () => { element.dataset.scriptedScroll = 'true' }
  })
  const box = await feed.boundingBox()
  const center = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
  if (info.project.name === 'mobile') {
    const session = await page.context().newCDPSession(page)
    const start = Math.round(box.y + box.height * 0.9)
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: center.x, y: start }] })
    for (let step = 1; step <= 12; step++) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove',
        touchPoints: [{ x: center.x, y: Math.round(start - box.height * 0.78 * step / 12) }] })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else {
    await page.mouse.move(center.x, center.y)
    await page.mouse.wheel(0, Math.round(box.height * 0.8))
  }
  await expect.poll(() => feed.evaluate(element =>
    Math.round(element.scrollTop / element.clientHeight),
  )).toBe(1)
  await expect(feed).not.toHaveAttribute('data-scripted-scroll', 'true')
  // Let momentum and the snap animation settle before checking the final card.
  await expect.poll(() => feed.evaluate(element => Math.abs(element.scrollTop - element.clientHeight)))
    .toBeLessThanOrEqual(1)
  await page.waitForTimeout(750)
  expect(await feed.evaluate(element => Math.abs(element.scrollTop - element.clientHeight)))
    .toBeLessThanOrEqual(1)
})

test('Saved Flicks restore the viewer heart from isLiked after reload', async ({ page }) => {
  await mockApi(page)
  await page.route('**/user/post/get-saved-posts?*', route => {
    const firstPage = new URL(route.request().url()).searchParams.get('page') === '0'
    return route.fulfill({ json: { status: true, data: firstPage ? [
      { id: postId, mediaType: 'flicks', description: 'Liked and saved', isLiked: true, likeCount: 7 },
      { id: other, mediaType: 'flicks', description: 'Saved only', isLiked: false, likeCount: 7 },
    ] : [] } })
  })
  await page.goto('/flicks?saved=true')
  const feed = page.getByRole('region', { name: 'Saved Flicks' })
  const liked = feed.getByRole('button', { name: 'Unlike', exact: true })
  const unliked = feed.getByRole('button', { name: 'Like', exact: true })
  await expect(liked).toHaveAttribute('aria-pressed', 'true')
  await expect(unliked).toHaveAttribute('aria-pressed', 'false')
  await page.reload()
  await expect(liked.locator('img')).toHaveAttribute('src', '/assets/logo_icons/heartLike.svg')
  await expect(unliked.locator('img')).toHaveAttribute('src', '/assets/logo_icons/like.svg')
})

test('Flick like and unlike update before the server responds', async ({ page }) => {
  await mockApi(page)
  await page.route('**/user/flick?*', route => route.fulfill({ json: { status: true, data: [
    { id: postId, description: 'Like this Flick', likeCount: 5 },
  ] } }))
  let releaseLike
  const pendingLike = new Promise(resolve => { releaseLike = resolve })
  const writes = []
  await page.route('**/user/post/like', async route => {
    writes.push(route.request().postDataJSON())
    if (writes.length === 1) await pendingLike
    await route.fulfill({ json: { status: writes.length !== 2 } })
  })
  await page.goto('/flicks')
  const like = page.getByRole('button', { name: 'Like', exact: true })
  const unlike = page.getByRole('button', { name: 'Unlike', exact: true })
  await like.click()
  await expect(unlike).toHaveText('6')
  await unlike.click()
  await expect(like).toHaveText('5')
  await expect.poll(() => writes).toEqual([{ postId, likeStatus: true }])

  releaseLike()
  await expect(page.getByText('Unable to update like. Please try again.')).toBeVisible()
  await expect(unlike).toHaveText('6')
  expect(writes).toEqual([{ postId, likeStatus: true }, { postId, likeStatus: false }])

  const response = page.waitForResponse(result => result.url().endsWith('/user/post/like'))
  await unlike.click()
  await expect(like).toHaveText('5')
  await response
  await expect(like).toHaveAttribute('aria-pressed', 'false')
})

test('Flick save fills the bookmark immediately and rolls back on failure', async ({ page }) => {
  await mockApi(page)
  await page.route('**/user/flick?*', route => route.fulfill({ json: { status: true, data: [
    { id: postId, description: 'Save this Flick' },
  ] } }))
  let finishSave
  const pending = new Promise(resolve => { finishSave = resolve })
  let requests = 0
  await page.route('**/user/post/saved', async route => {
    requests++
    expect(route.request().postDataJSON()).toEqual({ postId, isSaved: true })
    if (requests === 1) {
      await pending
      await route.fulfill({ json: { status: false } })
    } else {
      await route.fulfill({ json: { status: true } })
    }
  })
  await page.goto('/flicks')
  const save = page.getByRole('button', { name: 'Save flick', exact: true })
  const saved = page.getByRole('button', { name: 'Unsave flick', exact: true })
  await save.click()
  await expect(saved).toBeDisabled()
  await expect(saved.locator('img')).toHaveAttribute('src', '/assets/logo_icons/saveIcon.svg')
  await expect.poll(() => requests).toBe(1)
  finishSave()
  await expect(save).toBeEnabled()
  await expect(page.getByText('Unable to save flick. Please try again.')).toBeVisible()

  const response = page.waitForResponse(result => result.url().endsWith('/user/post/saved'))
  await save.click()
  await response
  await expect(saved).toBeEnabled()
  expect(requests).toBe(2)
})

test('Flicks and Profile remove saved bookmarks and retain the result after refresh', async ({ page }, info) => {
  await mockApi(page)
  const poster = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100%" height="100%" fill="white"/></svg>',
  )
  const flick = { id: postId, description: 'Bookmark test Flick', mediaType: 'flicks', media: '/qa-flick.webm', thumbnail: poster }
  let isSaved = true
  let failUnsave = false
  const writes = []
  await page.route('**/qa-flick.webm', route =>
    route.fulfill({ path: 'tests/e2e/media/flick-preview.webm', contentType: 'video/webm' }))
  await page.route('**/user/flick?*', route =>
    route.fulfill({ json: { status: true, data: [{ ...flick, isSaved }] } }))
  await page.route('**/user/post/get-saved-posts?*', route => {
    const firstPage = new URL(route.request().url()).searchParams.get('page') === '0'
    return route.fulfill({ json: { status: true, data: isSaved && firstPage ? [flick] : [] } })
  })
  await page.route('**/user/post/saved', route => {
    const body = route.request().postDataJSON()
    writes.push(body)
    if (failUnsave) return route.fulfill({ status: 500, json: { status: false } })
    isSaved = body.isSaved
    return route.fulfill({ json: { status: true, isSaved } })
  })

  await page.goto('/flicks')
  await page.getByRole('button', { name: 'Unsave flick', exact: true }).click()
  const save = page.getByRole('button', { name: 'Save flick', exact: true })
  await expect(save).toBeEnabled()
  await page.reload()
  await expect(save).toBeEnabled()
  await page.goto('/flicks?saved=true')
  await expect(page.getByRole('heading', { name: 'No saved flicks yet' })).toBeVisible()

  await page.goto('/flicks')
  await save.click()
  await expect(page.getByRole('button', { name: 'Unsave flick', exact: true })).toBeEnabled()
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'Profile' }).click()
  const selectSaved = async () => {
    await page.getByRole('button', { name: 'Media', exact: true }).click()
    await page.getByRole('button', { name: 'Saved Flicks', exact: true }).click()
  }
  await selectSaved()
  const savedList = page.getByRole('region', { name: 'Saved Flicks media' })
  const unsave = savedList.getByRole('button', { name: 'Unsave flick 1' })
  await expect(unsave).toBeEnabled()
  await expect(savedList.getByLabel('Preview Flick 1')).toHaveAttribute('poster', poster)
  await expect(unsave).toHaveCSS('width', '44px')
  await expect(unsave).toHaveCSS('height', '44px')
  const lighting = await unsave.evaluate(button => {
    const { backgroundColor, backgroundImage, boxShadow } = getComputedStyle(button, '::before')
    return { backgroundColor, backgroundImage, boxShadow }
  })
  expect(lighting).toEqual({
    backgroundColor: 'rgba(0, 0, 0, 0)',
    backgroundImage: expect.stringContaining('radial-gradient'),
    boxShadow: 'none',
  })
  await savedList.screenshot({ path: info.outputPath('profile-unsave-control.png') })
  failUnsave = true
  await unsave.click()
  await expect(page.getByText('Unable to unsave flick. Please try again.')).toBeVisible()
  await expect(unsave).toBeEnabled()
  await expect(page.getByRole('dialog', { name: 'Flick preview' })).toHaveCount(0)

  failUnsave = false
  await unsave.click()
  await expect(page.getByText('No saved flicks yet.')).toBeVisible()
  await expect(savedList.getByRole('button', { name: 'Open Flick 1' })).toHaveCount(0)
  await page.reload()
  await selectSaved()
  await expect(page.getByText('No saved flicks yet.')).toBeVisible()
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'Flicks' }).click()
  await expect(save).toBeEnabled()
  expect(writes).toEqual([false, true, false, false].map(isSaved => ({ postId, isSaved })))
})

test('flick avatars preserve uploaded photos and use neutral missing-photo icons', async ({ page }, info) => {
  await mockApi(page)
  const photo = 'https://media.example.test/avatar.svg'
  await page.route('**/user/flick?*', route => route.fulfill({ json: { status: true, data: [
    { id: 'missing-avatar', username: 'Without photo', description: 'Blank avatar example' },
    { id: 'uploaded-avatar', username: 'With photo', userImage: photo, description: 'Uploaded avatar example' },
  ] } }))
  await page.route(photo, route => route.fulfill({ contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#9652a5"/><circle cx="32" cy="24" r="12" fill="#eead82"/></svg>' }))
  await page.goto('/flicks')
  const missing = page.locator('.flick-feed-user').filter({ hasText: 'Without photo' }).locator('img')
  const uploaded = page.locator('.flick-feed-user').filter({ hasText: 'With photo' }).locator('img')
  await expect(missing).toHaveAttribute('src', '/assets/logo_icons/profile_alt.avif')
  await expect(uploaded).toHaveAttribute('src', photo)
  for (const avatar of [missing, uploaded]) {
    await avatar.scrollIntoViewIfNeeded()
    await expect(avatar).toBeVisible()
    await expect.poll(() => avatar.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true)
  }
  await expect(page.locator('img[src*="profile_avatar.png"]')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('flick-avatar-photos.png') })
})

test('topics See All loads the full catalog instead of the popular eight', async ({ page }) => {
  await mockApi(page)
  const topics = Array.from({ length: 74 }, (_, i) => ({ _id: `topic-${i}`, topic: `Topic ${i + 1}` }))
  let catalogRequests = 0
  let popularRequests = 0
  await page.route('**/user/topics', route => {
    catalogRequests++
    return route.fulfill({ json: { status: true, data: topics } })
  })
  await page.route('**/user/popular/topics', route => {
    popularRequests++
    return route.fulfill({ json: { status: true, data: topics.slice(0, 8) } })
  })
  await page.goto('/knkt')
  await expect(page.locator('button.knkt-topic')).toHaveCount(8)
  const topicRow = page.locator('.knkt-topic-list')
  const rowBounds = await topicRow.boundingBox()
  const firstBounds = await page.locator('button.knkt-topic').first().boundingBox()
  const lastBounds = await page.locator('button.knkt-topic').last().boundingBox()
  if (rowBounds.width > 1000) {
    expect(Math.abs(firstBounds.x - rowBounds.x - 6)).toBeLessThan(1)
    expect(Math.abs(lastBounds.x + lastBounds.width - rowBounds.x - rowBounds.width + 6)).toBeLessThan(1)
  } else {
    await page.locator('button.knkt-topic').last().scrollIntoViewIfNeeded()
    await expect(page.locator('button.knkt-topic').last()).toBeInViewport()
  }
  await page.getByRole('button', { name: 'See All', exact: true }).click()
  await expect(page.locator('button.popular-topic')).toHaveCount(74)
  expect(catalogRequests).toBe(1)
  expect(popularRequests).toBe(1)
  await page.getByRole('button', { name: 'Topic 74 Topic 74', exact: true }).click()
  await expect(page).toHaveURL(/\/knkt\?topicId=topic-73$/)
  await expect(page.getByText('There are no threads available for this topic yet.')).toBeVisible()
})

test('empty flicks message stays centered and readable', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/flicks')
  const heading = page.getByRole('heading', { name: 'No flicks available yet' })
  const description = page.getByText('Check back soon for new moments from your connections.')
  await expect(heading).toBeVisible()
  await expect(heading).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(heading).toHaveCSS('font-weight', '700')
  await expect(description).toHaveCSS('color', 'rgb(170, 170, 170)')
  const feed = await page.locator('.flicks-feed').boundingBox()
  const title = await heading.boundingBox()
  const copy = await description.boundingBox()
  expect(Math.abs(title.x + title.width / 2 - (feed.x + feed.width / 2))).toBeLessThan(2)
  expect(Math.abs((title.y + copy.y + copy.height) / 2 - (feed.y + feed.height / 2))).toBeLessThan(2)
  expect(copy.x).toBeGreaterThanOrEqual(0)
  expect(copy.x + copy.width).toBeLessThanOrEqual(page.viewportSize().width)
  await page.screenshot({ path: info.outputPath('flicks-empty-state.png') })
  await page.goto('/flicks?saved=true')
  await expect(page.getByRole('heading', { name: 'No saved flicks yet' })).toBeVisible()
  await expect(page.getByText('Save flicks you love and find them here.')).toBeVisible()
})

test('profile block actions require confirmation and can be cancelled', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  await page.goto(`/profile?userId=${other}`)
  await page.getByRole('button', { name: 'More profile actions' }).click()
  await page.locator('.profile-more-menu').screenshot({ path: info.outputPath('block-menu-icon.png') })
  await page.getByRole('button', { name: 'Block', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  expect(calls.filter(call => call.path === 'user/block')).toHaveLength(0)
  const bounds = await dialog.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
  await page.screenshot({ path: info.outputPath('block-confirmation.png') })
  await dialog.getByRole('button', { name: /Close Block/ }).click()
  await expect(dialog).toHaveCount(0)
  expect(calls.filter(call => call.path === 'user/block')).toHaveLength(0)
  await page.getByRole('button', { name: 'More profile actions' }).click()
  await page.getByRole('button', { name: 'Block', exact: true }).click()
  await dialog.getByRole('button', { name: 'Block', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(calls.filter(call => call.path === 'user/block')).toHaveLength(1)
})

test('block list matches the searchable responsive settings layout', async ({ page }, info) => {
  await mockApi(page)
  await page.route('**/user/block', route => route.fulfill({ json: { data: [
    { id: other, fname: 'Sample', lname: 'Member', username: 'sample' },
    { id: relationId, fname: 'Alex', lname: 'Smith', username: 'designer' },
  ] } }))
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Block List', exact: true }).click()
  await expect(page.locator('.blocked-user-row')).toHaveCount(2)
  const search = page.getByRole('searchbox', { name: 'Search blocked users' })
  await search.focus()
  const field = page.locator('.block-list-search')
  await expect(field).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)')
  await expect(field).toHaveCSS('box-shadow', 'rgba(255, 25, 215, 0.2) 0px 0px 0px 1px')
  expect(await field.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('rgb(255, 25, 215)')
  await search.fill('designer')
  await expect(page.locator('.blocked-user-row')).toHaveCount(1)
  await expect(page.getByText('Alex Smith', { exact: true })).toBeVisible()
  await search.fill('missing')
  await expect(page.getByText('No blocked users match your search.')).toBeVisible()
  await search.fill('')
  const row = page.locator('.blocked-user-row').first()
  await row.scrollIntoViewIfNeeded()
  const button = row.getByRole('button', { name: 'Unblock' })
  await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)')
  expect(await button.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('linear-gradient')
  const bounds = await row.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
  await page.screenshot({ path: info.outputPath('block-list.png') })
})

test('settings unblock requires confirmation before sending the request', async ({ page }, info) => {
  await mockApi(page)
  const mutations = []
  await page.route('**/user/block', route => {
    if (route.request().method() === 'POST') {
      mutations.push(route.request().postDataJSON())
      return route.fulfill({ json: { status: true } })
    }
    return route.fulfill({ json: { data: [{ id: other, fname: 'Sample', lname: 'Member' }] } })
  })
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Block List', exact: true }).click()
  await page.getByRole('button', { name: 'Unblock', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Unblock Account' })
  await expect(dialog).toBeVisible()
  expect(mutations).toHaveLength(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect(mutations).toHaveLength(0)
  await page.getByRole('button', { name: 'Unblock', exact: true }).click()
  const bounds = await dialog.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
  await page.screenshot({ path: info.outputPath('settings-unblock-confirmation.png') })
  await dialog.getByRole('button', { name: 'Unblock', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('No blocked users.', { exact: true })).toBeVisible()
  expect(mutations).toEqual([{ blockedUserId: other, blockStatus: false }])
})

test('long block list scrolls internally and searches all returned users without pagination calls', async ({ page }, info) => {
  await mockApi(page)
  let reads = 0
  await page.route('**/user/block', route => {
    reads += 1
    return route.fulfill({ json: { status: true, data: Array.from({ length: 35 }, (_, index) => ({
      id: `blocked-${index}`, fname: 'Blocked', lname: `Member ${index + 1}`, username: `member${index + 1}`,
    })) } })
  })
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Block List', exact: true }).click()
  const list = page.getByRole('region', { name: 'Blocked users', exact: true })
  await expect(list.locator('.blocked-user-row')).toHaveCount(35)
  const initialReads = reads
  expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  const bounds = await list.boundingBox()
  expect(bounds.height).toBeLessThanOrEqual(430)
  await list.focus()
  await page.keyboard.press('ControlOrMeta+End')
  await list.locator('.blocked-user-row').last().scrollIntoViewIfNeeded()
  expect(await list.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  await expect(list.getByText('Blocked Member 35', { exact: true })).toBeInViewport()
  expect(reads).toBe(initialReads)
  await page.screenshot({ path: info.outputPath('block-list-scrolled.png') })
  const search = page.getByRole('searchbox', { name: 'Search blocked users' })
  await search.fill('member35')
  await expect(list.locator('.blocked-user-row')).toHaveCount(1)
  await expect(list.getByText('Blocked Member 35', { exact: true })).toBeVisible()
  await search.fill('')
  await expect(list.locator('.blocked-user-row')).toHaveCount(35)
  expect(reads).toBe(initialReads)
})

for (const routePath of ['/work-experience', '/education', '/location']) {
  test(`signup ${routePath} dropdown loading stays inside the menu`, async ({ page }, info) => {
    await mockApi(page)
    let release
    const gate = new Promise(resolve => { release = resolve })
    await page.route('**/user/get-country', async route => {
      await gate
      await route.fulfill({ json: { status: true, data: [{ id: 'ca', name: 'Canada' }, { id: 'in', name: 'India' }, { id: 'id', name: 'Indonesia' }] } })
    })
    await page.goto(routePath)
    const country = page.getByRole('combobox', { name: 'Country', exact: true })
    await expect(country).toBeEnabled()
    await expect(page.locator('.loading-skeleton')).toHaveCount(0)
    await expect(page.getByText('Loading country…', { exact: true })).toHaveCount(0)
    await country.click()
    await expect(page.getByRole('listbox')).toContainText('Loading country…')
    await page.screenshot({ path: info.outputPath('signup-dropdown-loading.png') })
    release()
    await expect(page.getByText('Loading country…', { exact: true })).toHaveCount(0)
    await page.getByRole('listbox').getByText('Canada', { exact: true }).click()
    await expect(page.getByRole('combobox', { name: 'Country', exact: true })).toHaveText('Canada')
    await country.press('i')
    const india = page.getByRole('option', { name: 'India', exact: true })
    await expect(india).toHaveAttribute('data-active', 'true')
    await expect(india).toHaveCSS('background-color', 'rgb(58, 58, 58)')
    await page.screenshot({ path: info.outputPath('signup-dropdown-keyboard.png') })
    await country.press('Enter')
    await expect(country).toHaveText('India')
    await expect(page.getByRole('listbox')).toHaveCount(0)
  })
}

test('onboarding content preview selects one photo at a time and safely retries uploads (#1443)', async ({ page }, info) => {
  await mockApi(page, { image: '/missing-profile-photo.png' })
  await page.route('**/missing-profile-photo.png', route => route.fulfill({ status: 404, body: '' }))
  let signCalls = 0
  let failed = false
  const posts = []
  await page.route('**/upload/sign?*', route => {
    signCalls++
    if (signCalls === 2 && !failed) {
      failed = true
      return route.fulfill({ status: 503, json: { status: false } })
    }
    return route.fulfill({ json: { status: true, data: `http://127.0.0.1:5175/synthetic-upload/${signCalls}.png?signature=test` } })
  })
  await page.route('**/synthetic-upload/**', route => route.fulfill({ status: 200, body: '' }))
  await page.route('**/user/post', route => {
    if (route.request().method() !== 'POST') return route.fallback()
    posts.push(route.request().postDataJSON())
    return route.fulfill({ json: { status: true, data: { id: String(posts.length) } } })
  })
  await page.goto('/add-media')
  await page.screenshot({ path: info.outputPath('content-before.png'), fullPage: true })
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
  const photoInput = page.getByLabel('Select Photo')
  await expect(page.getByText('Select Photo · PNG or JPG', { exact: true })).toBeVisible()
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    photoInput.click(),
  ])
  expect(picker.isMultiple()).toBe(false)
  await picker.setFiles({ name: 'first.png', mimeType: 'image/png', buffer })
  const dialog = page.getByRole('dialog', { name: 'Post' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Post', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Close Post' })).toHaveCount(0)
  await expect(page.getByLabel('Caption')).toHaveAttribute('placeholder', 'Add caption to this media')
  const avatar = dialog.locator('.post-modal-user > img')
  await expect(avatar).toHaveAttribute('src', '/assets/logo_icons/profile_alt.avif')
  await expect.poll(() => avatar.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true)
  const audience = page.getByRole('button', { name: /^Audience:/ })
  await expect(audience).toHaveCSS('font-size', '16px')
  await expect(audience).toHaveCSS('border-top-width', '0px')
  await expect(page.locator('.content-add')).toHaveCSS('background-color', 'rgba(133, 133, 133, 0.04)')
  await expect(page.locator('.content-photos')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await page.getByLabel('Caption').fill('First caption')
  await page.getByRole('button', { name: /^Audience:/ }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(page.getByLabel('Caption')).toHaveValue('First caption')
  await expect(page.getByRole('button', { name: /^Audience:/ })).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: /^Audience:/ }).click()
  await page.getByRole('menuitem', { name: 'Professional', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.content-add').getByText('Select Photo', { exact: true })).toBeVisible()
  await photoInput.setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer })
  await page.getByLabel('Caption').fill('Second caption')
  await page.getByRole('button', { name: /^Audience:/ }).click()
  await page.getByRole('menuitem', { name: 'Personal', exact: true }).click()
  const bounds = await dialog.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
  await page.screenshot({ path: info.outputPath('content-preview.png'), fullPage: true })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await photoInput.setInputFiles({ name: 'removed.png', mimeType: 'image/png', buffer })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  expect(posts).toHaveLength(0)
  const tileSizes = await page.locator('.content-photo, .content-add-small').evaluateAll(tiles =>
    tiles.map(tile => ({ width: tile.getBoundingClientRect().width, height: tile.getBoundingClientRect().height })))
  expect(tileSizes).toHaveLength(4)
  for (const size of tileSizes) expect(size).toEqual({ width: 100, height: 100 })
  await page.screenshot({ path: info.outputPath('content-tiles-aligned.png'), fullPage: true })
  await page.getByLabel('Preview photo 1').click()
  await expect(page.getByLabel('Caption')).toHaveValue('First caption')
  await page.getByLabel('Caption').fill('Discard this change')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByLabel('Remove photo 3').click()
  await expect(page.locator('.content-photo')).toHaveCount(2)
  await page.screenshot({ path: info.outputPath('content-selected.png'), fullPage: true })
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(posts).toHaveLength(1)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/\/home$/)
  expect(posts).toHaveLength(2)
  expect(posts[0]).toMatchObject({ description: 'First caption', postType: 1, mediaType: 'image' })
  expect(posts[1]).toMatchObject({ description: 'Second caption', postType: 2, mediaType: 'image' })
  expect(new Set(posts.map(post => post.media)).size).toBe(2)
})

test('onboarding two content photos updates the Profile post count without reloading (#1444)', async ({ page }, info) => {
  await mockApi(page)
  const posts = []
  const profileReads = []
  const captions = ['First onboarding photo', 'Second onboarding photo']
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
  let signed = 0
  await page.route('**/user/profile/get-my-profile', route => {
    profileReads.push(posts.length)
    return route.fulfill({ json: { status: true, data: {
      id: me, fname: 'QA', lname: 'Onboarding', postCount: posts.length,
    } } })
  })
  await page.route('**/upload/sign?*', route => route.fulfill({ json: {
    status: true, data: new URL('/1444-synthetic/' + ++signed + '.png?signature=test', info.project.use.baseURL).href,
  } }))
  await page.route('**/1444-synthetic/**', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 200, body: '' })
    : route.fulfill({ contentType: 'image/png', body: buffer }))
  await page.route('**/user/post', route => {
    if (route.request().method() !== 'POST') return route.fallback()
    const post = {
      ...route.request().postDataJSON(), _id: String(posts.length + 1).padStart(24, '0'),
      userId: me, fname: 'QA', lname: 'Onboarding', createdAt: new Date().toISOString(),
    }
    posts.push(post)
    return route.fulfill({ json: { status: true, data: post } })
  })
  await page.route('**/user/post/get-my-all-post?*', route => route.fulfill({ json: { status: true, data: posts } }))

  await page.goto('/add-media')
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true })
  await expect(continueButton).toBeEnabled()
  const dialog = page.getByRole('dialog', { name: 'Post' })
  for (const [index, caption] of captions.entries()) {
    await page.getByLabel('Select Photo').setInputFiles({
      name: `onboarding-${index}.png`, mimeType: 'image/png', buffer,
    })
    await dialog.getByLabel('Caption').fill(caption)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  }
  await continueButton.click()
  await expect(page).toHaveURL(/\/home$/)

  await page.getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: 'Profile', exact: true }).click()
  const feed = page.getByRole('region', { name: 'Profile posts', exact: true })
  for (const caption of captions) await expect(feed.getByText(caption, { exact: true })).toBeVisible()
  await expect(page.locator('.settings-stats').getByText('2 Posts', { exact: true })).toBeVisible()
  expect(posts.map(post => post.description)).toEqual(captions)
  expect([...new Set(profileReads)]).toEqual([0, 2])
  await page.screenshot({ path: info.outputPath('1444-two-posts-without-reload.png') })
})

test('Work Experience matches the Sign Up invalid field highlight', async ({ page }, info) => {
  const outline = (input) => input.evaluate((element) => {
    const { borderColor, borderWidth, boxShadow } = getComputedStyle(element)
    return { borderColor, borderWidth, boxShadow }
  })

  await mockApi(page, {}, { seedSession: false })
  await page.goto('/sign-up')
  await page.getByRole('button', { name: 'Sign Up', exact: true }).click()
  const firstName = page.getByLabel('First Name', { exact: true })
  const signupOutline = await outline(firstName)
  await firstName.focus()
  const signupFocusOutline = await outline(firstName)

  await mockApi(page)
  await page.goto('/work-experience')
  await page.getByRole('button', { name: 'Add Work Experience', exact: true }).click()
  const title = page.getByLabel('Job Title', { exact: true })
  const company = page.getByLabel('Company Name', { exact: true })
  expect(await outline(title)).toEqual(signupOutline)
  expect(await outline(company)).toEqual(signupOutline)
  await title.focus()
  expect(await outline(title)).toEqual(signupFocusOutline)
  await page.screenshot({ path: info.outputPath('work-experience-matched-field-highlight.png'), fullPage: true })
})

test('onboarding can skip Work Experience after empty field validation', async ({ page }) => {
  const { calls } = await mockApi(page)
  await page.goto('/work-experience')
  await page.getByRole('button', { name: 'Add Work Experience', exact: true }).click()
  await page.getByRole('button', { name: 'Skip for now', exact: true }).click()
  await expect(page).toHaveURL(/\/education$/)
  expect(calls.some((call) => call.path === 'user/complete-profile')).toBe(false)
})

test('onboarding saves Work Experience with only job title and company', async ({ page }, info) => {
  await mockApi(page)
  let submitted
  await page.route('**/api/v1/user/complete-profile', (route) => {
    submitted = route.request().postDataJSON()
    const [entry] = submitted.workExperience
    const rejected = [entry.countryId, entry.stateId, entry.cityId].includes('')
      || entry.startDate === null || entry.endDate === null
    return route.fulfill({ status: rejected ? 500 : 200, json: { status: !rejected } })
  })
  await page.goto('/work-experience')
  await page.getByLabel('Job Title', { exact: true }).fill('QA Engineer')
  await page.getByLabel('Company Name', { exact: true }).fill('Test Company')
  await page.getByRole('button', { name: 'Add Work Experience', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/\/education$/)
  expect(submitted).toEqual({
    stepCount: 1,
    workExperience: [{ jobTitle: 'QA Engineer', companyName: 'Test Company', currentlyWorking: false }],
  })
  await page.screenshot({ path: info.outputPath('work-experience-minimal-save.png'), fullPage: true })
})

test('Education explains missing required fields and saves without an optional location', async ({ page }, info) => {
  await mockApi(page)
  let submitted
  await page.route('**/api/v1/user/complete-profile', (route) => {
    submitted = route.request().postDataJSON()
    const [entry] = submitted.education
    const rejected = [entry.countryId, entry.stateId, entry.cityId].includes('')
    return route.fulfill({ status: rejected ? 500 : 200, json: { status: !rejected } })
  })
  await page.goto('/education')
  const school = page.getByLabel('School / Institution Name', { exact: true })
  const degree = page.getByLabel('Degree / Program', { exact: true })
  const save = page.getByRole('button', { name: 'Save Education', exact: true })
  await expect(page.locator('.education-field-error')).toHaveCount(0)
  await school.fill('   ')
  await save.click()
  for (const [field, message] of [
    [school, 'School or institution name is required.'],
    [degree, 'Degree or program is required.'],
  ]) {
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(message)
    await expect(field).toHaveCSS('border-color', 'rgb(255, 79, 79)')
    await expect(field).toHaveCSS('box-shadow', 'none')
    await expect(page.getByText(message, { exact: true })).toBeVisible()
  }
  await school.focus()
  await expect(school).toHaveCSS('box-shadow', 'rgba(255, 79, 104, 0.2) 0px 0px 0px 2px')
  expect(submitted).toBeUndefined()
  await page.screenshot({ path: info.outputPath('education-required-field-errors.png'), fullPage: true })

  await school.fill('Test University')
  await expect(school).toHaveAttribute('aria-invalid', 'false')
  await expect(degree).toHaveAccessibleDescription('Degree or program is required.')
  await degree.fill('Bachelor of Science')
  await expect(page.locator('.education-field-error')).toHaveCount(0)
  await save.click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/\/location$/)
  expect(submitted).toEqual({
    stepCount: 2,
    education: [{
      school: 'Test University', degree: 'Bachelor of Science', startYear: '', endYear: '', currentlyStudying: false,
    }],
  })
})

test('Location explains missing country, state and city and clears each error on selection', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  for (const [path, data] of [
    ['get-country', [{ id: 'in', name: 'India' }]],
    ['get-states', [{ id: 'mp', name: 'Madhya Pradesh' }]],
    ['get-cities', [{ id: 'bh', name: 'Bhopal' }]],
  ]) await page.route(`**/user/${path}`, route => route.fulfill({ json: { status: true, data } }))

  await page.goto('/location')
  const save = page.getByRole('button', { name: 'Save Location', exact: true })
  const errors = page.locator('.location-grid .profile-field-error')
  await expect(errors).toHaveCount(0)
  await save.click()
  const locations = [
    ['Country', 'India'],
    ['State', 'Madhya Pradesh'],
    ['City', 'Bhopal'],
  ]
  for (const [label] of locations) {
    const dropdown = page.getByRole('combobox', { name: label, exact: true })
    const message = `${label} is required.`
    await expect(dropdown).toHaveAccessibleDescription(message)
    await expect(dropdown).toHaveAttribute('aria-invalid', 'true')
    await expect(dropdown).toHaveCSS('border-color', 'rgb(255, 79, 79)')
    await expect(dropdown).toHaveCSS('box-shadow', 'none')
    await expect(page.getByText(message, { exact: true })).toBeVisible()
  }
  expect(calls.some((call) => call.path === 'user/complete-profile')).toBe(false)
  await page.screenshot({ path: info.outputPath('location-required-field-errors.png'), fullPage: true })

  const country = page.getByRole('combobox', { name: 'Country', exact: true })
  await country.press('Enter')
  await expect(country).toHaveCSS('box-shadow', 'rgba(255, 79, 104, 0.2) 0px 0px 0px 2px')
  await country.press('Escape')
  for (const [index, [label, option]] of locations.entries()) {
    const dropdown = page.getByRole('combobox', { name: label, exact: true })
    await dropdown.click()
    await page.getByRole('listbox', { name: label }).getByRole('option', { name: option, exact: true }).click()
    await expect(dropdown).not.toHaveAttribute('aria-invalid', 'true')
    await expect(errors).toHaveCount(locations.length - index - 1)
  }
  await save.click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/\/pronunciation$/)
  expect(calls.find((call) => call.path === 'user/complete-profile')?.body).toEqual({
    stepCount: 3,
    placesLived: [{ countryId: 'in', stateId: 'mp', cityId: 'bh', startYear: '', endYear: '', currentlyLiving: false }],
  })
})

test('onboarding requires phonetic spelling before saving Pronunciation', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  const saves = () => calls.filter((call) => call.path === 'user/complete-profile')
  await page.goto('/pronunciation')
  const spelling = page.getByLabel('Phonetic Spelling', { exact: true })
  const save = page.getByRole('button', { name: 'Save Pronunciation', exact: true })
  const message = 'Phonetic spelling is required.'
  for (const value of ['', '   ']) {
    await spelling.fill(value)
    await save.click()
    await expect(spelling).toHaveAccessibleDescription(message)
    await expect(spelling).toHaveCSS('border-color', 'rgb(255, 79, 79)')
    await expect(page.getByText(message, { exact: true })).toBeVisible()
    expect(saves()).toHaveLength(0)
  }
  await page.screenshot({ path: info.outputPath('required-phonetic-spelling.png'), fullPage: true })
  await spelling.fill(' Test Mem-ber ')
  await expect(page.getByText(message, { exact: true })).toHaveCount(0)
  await save.click()
  await expect(page).toHaveURL(/\/add-media$/)
  expect(saves().map((call) => call.body)).toEqual([{
    phonetic_spelling: 'Test Mem-ber', record_name: '', stepCount: 4,
  }])
})

test('onboarding work education location and media persist through the full route sequence', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  for (const [path, data] of [
    ['get-country', [{ id: 'in', name: 'India' }]],
    ['get-states', [{ id: 'mp', name: 'Madhya Pradesh' }]],
    ['get-cities', [{ id: 'bh', name: 'Bhopal' }]],
  ]) await page.route(`**/user/${path}`, route => route.fulfill({ json: { status: true, data } }))
  async function pick(label, value) {
    const trigger = label.endsWith(' Year')
      ? page.locator('.education-year-field, .location-year-field')
        .filter({ has: page.getByText(label, { exact: true }) }).getByRole('button')
      : page.getByRole('combobox', { name: label, exact: true })
    await trigger.click()
    await page.getByRole('listbox').getByText(value, { exact: true }).click()
  }
  async function geography() {
    await pick('Country', 'India')
    await pick('State', 'Madhya Pradesh')
    await pick('City', 'Bhopal')
  }
  async function expectProgress(step) {
    const bar = page.getByRole('progressbar', { name: 'Onboarding progress' })
    await expect(bar).toBeVisible()
    await expect(bar).toHaveAttribute('aria-valuetext', `Step ${step} of 5`)
    const filled = await bar.evaluate((element) =>
      element.firstElementChild.getBoundingClientRect().width / element.getBoundingClientRect().width)
    expect(filled).toBeCloseTo(step / 5, 2)
    await bar.screenshot({ path: info.outputPath(`onboarding-progress-${step}.png`) })
  }
  await page.goto('/work-experience')
  await expectProgress(1)
  const addWork = page.getByRole('button', { name: 'Add Work Experience', exact: true })
  const title = page.getByLabel('Job Title', { exact: true })
  const company = page.getByLabel('Company Name', { exact: true })
  await expect(page.locator('.work-field-error')).toHaveCount(0)
  await addWork.click()
  await expect(title).toHaveAccessibleDescription('Job title is required.')
  await expect(company).toHaveAccessibleDescription('Company name is required.')
  await expect(title).toHaveAttribute('aria-invalid', 'true')
  await expect(company).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText('Job title is required.', { exact: true })).toBeVisible()
  await expect(page.getByText('Company name is required.', { exact: true })).toBeVisible()
  expect(calls.some((call) => call.path === 'user/complete-profile')).toBe(false)
  await page.screenshot({ path: info.outputPath('work-experience-required-fields.png'), fullPage: true })
  await title.fill('QA Engineer')
  await expect(title).toHaveAttribute('aria-invalid', 'false')
  await expect(company).toHaveAccessibleDescription('Company name is required.')
  await company.fill('Test Company')
  await expect(page.locator('.work-field-error')).toHaveCount(0)
  await geography()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Add Work Experience', exact: true }).click()
  await page.getByRole('button', { name: 'Edit work experience', exact: true }).click()
  await expect(page.getByLabel('Job Title', { exact: true })).toHaveValue('QA Engineer')
  await page.getByRole('button', { name: 'Add Work Experience', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/\/education$/)
  await expectProgress(2)
  await page.getByLabel('School / Institution Name').fill('Test University')
  await page.getByLabel('Degree / Program').fill('Bachelor of Science')
  await geography()
  await pick('Start Year', '2020')
  await pick('End Year', '2024')
  await page.getByRole('button', { name: 'Save Education', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/\/location$/)
  await expectProgress(3)
  await geography()
  await pick('Start Year', '2024')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Save Location', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/\/pronunciation$/)
  await expectProgress(4)
  await page.getByLabel('Phonetic Spelling').fill('Test Mem-ber')
  await page.getByRole('button', { name: 'Save Pronunciation', exact: true }).click()
  await expect(page).toHaveURL(/\/add-media$/)
  await expectProgress(5)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/\/home$/)
  const saves = calls.filter(call => call.path === 'user/complete-profile')
  expect(saves.map(call => call.body.stepCount)).toEqual([1, 2, 3, 4])
  expect(saves[0].body.workExperience[0]).toMatchObject({
    jobTitle: 'QA Engineer', currentlyWorking: true, countryId: 'in', stateId: 'mp', cityId: 'bh',
  })
  expect(saves[1].body.education[0]).toMatchObject({
    school: 'Test University', startYear: '2020', endYear: '2024', countryId: 'in', stateId: 'mp', cityId: 'bh',
  })
  expect(saves[2].body.placesLived[0]).toMatchObject({ cityId: 'bh', currentlyLiving: true })
  await page.goto('/edit-profile')
  await page.reload()
  await page.getByRole('button', { name: 'Work Experience', exact: true }).click()
  await expect(page.getByText('QA Engineer', { exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'Education', exact: true }).click()
  await expect(page.getByText('Test University', { exact: true }).last()).toBeVisible()
})


test('connections cross opens aligned shared dropdown without a manage modal', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/connections')
  const trigger = page.getByRole('button', { name: /Manage connection with/ })
  await trigger.click()
  const menu = page.getByRole('menu', { name: 'Manage Connection' })
  await expect(menu).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const bounds = await menu.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
  await page.screenshot({ path: info.outputPath('connections-dropdown.png'), fullPage: true })
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(trigger).toBeFocused()
})


test('connection removal uses the existing delete confirmation design', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/connections')
  await page.getByRole('button', { name: /Manage connection with/ }).click()
  await page.getByRole('menuitem', { name: 'Remove Personal' }).click()
  const dialog = page.getByRole('dialog', { name: 'Remove Connection' })
  await expect(dialog).toHaveClass(/post-delete-modal/)
  const compactBounds = await dialog.boundingBox()
  expect(compactBounds.width).toBeLessThanOrEqual(420)
  expect(compactBounds.height).toBeLessThan(280)
  await expect(dialog.getByRole('button', { name: 'Remove', exact: true })).toHaveClass(/post-delete-confirm/)
  const bounds = await dialog.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
  await page.screenshot({ path: info.outputPath('connection-remove-confirmation.png'), fullPage: true })
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true })
  const remove = dialog.getByRole('button', { name: 'Remove', exact: true })
  await expect(cancel).toBeVisible()
  const cancelBox = await cancel.boundingBox()
  const removeBox = await remove.boundingBox()
  expect(cancelBox.y).toBe(removeBox.y)
  expect(removeBox.height).toBe(44)
  expect(removeBox.width).toBeLessThanOrEqual(140)
  await cancel.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('menu', { name: 'Manage Connection' })).toBeVisible()
})

test('confirming removal from Connections removes the row after the API succeeds', async ({ page }) => {
  await mockApi(page)
  let connected = true
  const removals = []
  await page.route('**/user/profile/connections?*', route => connected
    ? route.fallback()
    : route.fulfill({ json: { status: true, data: [] } }))
  await page.route('**/user/connection-request', route => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    removals.push(route.request().postDataJSON())
    connected = false
    return route.fulfill({ json: { status: true } })
  })

  await page.goto('/connections')
  const trigger = page.getByRole('button', { name: /Manage connection with Sample Member/ })
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Remove Personal' }).click()
  const dialog = page.getByRole('dialog', { name: 'Remove Connection' })
  await expect(dialog).toBeVisible()
  expect(removals).toHaveLength(0)
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()

  await expect(page.getByText('No Connection', { exact: true })).toBeVisible()
  await expect(trigger).toHaveCount(0)
  await expect(dialog).toHaveCount(0)
  expect(removals).toEqual([{ connectionId: relationId, connectionType: 'personal' }])
})

for (const [name, path] of [['own', '/profile'], ['other', `/profile?userId=${other}`]]) {
  test(`${name} profile omits See All in Posts and Flicks`, async ({ page }, info) => {
    await mockApi(page)
    await page.route(/get-all-(my-flick|other-user-flick)/, route => route.fulfill({
      json: { status: true, data: [{ id: 'profile-flick', mediaType: 'flicks' }] },
    }))
    await page.goto(path)
    await page.getByRole('button', { name: 'Posts', exact: true }).click()

    const posts = page.getByRole('region', { name: 'Profile posts' })
    const allPosts = posts.getByRole('tab', { name: 'All', exact: true })
    const professional = posts.getByRole('tab', { name: 'Professional', exact: true })
    await professional.click()
    await expect(professional).toHaveAttribute('aria-selected', 'true')
    await allPosts.click()
    await expect(allPosts).toHaveAttribute('aria-selected', 'true')
    await posts.locator('.profile-posts-heading').screenshot({ path: info.outputPath('posts-heading.png') })
    await expect.soft(posts.getByRole('button', { name: 'See All', exact: true })).toHaveCount(0, { timeout: 500 })

    await page.getByRole('button', { name: 'Media', exact: true }).click()
    const media = page.getByRole('region', { name: 'Profile media' })
    await expect(media.getByRole('button', { name: 'Open Flick 1' })).toBeVisible()
    await media.locator('.profile-flicks-heading').screenshot({ path: info.outputPath('flicks-heading.png') })
    await expect(media.getByRole('link', { name: 'See All', exact: true })).toHaveCount(0)
  })
}

for (const [name, path] of [['own', '/profile'], ['other', `/profile?userId=${other}`]]) {
  test(`${name} profile Feed and Flicks scroll horizontally and paginate`, async ({ page }, info) => {
    await mockApi(page)
    await page.route(/get-all-(my|other)-feed/, route => profileMediaPage(route, (index) => ({
      id: `photo-${index}`, mediaType: 'image', media: '/assets/logo_icons/profile_alt.avif',
    }), 7))
    await page.route(/get-all-(my-flick|other-user-flick)/, route => profileMediaPage(route, (index) => ({
      id: `flick-${index}`, mediaType: 'flicks', thumbnail: '/assets/logo_icons/profile_alt.avif',
    })))

    await page.goto(path)
    await page.getByRole('button', { name: 'Media', exact: true }).click()
    const media = page.getByRole('region', { name: 'Profile media' })
    await expect(media.getByAltText('Feed media 1', { exact: true })).toBeVisible()
    await expect(media.getByRole('button', { name: 'Open Flick 1', exact: true })).toBeVisible()
    await media.screenshot({ path: info.outputPath('profile-media.png') })

    const feedTile = (index) => media.getByAltText(`Feed media ${index}`, { exact: true })
    const firstRow = await feedTile(1).boundingBox()
    const secondRow = await feedTile(6).boundingBox()
    expect(secondRow.y).toBeGreaterThan(firstRow.y)
    expect(secondRow.x).toBeCloseTo(firstRow.x, 0)
    expect((await feedTile(5).boundingBox()).y).toBe(firstRow.y)
    expect((await feedTile(10).boundingBox()).y).toBe(secondRow.y)
    const firstFlick = await media.getByRole('button', { name: 'Open Flick 1', exact: true }).boundingBox()
    const sixthFlick = await media.getByRole('button', { name: 'Open Flick 6', exact: true }).boundingBox()
    expect(sixthFlick.y).toBe(firstFlick.y)

    for (const [label, nextItem] of [
      ['My Feed media', feedTile(11)],
      ['Your Flicks media', media.getByRole('button', { name: 'Open Flick 11', exact: true })],
    ]) {
      const region = media.getByRole('region', { name: label, exact: true })
      await expect(region).toHaveCSS('scrollbar-width', 'none')
      await expect.soft(region).toHaveCSS('overflow-x', 'auto', { timeout: 500 })
      await expect.soft(region).toHaveCSS('overflow-y', 'hidden', { timeout: 500 })
      await region.evaluate(element => { element.scrollLeft = element.scrollWidth })
      await expect(nextItem).toBeVisible()
      await expect(region.locator('[data-pagination-sentinel]')).toHaveCount(0)
      await region.evaluate(element => { element.scrollLeft = 0 })
      expect(await region.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
      await region.press('ArrowRight')
      await expect.poll(() => region.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
      expect(await region.evaluate(element => element.scrollTop)).toBe(0)
    }
    const feed = media.getByRole('region', { name: 'My Feed media', exact: true })
    expect(await feed.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
    expect((await feedTile(1).boundingBox()).x).toBeLessThan(firstRow.x)
    expect((await feedTile(6).boundingBox()).x).toBeCloseTo((await feedTile(1).boundingBox()).x, 0)
    await expect(feedTile(17)).toBeAttached()
    await feed.evaluate(element => { element.scrollLeft = element.scrollWidth })
    await feed.screenshot({ path: info.outputPath('continued-feed.png') })
    const topY = (await feedTile(1).boundingBox()).y
    const bottomY = (await feedTile(6).boundingBox()).y
    let previousColumn = (await feedTile(5).boundingBox()).x
    for (const index of [11, 13, 15]) {
      const top = await feedTile(index).boundingBox()
      const bottom = await feedTile(index + 1).boundingBox()
      expect(top.y).toBe(topY)
      expect(bottom.y).toBe(bottomY)
      expect(bottom.x).toBeCloseTo(top.x, 0)
      expect(top.x).toBeGreaterThan(previousColumn)
      previousColumn = top.x
    }
    const last = await feedTile(17).boundingBox()
    expect(last.y).toBe(topY)
    expect(last.x).toBeGreaterThan(previousColumn)
    expect(await media.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  })
}

function profileMediaPage(route, item, nextPageSize = 1) {
  const request = route.request()
  const number = Number(new URL(request.url()).searchParams.get('page') ?? request.postDataJSON()?.page ?? 0)
  const length = number > 0 ? nextPageSize : 10
  const data = Array.from({ length }, (_, index) => item(number * 10 + index))
  return route.fulfill({ json: { status: true, data } })
}

test('own profile shows Saved Flicks with preview while other profiles cannot access them', async ({ page }, info) => {
  await mockApi(page)
  const reads = []
  await page.route('**/user/post/get-saved-posts?*', route => {
    const pageIndex = Number(new URL(route.request().url()).searchParams.get('page'))
    reads.push(pageIndex)
    return route.fulfill({ json: { status: true, data: pageIndex ? [] : [
      { id: 'saved-flick', mediaType: 'flicks', media: '/saved-test.mp4' },
      { id: 'saved-post', mediaType: 'image', media: '/post.jpg' },
    ] } })
  })
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Media', exact: true }).click()
  const saved = page.getByRole('button', { name: 'Saved Flicks', exact: true })
  await expect(saved).toBeVisible()
  expect(reads).toEqual([])
  await saved.click()
  await expect(saved).toHaveAttribute('aria-pressed', 'true')
  const region = page.getByRole('region', { name: 'Saved Flicks media' })
  await expect(region.locator('video')).toHaveCount(1)
  await page.screenshot({ path: info.outputPath('profile-saved-flicks.png'), fullPage: true })
  const media = page.getByRole('region', { name: 'Profile media' })
  await expect(media.getByRole('link', { name: 'See All', exact: true })).toHaveCount(0)
  await region.getByRole('button', { name: 'Open Flick 1' }).click()
  await expect(page.getByRole('dialog', { name: 'Flick preview' })).toBeVisible()
  await page.getByRole('button', { name: 'Close flick preview' }).click()
  const count = reads.length
  await page.goto('/profile?userId=' + other)
  await page.getByRole('button', { name: 'Media', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Profile media' })).toBeVisible()
  await expect(saved).toHaveCount(0)
  expect(reads).toHaveLength(count)
})
