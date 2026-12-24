import { expect, test } from '@playwright/test'
import { mockApi, me, other } from './fixtures'

test('Home displays private post images through the signed-in session and clears them on logout', async ({ page }, info) => {
  await mockApi(page, {}, { seedSession: false })
  await page.addInitScript(({ id }) => {
    if (sessionStorage.getItem('private-image-test-seeded')) return
    sessionStorage.setItem('private-image-test-seeded', '1')
    localStorage.setItem('socialknkt_auth', JSON.stringify({ token: 'fixture-session', user: { id } }))
  }, { id: me })
  const path = '/private-post-image/' + other + '/0123456789abcdef0123456789abcdef.png'
  const imageRequests = []
  await page.route('**/user/post?*', route => route.fulfill({
    json: { status: true, data: [{
      id: 'synthetic-image-post', userId: other, fname: 'Sample', lname: 'Member',
      postType: 2, mediaType: 'image', media: path, description: 'Restricted QA image',
    }] },
  }))
  await page.route('**/api/v1' + path, route => {
    const authorized = Boolean(route.request().headers().authorization)
    imageRequests.push(authorized)
    if (!authorized) return route.fulfill({ status: 401 })
    return route.fulfill({
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64'),
    })
  })

  await page.goto('/home')
  const image = page.getByRole('img', { name: "Sample Member's post" })
  await expect(image).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => image.evaluate(element => element.naturalWidth)).toBeGreaterThan(0)
  const signedInRequests = imageRequests.length
  expect(signedInRequests).toBeGreaterThan(0)
  expect(imageRequests.every(Boolean)).toBe(true)
  await page.screenshot({ path: info.outputPath('1447-authorized-post-image.png') })
  await page.getByRole('button', { name: 'Open account menu' }).click()
  await page.getByText('Log out', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Login', exact: true })).toBeVisible()
  await expect(image).toHaveCount(0)
  expect(imageRequests).toHaveLength(signedInRequests)
})
