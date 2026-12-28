import { expect, test } from '@playwright/test'
import { me, mockApi, other } from './fixtures'

test('KNKT blocks punctuation-only drafts and accepts Hindi and English questions (#1442)', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  await page.goto('/knkt')
  const panel = page.getByRole('region', { name: 'Ask a question', exact: true })
  const draft = panel.getByRole('textbox', { name: 'Your question', exact: true })
  const send = panel.getByRole('button', { name: 'Send question', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Ask or Share on KNKT(n)', exact: true })

  for (const invalid of ['', '   ', '???', '  ।…—!?  ']) {
    await draft.fill(invalid)
    await expect(send).toBeDisabled()
    await draft.press('Enter')
    await expect(dialog).toHaveCount(0)
  }
  await panel.getByRole('form', { name: 'Draft a question' }).screenshot({
    path: info.outputPath('1442-punctuation-send-disabled.png'),
  })

  for (const question of ['यह कैसे काम करता है?', 'How does this work?!']) {
    await draft.fill(question)
    await expect(send).toBeEnabled()
    await send.click()
    await expect(dialog.getByRole('textbox', { name: 'Question', exact: true })).toHaveValue(question)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
  expect(calls.filter(call => call.path === 'user/thread' && call.method === 'POST')).toHaveLength(0)
})

test('KNKT shows five recent questions and expands or collapses the API list', async ({ page }, info) => {
  await page.clock.install()
  await mockApi(page)
  const topicId = '555555555555555555555555'
  const questions = Array.from({ length: 10 }, (_, index) => ({
    id: String(index + 1).padStart(24, '0'),
    type: 1,
    userId: other,
    question: `Recent question ${index + 1}: What can new members do to help each other and share useful resources in this community?`,
  }))
  let latestRequests = 0
  await page.route('**/user/threads/latest-questions', (route) => {
    expect(route.request().method()).toBe('GET')
    latestRequests++
    return route.fulfill({ json: { status: true, data: questions } })
  })
  await page.route('**/user/threads?*', route => route.fulfill({ json: { status: true, data: [{
    ...questions[0], question: 'Question from the main feed',
  }] } }))
  await page.route(`**/user/thread/${questions[9].id}`, route =>
    route.fulfill({ json: { status: true, data: questions[9] } }))

  await page.goto(`/knkt?topicId=${topicId}`)
  const panel = page.getByRole('region', { name: 'Ask a question', exact: true })
  const feed = page.locator('.knkt-threads')
  const back = feed.getByRole('button', { name: 'Back to Threads', exact: true })
  const heading = feed.getByRole('heading', { name: 'Popular Threads', exact: true })
  const newPost = feed.getByRole('button', { name: /New Post/ })
  const list = panel.getByRole('list', { name: 'Questions' })
  const cards = list.getByRole('listitem')
  await expect(cards.first()).toBeVisible()
  await expect(heading).toBeVisible()
  await expect(back).toHaveCount(0)
  const newPostHeight = await newPost.evaluate(button => button.offsetHeight)
  await page.screenshot({ path: info.outputPath('knkt-questions-collapsed.png') })
  await expect(cards).toHaveCount(5)
  await expect(cards.first()).toHaveText(questions[0].question)
  await expect(cards.last()).toHaveText(questions[4].question)
  await page.clock.fastForward(6_000)
  await expect(cards).toHaveText(questions.slice(0, 5).map(({ question }) => question))
  await expect(panel.getByText('Question from the main feed')).toHaveCount(0)
  const more = panel.getByRole('button', { name: 'See All', exact: true })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  const togglePosition = () => panel.locator('.knkt-question-toggle').evaluate(button => ({
    top: button.getBoundingClientRect().top + window.scrollY,
    followsForm: button.previousElementSibling?.tagName === 'FORM',
  }))
  const collapsed = await togglePosition()
  expect(collapsed.followsForm).toBe(true)
  await more.click()

  const less = panel.getByRole('button', { name: 'See Less', exact: true })
  await expect(less).toHaveAttribute('aria-expanded', 'true')
  await expect(cards).toHaveCount(10)
  await expect(cards.last()).toHaveText(questions[9].question)
  await expect(list).toHaveCSS('overflow-y', 'visible')
  expect(await list.evaluate(element => element.scrollHeight)).toBe(await list.evaluate(element => element.clientHeight))
  const expanded = await togglePosition()
  expect(expanded.followsForm).toBe(true)
  expect(expanded.top).toBeGreaterThan(collapsed.top)
  await page.screenshot({ path: info.outputPath('knkt-questions-expanded.png'), fullPage: true })

  const lastQuestion = cards.last().getByRole('link')
  const originalTextColor = await lastQuestion.locator('span').evaluate(text => getComputedStyle(text).color)
  if (info.project.name === 'desktop') await lastQuestion.click()
  else await lastQuestion.press('Enter')
  await expect(page).toHaveURL(url => url.pathname === '/knkt' &&
    url.searchParams.get('topicId') === topicId && url.searchParams.get('threadId') === questions[9].id)
  await expect(lastQuestion).toHaveAttribute('aria-current', 'true')
  await expect(lastQuestion).toHaveCSS('background-clip', 'padding-box, border-box')
  await expect(lastQuestion).toHaveCSS('background-image', /linear-gradient\(110deg/)
  await expect(lastQuestion.locator('span')).toHaveCSS('color', originalTextColor)
  await expect(cards.first().getByRole('link')).toHaveCSS('background-image', 'none')
  const selectedThread = page.locator('.knkt-threads .knkt-thread').filter({ hasText: questions[9].question })
  await expect(selectedThread).toContainText(questions[9].question)
  await expect(selectedThread).toBeInViewport()
  await expect(selectedThread).toBeFocused()
  await expect(selectedThread).toHaveCSS('outline-style', 'none')
  await expect(selectedThread).toHaveCSS('background-image', 'none')
  await expect(back).toBeVisible()
  await expect(heading).toHaveCount(0)
  await expect(back).toHaveCSS('background-image', /linear-gradient\(110deg/)
  expect(await newPost.evaluate(button => button.offsetHeight)).toBe(newPostHeight)
  await page.screenshot({ path: info.outputPath('knkt-question-selected.png'), fullPage: true })

  if (info.project.name === 'desktop') await back.click()
  else await back.press('Enter')
  await expect(page).toHaveURL(new RegExp(`/knkt\\?topicId=${topicId}$`))
  await expect(feed.getByText('Question from the main feed')).toBeVisible()
  await expect(heading).toBeVisible()
  await expect(heading).toBeFocused()
  await expect(back).toHaveCount(0)
  await expect(lastQuestion).not.toHaveAttribute('aria-current')

  await less.click()
  await expect(cards).toHaveCount(5)
  await expect(more).toBeVisible()
  await expect.poll(async () => Math.abs((await togglePosition()).top - collapsed.top)).toBeLessThan(2)
  expect(latestRequests).toBe(1)
})

test('KNKT sidebar shows question previews and sends questions', async ({ page }, info) => {
  test.setTimeout(60000)
  await mockApi(page)
  const topicId = '555555555555555555555555'
  const createdId = '666666666666666666666666'
  const longQuestion = 'How can this community help new members find useful discussions, share their experiences, and get thoughtful answers when they are unsure where to start?'
  const threads = [
    { id: '777777777777777777777777', type: 2, title: 'Regular thread', question: 'Thread fallback text', userId: other },
    ...['How is everyone?', 'How can we welcome new members into our discussions?', longQuestion, 'What should we discuss next?'].map((question, index) => ({
      id: String(index + 1).padStart(24, '0'), type: 1,
      question, userId: other,
    })),
  ]
  const requests = []
  let releaseSuccess
  const waitForSuccess = new Promise(resolve => { releaseSuccess = resolve })
  await page.route('**/user/threads?*', route => route.fulfill({ json: { status: true, data: threads } }))
  await page.route('**/user/threads/latest-questions', route => route.fulfill({ json: { status: true, data: threads.filter(thread => thread.type === 1) } }))
  await page.route('**/user/thread', async route => {
    const body = route.request().postDataJSON()
    requests.push(body)
    if (requests.length === 1) return route.fulfill({ status: 503, json: { status: false } })
    await waitForSuccess
    const created = { ...body, id: createdId, userId: me, fname: 'Test' }
    threads.unshift(created)
    return route.fulfill({ json: { status: true, data: created } })
  })
  await page.route(`**/user/thread/${createdId}`, route =>
    route.fulfill({ json: { status: true, data: threads[0] } }))

  await page.goto('/knkt')
  const panel = page.getByRole('region', { name: 'Ask a question', exact: true })
  const previews = panel.getByRole('list').getByRole('listitem')
  await expect(previews).toHaveCount(4)
  await expect(panel.getByText('Thread fallback text')).toHaveCount(0)
  const panelBounds = await panel.boundingBox()
  const feedBounds = await page.locator('.knkt-threads').boundingBox()
  if (page.viewportSize().width > 800) {
    expect(feedBounds.x + feedBounds.width).toBeLessThan(panelBounds.x)
    expect(panelBounds.width).toBe(328)
  } else {
    expect(panelBounds.y + panelBounds.height).toBeLessThan(feedBounds.y)
  }
  await panel.screenshot({ path: info.outputPath('knkt-question-panel.png') })
  await expect(panel.getByRole('heading', { name: 'Ask a question', exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Ask a question', exact: true })).toHaveCount(0)
  const heights = await previews.evaluateAll(items => items.map(item => item.getBoundingClientRect().height))
  expect(heights[0]).toBeLessThan(heights[1])
  expect(heights[1]).toBeLessThan(heights[2])
  const longPreview = previews.nth(2).locator('span')
  await expect(longPreview).toHaveCSS('-webkit-line-clamp', '3')
  expect(await longPreview.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
  await expect(longPreview).toHaveText(longQuestion)
  const firstPreview = previews.first().getByText('How is everyone?')
  if (info.project.name === 'desktop') {
    const originalColor = await firstPreview.evaluate(element => getComputedStyle(element).color)
    await firstPreview.hover()
    await panel.screenshot({ path: info.outputPath('knkt-question-hover.png') })
    await expect(firstPreview).toHaveCSS('color', originalColor)
  }
  await expect(previews.getByRole('link')).toHaveCount(4)

  await expect(panel.getByRole('button', { name: 'See All', exact: true })).toHaveCount(0)

  const draft = panel.getByRole('textbox', { name: 'Your question' })
  const form = panel.getByRole('form', { name: 'Draft a question' })
  await draft.focus()
  await form.screenshot({ path: info.outputPath('knkt-question-focus.png') })
  await expect(draft).toHaveCSS('outline-style', 'none')
  await expect(form).toHaveCSS('background-clip', 'padding-box, border-box')
  await expect(form).toHaveCSS('background-image', /linear-gradient\(110deg/)
  await page.emulateMedia({ forcedColors: 'active' })
  await expect(form).toHaveCSS('outline-width', '2px')
  await expect(form).toHaveCSS('outline-style', 'solid')
  await page.emulateMedia({ forcedColors: 'none' })
  const send = panel.getByRole('button', { name: 'Send question' })
  const dialog = page.getByRole('dialog', { name: 'Ask or Share on KNKT(n)', exact: true })
  await expect(send).toBeDisabled()
  expect(await send.locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true)
  await draft.fill('  How can we support newer members?  ')
  await send.click()
  await expect(dialog.getByRole('textbox', { name: 'Question', exact: true })).toHaveValue('How can we support newer members?')
  await dialog.screenshot({ path: info.outputPath('knkt-question-details.png') })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(draft).toHaveValue('  How can we support newer members?  ')
  expect(requests).toHaveLength(0)
  await draft.press('Enter')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await send.click()

  await dialog.getByLabel('Location', { exact: true }).fill('Mumbai, India')
  await dialog.getByRole('button', { name: 'Categories', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Technology', exact: true }).click()
  const post = dialog.getByRole('button', { name: 'Post', exact: true })
  if (info.project.name === 'mobile') await post.tap()
  else await post.click()
  await expect(dialog.getByRole('alert')).toHaveText('Unable to post your question. Please try again.')
  await expect(dialog.getByRole('textbox', { name: 'Question', exact: true })).toHaveValue('How can we support newer members?')
  await expect(dialog.getByLabel('Location', { exact: true })).toHaveValue('Mumbai, India')
  await expect(dialog.getByRole('button', { name: 'Remove Technology' })).toBeVisible()
  await expect(post).toBeFocused()
  try {
    await post.press('Enter')
    const posting = dialog.getByRole('button', { name: 'Posting…', exact: true })
    await expect(posting).toBeVisible()
    await expect(posting).toBeDisabled()
    await expect(posting).toBeFocused()
    await expect(dialog.getByRole('status')).toHaveText('Posting your question…')
    await dialog.screenshot({ path: info.outputPath('knkt-question-posting.png') })
    await dialog.getByRole('button', { name: 'Close Ask or Share on KNKT(n)', exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
    await expect.poll(() => requests.length).toBe(2)
  } finally {
    releaseSuccess()
  }
  await expect(dialog).toHaveCount(0)
  await expect(draft).toHaveValue('')
  await expect(draft).toBeFocused()
  await expect(previews.first()).toHaveText('How can we support newer members?')
  expect(requests).toEqual(Array.from({ length: 2 }, () => ({
    type: 1, question: 'How can we support newer members?', location: 'Mumbai, India', topic: [topicId],
  })))
  await page.goto(`/knkt?threadId=${createdId}`)
  const feed = page.locator('.knkt-threads')
  await expect(feed.getByText('How can we support newer members?')).toBeVisible()
  await feed.screenshot({ path: info.outputPath('knkt-question-thread.png') })
  await expect(feed.getByRole('button', { name: 'Back to Threads', exact: true })).toHaveCount(0)
})

test('KNKT removes a deleted question from the sidebar while its refresh is pending', async ({ page }) => {
  await mockApi(page)
  const question = { id: '666666666666666666666666', type: 1, userId: me, question: 'A question I can delete' }
  const remaining = { id: '777777777777777777777777', type: 1, userId: other, question: 'A question to keep' }
  let deleted = false
  let refreshing = false
  let release
  const refresh = new Promise(resolve => { release = resolve })
  await page.route('**/user/threads?*', route => route.fulfill({
    json: { status: true, data: deleted ? [remaining] : [question, remaining] },
  }))
  await page.route('**/user/threads/latest-questions', async route => {
    if (deleted) {
      refreshing = true
      await refresh
    }
    return route.fulfill({ json: { status: true, data: deleted ? [remaining] : [question, remaining] } })
  })
  await page.route('**/user/thread?*', route => {
    expect(route.request().method()).toBe('DELETE')
    expect(new URL(route.request().url()).searchParams.get('threadId')).toBe(question.id)
    deleted = true
    return route.fulfill({ json: { status: true } })
  })

  try {
    await page.goto('/knkt')
    const panel = page.getByRole('region', { name: 'Ask a question', exact: true })
    await expect(panel.getByText(question.question)).toBeVisible()
    const ownThread = page.locator('.knkt-thread').filter({ hasText: question.question })
    await ownThread.getByRole('button', { name: 'Thread options' }).click()
    await ownThread.getByRole('menuitem', { name: 'Delete', exact: true }).click()
    await page.getByRole('dialog', { name: 'Delete Thread' }).getByRole('button', { name: 'Delete', exact: true }).click()
    await expect.poll(() => refreshing).toBe(true)
    await expect(panel.getByText(question.question)).toHaveCount(0)
    await expect(panel.getByText(remaining.question)).toBeVisible()
  } finally {
    release()
  }
})

test('thread options stay anchored and close on outside interaction', async ({ page }, info) => {
  await mockApi(page)
  await page.route('**/user/threads?*', route => route.fulfill({ json: { status: true, data: [
    { id: '777777777777777777777777', type: 2, title: 'Regular thread', userId: other },
  ] } }))

  await page.goto('/knkt')
  const thread = page.locator('.knkt-thread').filter({ hasText: 'Regular thread' })
  const options = thread.getByRole('button', { name: 'Thread options' })
  await options.scrollIntoViewIfNeeded()
  const closed = await options.boundingBox()
  await options.click()
  const report = thread.getByRole('menuitem', { name: 'Report' })
  await expect(report).toBeVisible()
  await thread.screenshot({ path: info.outputPath('knkt-thread-menu-open.png') })
  expect(await options.boundingBox()).toEqual(closed)

  const outside = thread.getByText('Regular thread', { exact: true })
  if (info.project.name === 'mobile') await outside.tap()
  else await outside.click()
  await thread.screenshot({ path: info.outputPath('knkt-thread-after-outside-press.png') })
  await expect(report).toBeHidden()
  await expect(options).toHaveAttribute('aria-expanded', 'false')

  await options.click()
  await expect(report).toBeVisible()
  await options.click()
  await expect(report).toBeHidden()
  await options.click()
  await report.click()
  await expect(page.getByRole('dialog', { name: 'Report Thread', exact: true })).toBeVisible()
})
