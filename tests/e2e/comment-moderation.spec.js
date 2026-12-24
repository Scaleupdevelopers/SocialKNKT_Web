import { expect, test } from '@playwright/test'
import { me, mockApi, other, postId } from './fixtures'

const surfaces = [
  { name: 'Home', path: '/home', feed: 'post', api: 'post', idKey: 'postId', button: '2 Comments' },
  { name: 'Flicks', path: '/flicks', feed: 'flick', api: 'post', idKey: 'postId', button: 'Comments' },
  { name: 'KNKT', path: '/knkt', feed: 'threads', api: 'thread', idKey: 'threadId', button: '2 Comments' },
]

for (const surface of surfaces) {
  test(`${surface.name} unlocks Delete for the reported comment and restores it on reload`, async ({ page }, info) => {
    await mockApi(page)
    const items = ['Comment to report', 'Unreported sibling'].map((comment, index) => ({
      id: `moderation-comment-${index}`, userId: other, comment,
    }))
    const reports = new Set()
    const api = `**/user/${surface.api}/comment`
    await page.route(`**/user/${surface.feed}?*`, route => route.fulfill({ json: {
      status: true, data: [{
        id: postId, userId: me, commentCount: items.length, fname: 'Test', username: 'viewer',
        description: 'Moderation example', title: 'Moderation example', topic: [],
      }],
    } }))
    await page.route(`${api}?*`, route => {
      const header = route.request().headers().authorization
      return route.fulfill({ json: { status: true, totalCount: items.length, data: items.map(item => ({
        ...item,
        isReportedByViewer: reports.has(`${header}:${item.id}`),
        canDelete: header === 'Bearer synthetic-test-token' && reports.has(`${header}:${item.id}`),
      })) } })
    })
    await page.route(`${api}/report`, route => {
      const header = route.request().headers().authorization
      const body = route.request().postDataJSON()
      expect(body).toEqual({ [surface.idKey]: postId, commentId: items[0].id, description: 'Spam or misleading content' })
      reports.add(`${header}:${body.commentId}`)
      return route.fulfill({ json: { status: true, data: {
        commentId: body.commentId, isReportedByViewer: true, canDelete: header === 'Bearer synthetic-test-token',
      } } })
    })

    const openComments = () => page.getByRole('button', { name: surface.button, exact: true }).click()
    const comments = page.getByRole('dialog', { name: 'Comments' })
    const options = text => comments.locator('.comment-item').filter({ hasText: text }).getByLabel('Comment options')
    const menu = comments.locator('.comment-options-menu')
    const deleteItem = menu.getByRole('button', { name: 'Delete', exact: true })
    const reported = menu.getByRole('button', { name: 'Reported', exact: true })
    const reportItem = menu.getByRole('button', { name: 'Report', exact: true })

    await page.goto(surface.path)
    await openComments()
    await options(items[0].comment).click()
    await expect(reportItem).toBeVisible()
    await menu.screenshot({ path: info.outputPath('comment-before-report.png') })
    await expect(deleteItem).toHaveCount(0)
    await reportItem.click()
    const reportForm = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Report Comment' }) })
    await reportForm.getByLabel('Spam or misleading content').check()
    await reportForm.getByRole('button', { name: 'Report', exact: true }).click()
    await expect(reportForm).toHaveCount(0)

    await options(items[0].comment).click()
    await expect(deleteItem).toBeVisible()
    await expect(reported).toBeDisabled()
    expect(await reported.locator('span').evaluate(label => {
      const range = document.createRange()
      range.selectNodeContents(label)
      return range.getClientRects().length
    })).toBe(1)
    await menu.screenshot({ path: info.outputPath('comment-after-report.png') })
    await options(items[1].comment).click()
    await expect(reportItem).toBeVisible()
    await expect(deleteItem).toHaveCount(0)

    await page.reload()
    await openComments()
    await options(items[0].comment).click()
    await expect(deleteItem).toBeVisible()
    await expect(reported).toBeDisabled()
    expect(reports.size).toBe(1)
  })
}

test('a post with one comment and one reply uses singular labels (#1438)', async ({ page }, info) => {
  await mockApi(page)
  await page.route(`**/user/post/${postId}`, route => route.fulfill({ json: {
    status: true, data: { id: postId, userId: me, description: 'Count example', commentCount: 1 },
  } }))
  await page.route('**/user/post/comment?*', route => route.fulfill({ json: {
    status: true, totalCount: 1,
    data: [{ id: 'parent', userId: other, comment: 'Sample comment', commentReplies: 1 }],
  } }))
  await page.route('**/user/post/comment/reply?*', route => route.fulfill({ json: {
    status: true, totalCount: 1, data: [{ id: 'child', userId: me, comment: 'Sample reply' }],
  } }))
  await page.goto(`/home?postId=${postId}`)
  const comments = page.getByRole('button', { name: '1 Comment', exact: true })
  await comments.screenshot({ path: info.outputPath('1438-comment-count.png') })
  await comments.click()
  const replies = page.getByRole('button', { name: 'View 1 Reply', exact: true })
  await replies.screenshot({ path: info.outputPath('1438-reply-count.png') })
  await replies.click()
  await expect(page.getByText('Sample reply', { exact: true })).toBeVisible()
})
