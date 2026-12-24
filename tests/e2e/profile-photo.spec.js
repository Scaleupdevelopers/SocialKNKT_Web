import { expect, test } from '@playwright/test'
import { mockApi, other } from './fixtures'

const placeholder = '/assets/logo_icons/profile_alt.avif'
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
  'base64',
)

test('Edit Profile saves the avatar separately from profile details', async ({ page }, info) => {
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
  const avatar = page.getByAltText('Profile photo preview', { exact: true })
  const firstName = page.getByLabel('First Name', { exact: true })
  const dialog = page.getByRole('dialog', { name: 'Update profile photo' })
  const choosePhoto = async (label) => {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: label, exact: true }).click()
    await (await chooser).setFiles({ name: 'profile.png', mimeType: 'image/png', buffer: image })
    await expect(dialog.getByAltText('New profile photo')).toHaveAttribute('src', /^blob:/, { timeout: 2500 })
  }

  await firstName.fill('Draft name')
  await page.screenshot({ path: info.outputPath('1436-edit-draft-before-photo.png') })
  await choosePhoto('Add profile photo')
  await page.screenshot({ path: info.outputPath('1436-edit-avatar-preview.png') })
  await expect(avatar).toHaveAttribute('src', placeholder)
  expect(uploads).toEqual([])
  expect(profileWrites()).toEqual([])
  await dialog.getByRole('button', { name: 'Update', exact: true }).click()
  await expect(avatar).toHaveAttribute('src', imageUrl(1))
  await expect(dialog).toBeHidden()
  await expect(firstName).toHaveValue('Draft name')
  await expect(page).toHaveURL(/\/edit-profile$/)
  expect(profileWrites().map(c => c.body)).toEqual([{ image: imageUrl(1) }])
  await page.screenshot({ path: info.outputPath('1436-edit-draft-after-photo.png') })

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => profileWrites().length).toBe(2)
  expect(profileWrites()[1].body).toEqual({
    fname: 'Draft name', bio: 'Original bio', website: 'https://example.com',
  })
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  await expect(avatar).toHaveAttribute('src', imageUrl(1))

  const experience = page.getByRole('button', { name: 'Work Experience', exact: true })
  await experience.click()
  await choosePhoto('Replace profile photo')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(avatar).toHaveAttribute('src', imageUrl(1))
  expect(uploads).toHaveLength(1)

  await choosePhoto('Replace profile photo')
  await dialog.getByRole('button', { name: 'Update', exact: true }).click()
  await expect(avatar).toHaveAttribute('src', imageUrl(2))
  await expect(experience).toHaveAttribute('aria-current', 'page')
  expect(profileWrites()[2].body).toEqual({ image: imageUrl(2) })
  expect(uploads).toEqual(['/1436-profile-photo-1.png', '/1436-profile-photo-2.png'])
  await expect(page.getByRole('img', { name: 'Profile banner' })).toHaveAttribute('src', '/unchanged-cover.png')

  await page.reload()
  await expect(avatar).toHaveAttribute('src', imageUrl(2))
  await expect(firstName).toHaveValue('Draft name')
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


for (const [route, label] of [['/profile', 'My Profile'], ['/edit-profile', 'Edit Profile']]) {
  test(`${label} previews and saves a cover photo without reloading`, async ({ page }, info) => {
    const previous = '/1436-previous-cover.png'
    const saved = new URL('/1436-new-cover.png', info.project.use.baseURL).href
    await mockApi(page, { banner_image: previous })
    await page.route('**/api/v1/upload/sign?*', route => route.fulfill({
      json: { status: true, data: saved + '?test=signature' },
    }))
    let uploads = 0
    let finishImage
    let remoteRequested = false
    const waitForImage = new Promise(resolve => { finishImage = resolve })
    await page.route('**/1436-*-cover.png*', async route => {
      if (route.request().method() === 'PUT') {
        uploads++
        return route.fulfill({ status: 200, body: '' })
      }
      if (route.request().url() === saved) {
        remoteRequested = true
        await waitForImage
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

    await page.goto(route)
    const firstName = page.getByLabel('First Name', { exact: true })
    if (route === '/edit-profile') await firstName.fill('Unsaved name')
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
    try {
      await expect(dialog).toBeHidden()
      await expect.poll(() => remoteRequested).toBe(true)
      await page.screenshot({ path: info.outputPath('1436-cover-waiting-for-download.png') })
      await expect(banner).toHaveAttribute('src', /^blob:/, { timeout: 2500 })
      await expect.poll(() => banner.evaluate(element => element.naturalWidth)).toBeGreaterThan(0)
    } finally {
      finishImage()
    }
    await expect(banner).toHaveAttribute('src', saved)
    await expect.poll(() => banner.evaluate(element => element.naturalWidth)).toBeGreaterThan(0)
    await expect(page.getByRole('button', { name: 'Edit cover photo', exact: true })).toBeFocused()
    expect(mainNavigations).toBe(0)
    if (route === '/edit-profile') await expect(firstName).toHaveValue('Unsaved name')
    expect(uploads).toBe(1)
    expect(writes).toEqual([{ banner_image: saved }])
    await page.screenshot({ path: info.outputPath('1436-cover-updated.png') })
  })
}
