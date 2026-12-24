import { expect, test } from '@playwright/test'
import { mockApi, other } from './fixtures'

const placeholder = '/assets/logo_icons/profile_alt.avif'
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
  'base64',
)

test('Edit Profile adds and replaces a photo after Save and refresh', async ({ page }, info) => {
  const { calls } = await mockApi(page, { image: '', banner_image: '/unchanged-cover.png' })
  await page.route('**/unchanged-cover.png', route => route.fulfill({ contentType: 'image/png', body: image }))
  const uploads = []
  let signed = 0
  const imageUrl = (index) => new URL('/1436-profile-photo-' + index + '.png', info.project.use.baseURL).href
  const profileWrites = () => calls.filter(c => c.path === 'user/profile' && c.method === 'PUT')
  await page.route('**/api/v1/upload/sign?*', route => route.fulfill({
    json: { status: true, data: imageUrl(++signed) + '?test=signature' },
  }))
  await page.route('**/1436-profile-photo-*.png*', route => {
    if (route.request().method() === 'PUT') {
      uploads.push(new URL(route.request().url()).pathname)
      return route.fulfill({ status: 200, body: '' })
    }
    return route.fulfill({ contentType: 'image/png', body: image })
  })

  await page.goto('/edit-profile')
  const photo = page.getByAltText('Profile photo preview', { exact: true })
  const save = page.getByRole('button', { name: 'Save', exact: true })
  const choosePhoto = async (label, filename) => {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: label, exact: true }).click()
    await (await chooser).setFiles({ name: filename, mimeType: 'image/png', buffer: image })
    await expect(photo).toHaveAttribute('src', /^blob:/)
  }

  await page.getByRole('heading', { name: 'Basic Details' }).waitFor()
  await page.screenshot({ path: info.outputPath('1436-before-selection.png') })
  await expect(page.locator('.settings-profile-image')).toHaveRole('button')
  await expect(photo).toHaveAttribute('src', placeholder)
  await choosePhoto('Add profile photo', 'first.png')
  expect(uploads).toEqual([])
  expect(profileWrites()).toEqual([])
  await save.click()
  await expect(photo).toHaveAttribute('src', imageUrl(1))
  await page.reload()
  await expect(photo).toHaveAttribute('src', imageUrl(1))

  await choosePhoto('Replace profile photo', 'replacement.png')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(photo).toHaveAttribute('src', imageUrl(1))
  expect(uploads).toHaveLength(1)

  await page.getByRole('button', { name: 'Work Experience', exact: true }).click()
  await choosePhoto('Replace profile photo', 'replacement.png')
  await expect(page.getByRole('heading', { name: 'Basic Details' })).toBeVisible()
  await save.click()
  await expect(photo).toHaveAttribute('src', imageUrl(2))
  await page.reload()
  await expect(photo).toHaveAttribute('src', imageUrl(2))
  await expect.poll(() => photo.evaluate(element => element.naturalWidth)).toBeGreaterThan(0)
  await expect(page.getByRole('img', { name: 'Profile banner' })).toHaveAttribute('src', '/unchanged-cover.png')
  expect(profileWrites().map(c => c.body)).toEqual([
    { image: imageUrl(1), bio: 'Original bio', website: 'https://example.com' },
    { image: imageUrl(2), bio: 'Original bio', website: 'https://example.com' },
  ])
  expect(uploads).toEqual(['/1436-profile-photo-1.png', '/1436-profile-photo-2.png'])
  await page.screenshot({ path: info.outputPath('1436-replaced-after-refresh.png') })
})

test('My Profile updates its avatar in place and shows progress until the save is confirmed', async ({ page }, info) => {
  const { calls } = await mockApi(page, { image: '' })
  const savedUrl = new URL('/1436-direct-photo.png', info.project.use.baseURL).href
  await page.route('**/api/v1/upload/sign?*', route => route.fulfill({
    json: { status: true, data: savedUrl + '?test=signature' },
  }))
  let uploads = 0
  await page.route('**/1436-direct-photo.png*', route => {
    if (route.request().method() === 'PUT') {
      uploads++
      return route.fulfill({ status: 200, body: '' })
    }
    return route.fulfill({ contentType: 'image/png', body: image })
  })
  let attempt = 0
  let finishSave
  const waitForSave = new Promise(resolve => { finishSave = resolve })
  await page.route('**/api/v1/user/profile', async route => {
    if (route.request().method() !== 'PUT') return route.fallback()
    attempt++
    if (attempt === 1) return route.fulfill({ status: 500, json: { status: false } })
    await waitForSave
    return route.fallback()
  })

  await page.goto('/profile')
  const avatar = page.locator('.settings-profile-image')
  await expect(avatar.locator('img').first()).toHaveAttribute('src', placeholder)
  await page.screenshot({ path: info.outputPath('1436-my-profile-before-selection.png') })
  const pencil = avatar.locator('.settings-profile-edit-badge')
  await expect(pencil).toBeVisible()
  let mainNavigations = 0
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) mainNavigations++
  })
  const dialog = page.getByRole('dialog', { name: 'Update profile photo' })
  const update = dialog.getByRole('button', { name: 'Update', exact: true })
  async function choosePhoto() {
    const chooser = page.waitForEvent('filechooser')
    await pencil.click()
    await (await chooser).setFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: image })
    await expect(dialog.getByAltText('New profile photo')).toHaveAttribute('src', /^blob:/)
  }
  await choosePhoto()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  expect(uploads).toBe(0)
  await choosePhoto()
  await update.click()
  await expect(dialog.getByRole('alert')).toContainText('Unable to update profile photo')
  await expect(avatar.locator('img').first()).toHaveAttribute('src', placeholder)

  await update.click()
  try {
    await expect(dialog.getByRole('button', { name: 'Updating…' })).toBeDisabled()
    await expect(dialog.getByText('Updating', { exact: false })).toHaveCount(1)
    await page.screenshot({ path: info.outputPath('1436-avatar-updating.png') })
    await expect(avatar.locator('img').first()).toHaveAttribute('src', placeholder)
  } finally {
    finishSave()
  }
  await expect(dialog).toBeHidden()
  await expect(avatar.locator('img').first()).toHaveAttribute('src', savedUrl)
  await expect(page.getByRole('button', { name: 'Open account menu' }).locator('img:not(.header-account-chevron)')).toHaveAttribute('src', savedUrl)
  await expect(page).toHaveURL(/\/profile$/)
  await expect(pencil).toBeVisible()
  expect(mainNavigations).toBe(0)
  expect(uploads).toBe(1)
  expect(calls.find(c => c.path === 'user/profile' && c.method === 'PUT').body).toEqual({ image: savedUrl })
  await page.screenshot({ path: info.outputPath('1436-my-profile-updated.png') })

  await page.goto('/profile?userId=' + other)
  await expect(page.getByRole('heading', { name: 'Sample Member', level: 1 })).toBeVisible()
  await expect(page.locator('.settings-profile-image')).not.toHaveRole('button')
})


test('My Profile previews and saves a cover photo without reloading', async ({ page }, info) => {
  const previous = '/1436-previous-cover.png'
  const saved = new URL('/1436-new-cover.png', info.project.use.baseURL).href
  await mockApi(page, { banner_image: previous })
  await page.route('**/api/v1/upload/sign?*', route => route.fulfill({
    json: { status: true, data: saved + '?test=signature' },
  }))
  let uploads = 0
  await page.route('**/1436-*-cover.png*', route => {
    if (route.request().method() === 'PUT') {
      uploads++
      return route.fulfill({ status: 200, body: '' })
    }
    return route.fulfill({ contentType: 'image/png', body: image })
  })
  let finishSave
  const waitForSave = new Promise(resolve => { finishSave = resolve })
  const writes = []
  await page.route('**/api/v1/user/update-banner-image', async route => {
    writes.push(route.request().postDataJSON())
    await waitForSave
    return route.fulfill({ json: { status: true, data: { banner_image: saved } } })
  })

  await page.goto('/profile')
  const banner = page.getByRole('img', { name: 'Profile banner', exact: true })
  await expect(banner).toHaveAttribute('src', previous)
  await page.screenshot({ path: info.outputPath('1436-cover-before-selection.png') })
  let mainNavigations = 0
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) mainNavigations++
  })
  const dialog = page.getByRole('dialog', { name: 'Update cover photo' })
  const chooseCover = async () => {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Edit cover photo', exact: true }).click()
    await (await chooser).setFiles({
      name: 'cover.png', mimeType: 'image/png', buffer: image,
    })
    await expect(dialog.getByAltText('New cover photo')).toHaveAttribute('src', /^blob:/, { timeout: 2500 })
  }
  try {
    await chooseCover()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(uploads).toBe(0)
    expect(writes).toEqual([])
    await expect(banner).toHaveAttribute('src', previous)
    await chooseCover()
    await dialog.getByRole('button', { name: 'Update', exact: true }).click()
    await expect.poll(() => writes.length).toBe(1)
    await expect(dialog.getByRole('button', { name: 'Updating…' })).toBeDisabled()
    await expect(dialog.getByText('Updating', { exact: false })).toHaveCount(1)
    await expect(banner).toHaveAttribute('src', previous)
    await page.screenshot({ path: info.outputPath('1436-cover-updating.png') })
  } finally {
    finishSave()
  }
  await expect(dialog).toBeHidden()
  await expect(banner).toHaveAttribute('src', saved)
  await expect.poll(() => banner.evaluate(element => element.naturalWidth)).toBeGreaterThan(0)
  await expect(page.getByRole('button', { name: 'Edit cover photo', exact: true })).toBeFocused()
  expect(mainNavigations).toBe(0)
  expect(uploads).toBe(1)
  expect(writes).toEqual([{ banner_image: saved }])
  await page.screenshot({ path: info.outputPath('1436-cover-updated.png') })
})
