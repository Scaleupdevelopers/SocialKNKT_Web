import { test, expect } from '@playwright/test'
import { mockApi } from './fixtures'

test('question composer submits topic IDs and refreshes KNKT after success', async ({
  page,
}, info) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:5175)/, (route) => route.abort())
  const { calls } = await mockApi(page)
  await page.route('**/api/v1/user/threads/locations?*', (route) =>
    route.fulfill({
      json: { data: [{ _id: 'location-1', city: 'Mumbai', country: 'India' }] },
    }),
  )
  const runtimeErrors = []
  const consoleErrors = []
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    if (/^Failed to load resource:/.test(message.text())) return
    consoleErrors.push(message.text())
  })
  await page.goto('/knkt')
  await expect
    .poll(() => calls.filter((call) => call.path === 'user/threads').length)
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'New Post', exact: true }).click()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Create KNKT(n) Thread' }).click()
  const dialog = page.getByRole('dialog', { name: 'Ask or Share on KNKT(n)' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Question', { exact: true }).fill('How do we test this?')
  await dialog.getByLabel('Location', { exact: true }).fill('Mum')
  await expect(dialog.locator('.loading-skeleton')).toHaveCount(0)
  await dialog.getByRole('option', { name: 'Mumbai, India' }).click()
  await expect(dialog.getByLabel('Location', { exact: true })).toHaveValue('Mumbai, India')
  await expect(dialog.getByRole('listbox')).toHaveCount(0)
  await dialog.getByLabel('Question', { exact: true }).focus()
  await dialog.getByLabel('Location', { exact: true }).focus()
  await page.waitForTimeout(400)
  await expect(dialog.getByRole('listbox')).toHaveCount(0)
  await expect(dialog.getByLabel('Location', { exact: true })).toHaveCSS('outline-style', 'none')
  await dialog.getByRole('button', { name: 'Categories' }).click()
  await dialog.getByRole('checkbox', { name: 'Technology' }).check()
  await expect(dialog.getByRole('button', { name: 'Remove Technology' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Remove Technology' }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('checkbox', { name: 'Technology' })).not.toBeChecked()
  await dialog.getByRole('checkbox', { name: 'Technology' }).check()
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(dialog.locator('.ask-category-field')).toHaveCSS('display', 'flex')
  const chip = await dialog.locator('.ask-category-chip').boundingBox()
  const trigger = await dialog.getByRole('button', { name: 'Categories' }).boundingBox()
  expect(Math.abs((chip.y + chip.height / 2) - (trigger.y + trigger.height / 2))).toBeLessThan(5)
  const bounds = await dialog.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width)
  await page.screenshot({
    path: info.outputPath('question-composer-filled.png'),
    fullPage: true,
  })
  const readsBeforePost = calls.filter((call) => call.path === 'user/threads').length
  await dialog.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(
    calls.find((call) => call.path === 'user/thread' && call.method === 'POST').body,
  ).toEqual({
    type: 1,
    question: 'How do we test this?',
    location: 'Mumbai, India',
    topic: ['555555555555555555555555'],
  })
  await expect
    .poll(() => calls.filter((call) => call.path === 'user/threads').length)
    .toBe(readsBeforePost + 1)
  expect(runtimeErrors).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('signup preview reuses Header controls in a compact non-scrolling layout', async ({ page }, info) => {
  await mockApi(page)
  await page.goto('/home')
  await page.getByRole('button', { name: 'New Post', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Post', exact: true })
  const appearance = () => dialog.evaluate(element => {
    const selectors = ['.post-modal-user h3', '.post-profile-selector > button', '.post-modal-editor textarea']
    return selectors.map(selector => {
      const style = getComputedStyle(element.querySelector(selector))
      return [style.fontFamily, style.fontWeight, style.color, style.backgroundColor]
    })
  })
  const headerStyles = await appearance()
  await page.screenshot({ path: info.outputPath('header-composer.png'), fullPage: true })
  await page.getByRole('button', { name: 'Close Post' }).click()
  await page.goto('/add-media')
  await page.getByLabel('Content photos').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') })
  await expect(dialog).toBeVisible()
  expect(await appearance()).toEqual(headerStyles)
  await expect(dialog.getByRole('heading', { name: 'Post', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Close Post' })).toHaveCount(0)
  await expect(dialog.getByLabel('Caption')).toHaveAttribute('placeholder', 'Add caption to this media')
  await expect(dialog.locator('.post-profile-selector > button .profile-type-icon')).toHaveAttribute('src', '/assets/logo_icons/User and Briefcase Icon.png')
  const previewBounds = await dialog.boundingBox()
  expect(previewBounds.width).toBeLessThanOrEqual(600)
  expect(previewBounds.height).toBeLessThanOrEqual(600)
  await expect(dialog.locator('.content-preview-image > img')).toHaveCSS('object-fit', 'cover')
  await expect(dialog.locator('.content-preview-image')).toHaveCSS('border-top-width', '0px')
  await expect(dialog.locator('.content-preview-image')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect.poll(() => dialog.locator('.content-preview-image > img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true)
  async function checkFit() {
    const fits = await dialog.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      const actions = element.querySelector('.content-preview-actions').getBoundingClientRect()
      const image = element.querySelector('.content-preview-image').getBoundingClientRect()
      const caption = element.querySelector('.post-modal-editor').getBoundingClientRect()
      const aligned = [image, actions].every(rect =>
        Math.abs(rect.left - caption.left) < 1 && Math.abs(rect.right - caption.right) < 1)
      const buttons = [...element.querySelectorAll('.content-preview-actions button')].map(button => button.getBoundingClientRect())
      const equalButtons = Math.abs(buttons[0].width - buttons[1].width) < 1
      return aligned && equalButtons && element.scrollHeight <= element.clientHeight + 1 && bounds.top >= 0 &&
        bounds.bottom <= innerHeight && actions.bottom <= bounds.bottom && image.height > 40
    })
    expect(fits).toBe(true)
  }
  await checkFit()
  await dialog.getByLabel('Caption').click()
  await expect(dialog.getByLabel('Caption')).toHaveCSS('outline-style', 'none')
  await expect(dialog.locator('.post-modal-editor')).toHaveCSS('border-top-color', 'rgb(119, 119, 119)')
  await dialog.getByLabel('Caption').fill('Caption focus check')
  await expect(dialog.getByLabel('Caption')).toHaveValue('Caption focus check')
  await page.screenshot({ path: info.outputPath('caption-focus.png') })
  await page.getByRole('button', { name: 'Audience: Both' }).click()
  await expect(page.getByRole('menuitem', { name: 'Professional' }).locator('img')).toHaveAttribute('src', '/assets/logo_icons/Professional.svg')
  await page.screenshot({ path: info.outputPath('signup-shared-composer.png'), fullPage: true })
  await page.getByRole('menuitem', { name: 'Personal' }).click()
  await expect(page.getByRole('button', { name: 'Audience: Personal' })).toBeVisible()
  await expect(dialog.locator('.post-profile-selector > button .profile-type-icon')).toHaveAttribute('src', '/assets/logo_icons/personal.svg')
  await page.setViewportSize({ width: 844, height: 390 })
  await checkFit()
  await page.screenshot({ path: info.outputPath('compact-landscape.png') })
})

test('stalled signup upload releases Saving and keeps the selected image for retry', async ({ page }) => {
  await mockApi(page)
  await page.clock.install()
  await page.route('**/upload/sign?*', route => route.fulfill({ json: {
    status: true, data: 'http://127.0.0.1:5175/stalled-upload.png?signature=test',
  } }))
  let uploads = 0
  await page.route('**/stalled-upload.png?*', route => {
    uploads++
    if (uploads > 1) return route.fulfill({ status: 200, body: '' })
  })
  await page.goto('/add-media')
  await page.getByLabel('Profile Picture', { exact: true }).setInputFiles({
    name: 'avatar.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
  })
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect.poll(() => uploads).toBe(1)
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  await page.clock.fastForward(120001)
  await expect(page.getByRole('alert')).toContainText('Your selections are kept')
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled()
  await expect(page.locator('.media-preview')).toBeVisible()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect.poll(() => uploads).toBe(2)
  await expect(page).toHaveURL(/\/home$/)
})
