import { expect, test } from '@playwright/test'
import { mockApi } from './fixtures'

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
