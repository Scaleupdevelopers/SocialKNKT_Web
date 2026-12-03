import { expect, test } from '@playwright/test'
import { mockApi, other } from './fixtures'

const oldHeadshot = 'https://files.example.test/old-headshot.png'
const oldCertificate = 'https://files.example.test/old-certificate.pdf'
const oldResume = 'https://files.example.test/old-resume.pdf'
const photo = {
  name: 'headshot.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jIXQAAAAASUVORK5CYII=', 'base64'),
}
function previewPdf() {
  const content = '0.2 0.3 0.6 rg 15 15 70 100 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 130] /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
  ]
  let body = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = body.length
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const xref = offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  return Buffer.from(`${body}xref\n0 5\n0000000000 65535 f \n${xref}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF`)
}

const pdf = { name: 'document.pdf', mimeType: 'application/pdf', buffer: previewPdf() }

async function openProfilePosts(page, path = '/profile') {
  await page.goto(path)
  await page.locator('.profile-tabs').getByRole('button', { name: 'Posts', exact: true }).click()
  const sidebar = page.getByRole('complementary', { name: 'Profile documents' })
  await expect(sidebar).toBeVisible()
  return sidebar
}

async function mockUploads(page) {
  const files = []
  await page.route('**/upload/sign?*', (route) => {
    const extension = new URL(route.request().url()).searchParams.get('ext') || 'pdf'
    const url = new URL(`/attachment-fixture/${files.length + 1}.${extension}`, route.request().url()).href
    files.push(url)
    return route.fulfill({ json: { status: true, data: url + '?signed=test' } })
  })
  await page.route('**/attachment-fixture/**', route => route.fulfill({
    status: 200, contentType: 'image/png', body: photo.buffer,
  }))
  await page.route('https://files.example.test/old-headshot.png', route =>
    route.fulfill({ status: 200, contentType: 'image/png', body: photo.buffer }))
  return files
}

async function chooseFile(page, button, file) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()])
  await chooser.setFiles(file)
}

async function expectFilePreview(picker, file) {
  await expect(picker.getByText(file.name, { exact: true })).toHaveCount(0)
  await expect(picker.getByRole('img', { name: 'Selected file preview' })).toHaveJSProperty('complete', true)
  await expect.poll(() => picker.locator('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0)
}

async function expectNoFormatHint(dialog) {
  await expect(dialog.getByText(/up to \d+ MB|JPG, PNG or WebP/)).toHaveCount(0)
}

test('profile attachments open from Posts and update only the selected attachment', async ({ page }, info) => {
  const { calls } = await mockApi(page, {
    headshot: [oldHeadshot], certificates_or_licences: [oldCertificate], resume: oldResume,
  })
  const uploaded = await mockUploads(page)
  const sidebar = await openProfilePosts(page)
  await sidebar.screenshot({ path: info.outputPath('profile-attachment-cards.png') })

  await sidebar.getByRole('button', { name: 'Manage headshots', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'Headshots', exact: true })
  await dialog.screenshot({ path: info.outputPath('headshot-editor-empty.png') })
  await expect(dialog.getByRole('button', { name: /^Replace/ })).toHaveCount(0)
  await expect(dialog.getByText('Headshot 1', { exact: true })).toHaveCount(0)
  let picker = dialog.getByRole('button', { name: 'Add image', exact: true })
  const firstPhoto = { ...photo, name: 'first-choice.png' }
  await chooseFile(page, picker, firstPhoto)
  await expect(picker.getByRole('img', { name: 'Selected file preview' })).toHaveJSProperty('complete', true)
  await dialog.screenshot({ path: info.outputPath('headshot-first-selection.png') })
  await expectFilePreview(picker, firstPhoto)
  await expectNoFormatHint(dialog)
  await expect(dialog.locator('input[type="file"]')).toHaveAttribute('accept', 'image/*')
  await chooseFile(page, picker, photo)
  await expectFilePreview(picker, photo)
  await expect(dialog.getByText(firstPhoto.name)).toHaveCount(0)
  expect(uploaded).toHaveLength(0)
  await dialog.screenshot({ path: info.outputPath('headshot-editor.png') })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(sidebar.getByRole('button', { name: 'View headshot 2' })).toBeVisible()

  await sidebar.getByRole('button', { name: 'Manage certificates', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Certificates and licenses', exact: true })
  await expectNoFormatHint(dialog)
  await expect(dialog.locator('input[type="file"][accept]')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /^Replace/ })).toHaveCount(0)
  picker = dialog.getByRole('button', { name: 'Add certificate', exact: true })
  const certificate = { name: 'certificate.txt', mimeType: 'text/plain', buffer: Buffer.from('Test certificate') }
  await chooseFile(page, picker, certificate)
  await expect(picker.getByRole('img', { name: 'File selected' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  await chooseFile(page, picker, pdf)
  await expectFilePreview(picker, pdf)
  await dialog.screenshot({ path: info.outputPath('certificate-editor.png') })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(sidebar.getByRole('button', { name: 'View certificate 1' })).toBeVisible()
  await expect(sidebar.getByRole('button', { name: 'View certificate 2' })).toBeVisible()

  const resumeTrigger = sidebar.getByRole('button', { name: 'Manage resume', exact: true })
  await resumeTrigger.click()
  dialog = page.getByRole('dialog', { name: 'Resume', exact: true })
  await expectNoFormatHint(dialog)
  await expect(dialog.locator('input[type="file"][accept]')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /^Replace/ })).toHaveCount(0)
  picker = dialog.getByRole('button', { name: 'Choose resume', exact: true })
  await chooseFile(page, picker, pdf)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(uploaded).toHaveLength(2)
  await expect(resumeTrigger).toBeFocused()
  await resumeTrigger.click()
  const resumeFile = { ...pdf, name: 'resume.PDF', mimeType: 'application/octet-stream' }
  await chooseFile(page, picker, resumeFile)
  await expectFilePreview(picker, resumeFile)
  await dialog.screenshot({ path: info.outputPath('resume-editor.png') })
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  expect(calls.filter(call => call.path === 'user/profile' && call.method === 'PUT').map(call => call.body)).toEqual([
    { headshot: [oldHeadshot, uploaded[0]] },
    { certificates_or_licences: [oldCertificate, uploaded[1]] },
    { resume: uploaded[2] },
  ])
  await page.reload()
  const reloaded = await openProfilePosts(page)
  await expect(reloaded.getByRole('button', { name: 'View headshot 2' })).toBeVisible()
  await expect(reloaded.getByRole('button', { name: 'View certificate 2' })).toBeVisible()
  await expect(reloaded.getByRole('button', { name: 'View resume' })).toBeVisible()
})

test('profile attachments are read-only on another profile', async ({ page }) => {
  await mockApi(page)
  await page.route('**/user/profile/get-other-user-profile*', route => route.fulfill({
    json: { status: true, data: {
      id: other, fname: 'Sample', profileType: 1, headshot: [oldHeadshot],
      certificates_or_licences: [oldCertificate], resume: oldResume,
    } },
  }))
  await page.route(oldResume, route => route.fulfill({
    contentType: 'application/pdf', body: pdf.buffer, headers: { 'access-control-allow-origin': '*' },
  }))
  const sidebar = await openProfilePosts(page, '/profile?userId=' + other)
  await expect(sidebar.getByRole('button', { name: 'View headshot 1' })).toBeVisible()
  await expect(sidebar.getByRole('button', { name: /^Manage / })).toHaveCount(0)
  await expect(sidebar.getByRole('button', { name: /^Delete / })).toHaveCount(0)
  await sidebar.getByRole('button', { name: 'View resume' }).click()
  await expect(page.getByRole('dialog', { name: 'Resume', exact: true }).getByRole('button', { name: 'Delete resume' })).toHaveCount(0)
})

test('profile attachments reject headshot documents, allow a large GIF and retry save', async ({ page }, info) => {
  const { calls } = await mockApi(page)
  const uploaded = await mockUploads(page)
  let saveAttempts = 0
  await page.route('**/user/profile', (route) => {
    if (route.request().method() === 'PUT' && ++saveAttempts === 1) {
      return route.fulfill({ status: 503, json: { status: false } })
    }
    return route.fallback()
  })
  const sidebar = await openProfilePosts(page)
  await sidebar.getByRole('button', { name: 'Manage headshots', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Headshots', exact: true })
  const add = dialog.getByRole('button', { name: 'Add image' })
  const save = dialog.getByRole('button', { name: 'Save', exact: true })
  await chooseFile(page, add, pdf)
  await dialog.screenshot({ path: info.outputPath('headshot-document-selection.png') })
  await expect(dialog.getByRole('alert')).toHaveText('Choose an image for your headshot.')
  await expect(save).toBeDisabled()
  expect(uploaded).toHaveLength(0)

  const buffer = Buffer.alloc(16 * 1024 * 1024)
  Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64').copy(buffer)
  const gif = { name: 'headshot.gif', mimeType: 'image/gif', buffer }

  await chooseFile(page, add, gif)
  await expectFilePreview(add, gif)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(save).toBeEnabled()
  expect(uploaded).toHaveLength(0)
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('Try Save again')
  await expectFilePreview(add, gif)
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(sidebar.getByRole('button', { name: 'View headshot 1' })).toBeVisible()
  expect(uploaded).toHaveLength(1)
  expect(uploaded[0]).toMatch(/\.gif$/)
  expect(saveAttempts).toBe(2)
  expect(calls.filter(call => call.path === 'user/profile' && call.method === 'PUT')).toHaveLength(1)
})

async function expectDeleteBelowView(sidebar, deleteLabel, viewLabel) {
  const trash = sidebar.getByRole('button', { name: deleteLabel, exact: true })
  const view = sidebar.getByRole('button', { name: viewLabel, exact: true })
  const card = sidebar.locator('.profile-attachment-preview-card').filter({ hasText: viewLabel })
  await expect(card.getByRole('button', { name: deleteLabel, exact: true })).toBeVisible()
  await expect(trash).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(trash).toHaveCSS('width', '24px')
  await expect(trash).toHaveCSS('border-radius', '50%')
  await expect(trash.locator('img')).toHaveCSS('filter', 'brightness(0.88)')
  const icon = await trash.locator('img').boundingBox()
  const label = await view.getByText(viewLabel, { exact: true }).boundingBox()
  expect(icon.width).toBe(13.5)
  expect(icon.y).toBeGreaterThan(label.y)
}

test('profile attachment removal preserves the other attachments', async ({ page }, info) => {
  test.setTimeout(60000)
  const secondHeadshot = 'https://files.example.test/second-headshot.png'
  const secondCertificate = 'https://files.example.test/second-certificate.pdf'
  const { calls } = await mockApi(page, {
    headshot: [oldHeadshot, secondHeadshot],
    certificates_or_licences: [oldCertificate, secondCertificate],
    resume: oldResume,
  })
  await mockUploads(page)
  await page.route('https://files.example.test/second-headshot.png', route =>
    route.fulfill({ contentType: 'image/png', body: photo.buffer }))
  await page.route(oldResume, route => route.fulfill({
    contentType: 'application/pdf', body: pdf.buffer, headers: { 'access-control-allow-origin': '*' },
  }))
  let failed = false
  await page.route('**/user/profile', route => {
    const request = route.request()
    if (request.method() === 'PUT' && request.postDataJSON()?.certificates_or_licences && !failed) {
      failed = true
      return route.fulfill({ status: 503, json: { status: false } })
    }
    return route.fallback()
  })
  const sidebar = await openProfilePosts(page)
  await sidebar.screenshot({ path: info.outputPath('attachment-delete-controls.png') })
  await expectDeleteBelowView(sidebar, 'Delete certificates', 'View certificate 1')
  await expectDeleteBelowView(sidebar, 'Delete resume', 'View resume')
  const secondDot = sidebar.getByRole('button', { name: 'Show headshot 2', exact: true })
  await secondDot.click()
  await expect(secondDot).toHaveAttribute('aria-current', 'true')
  const headshotsButton = sidebar.getByRole('button', { name: 'Delete headshots', exact: true })
  await headshotsButton.click()
  const headshots = page.getByRole('dialog', { name: 'Delete headshots', exact: true })
  await expect(headshots.getByRole('listitem')).toHaveCount(2)
  await headshots.screenshot({ path: info.outputPath('headshot-delete-list.png') })
  await expect(headshots.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0)
  const firstHeadshot = headshots.getByRole('button', { name: 'Delete headshot 1', exact: true })
  await firstHeadshot.click()
  const headshotConfirm = page.getByRole('dialog', { name: 'Delete headshot 1', exact: true })
  await expect(headshotConfirm.getByText('Remove headshot 1 from your profile?')).toBeVisible()
  await expect(headshotConfirm.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(headshots.getByRole('listitem')).toHaveCount(2)
  await expect(firstHeadshot).toBeFocused()
  expect(calls.filter(call => call.method === 'PUT' && call.path === 'user/profile')).toHaveLength(0)
  await firstHeadshot.click()
  await headshotConfirm.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(headshots.getByRole('listitem')).toHaveCount(1)
  await headshots.getByRole('button', { name: 'Close Delete headshots', exact: true }).click()
  await expect(headshotsButton).toBeFocused()
  await expect(secondDot).toHaveCount(0)
  await expect(sidebar.getByRole('button', { name: 'Show headshot 1', exact: true })).toHaveAttribute('aria-current', 'true')
  await expect(sidebar.getByRole('button', { name: 'View headshot 1' }).locator('img')).toHaveAttribute('src', secondHeadshot)

  await sidebar.getByRole('button', { name: 'Delete certificates', exact: true }).click()
  const certificates = page.getByRole('dialog', { name: 'Delete certificates', exact: true })
  await expect(certificates.getByRole('listitem')).toHaveCount(2)
  await expect(certificates.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0)
  await certificates.screenshot({ path: info.outputPath('certificate-delete-list.png') })
  await certificates.getByRole('button', { name: 'Delete certificate 2', exact: true }).click()
  const certificateConfirm = page.getByRole('dialog', { name: 'Delete certificate 2', exact: true })
  const deleteCertificate = certificateConfirm.getByRole('button', { name: 'Delete', exact: true })
  await deleteCertificate.click()
  await expect(certificateConfirm.getByRole('alert')).toHaveText('Unable to remove the attachment. Try again.')
  await expect(deleteCertificate).toBeFocused()
  await deleteCertificate.click()
  await expect(certificates.getByRole('listitem')).toHaveCount(1)
  await certificates.getByRole('button', { name: 'Close Delete certificates', exact: true }).click()

  await sidebar.getByRole('button', { name: 'Delete resume', exact: true }).click()
  const resume = page.getByRole('dialog', { name: 'Delete resume', exact: true })
  await expect(resume.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
  await resume.getByRole('button', { name: 'Cancel', exact: true }).click()
  await sidebar.getByRole('button', { name: 'View resume', exact: true }).click()
  const viewer = page.getByRole('dialog', { name: 'Resume', exact: true })
  await expect(viewer.getByRole('img', { name: 'Document page 1', exact: true })).toBeVisible({ timeout: 15000 })
  await viewer.screenshot({ path: info.outputPath('resume-delete-viewer.png') })
  await viewer.getByRole('button', { name: 'Delete resume', exact: true }).click()
  await expect(viewer).toHaveCount(0)
  await resume.screenshot({ path: info.outputPath('resume-delete-confirmation.png') })
  await resume.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(resume).toHaveCount(0)
  await expect(sidebar.getByText('No resume available')).toBeVisible()
  await expect(sidebar.getByRole('button', { name: 'Manage resume', exact: true })).toBeFocused()

  expect(calls.filter(call => call.method === 'PUT' && call.path === 'user/profile').map(call => call.body)).toEqual([
    { headshot: [secondHeadshot] },
    { certificates_or_licences: [oldCertificate] },
    { resume: '' },
  ])
  await sidebar.getByRole('button', { name: 'Manage headshots', exact: true }).click()
  const editor = page.getByRole('dialog', { name: 'Headshots', exact: true })
  await chooseFile(page, editor.getByRole('button', { name: 'Add image', exact: true }), photo)
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expect(sidebar.getByRole('button', { name: 'Show headshot 1', exact: true })).toHaveAttribute('aria-current', 'true')
  await page.reload()
  const saved = await openProfilePosts(page)
  await expect(saved.getByRole('button', { name: 'View headshot 1' }).locator('img')).toHaveAttribute('src', secondHeadshot)
  await expect(saved.getByRole('button', { name: 'View certificate 2' })).toHaveCount(0)
  await expect(saved.getByText('No resume available')).toBeVisible()
})

test('profile attachment carousel dots track scrolling and open the selected preview', async ({ page }, info) => {
  const files = (item, count) => Array.from({ length: count }, (_, index) => `https://carousel.example.test/${item}-${index + 1}.png`)
  await mockApi(page, { headshot: files('headshot', 3), certificates_or_licences: files('certificate', 4), resume: oldResume })
  await page.route('https://carousel.example.test/**', route =>
    route.fulfill({ contentType: 'image/png', body: photo.buffer }))
  const sidebar = await openProfilePosts(page)

  for (const [label, item, count] of [['Headshots', 'headshot', 3], ['Certificates and licenses', 'certificate', 4]]) {
    const strip = sidebar.getByRole('group', { name: label, exact: true })
    const pagination = sidebar.getByRole('group', { name: `${label} pages`, exact: true })
    const dots = pagination.getByRole('button')
    const previous = sidebar.getByRole('button', { name: `Previous ${item}`, exact: true })
    const next = sidebar.getByRole('button', { name: `Next ${item}`, exact: true })
    await expect(dots).toHaveCount(count)
    await expect(dots.first()).toHaveAttribute('aria-current', 'true')
    const previewBounds = await strip.boundingBox()
    await expect(pagination).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const dotBounds = await pagination.boundingBox()
    expect(previewBounds.height).toBeGreaterThanOrEqual(180)
    expect(dotBounds.y).toBeGreaterThan(previewBounds.y + previewBounds.height / 2)
    expect(dotBounds.y + dotBounds.height).toBeLessThan(previewBounds.y + previewBounds.height)
    await expect(previous).toHaveCount(0)
    await expect(next).toHaveCount(0)
    await strip.evaluate(el => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }))
    await expect(dots.last()).toHaveAttribute('aria-current', 'true')
    await dots.nth(1).click()
    await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true')
    await expect(strip.getByRole('button', { name: `View ${item} 2`, exact: true })).toBeInViewport()
  }

  await sidebar.screenshot({ path: info.outputPath('attachment-carousel-dots.png') })
  await sidebar.getByRole('button', { name: 'View certificate 2', exact: true }).click()
  const viewer = page.getByRole('dialog', { name: 'Certificates and licenses', exact: true })
  await expect(viewer.getByRole('button', { name: 'Next file', exact: true })).toBeVisible()
  await expect(viewer.getByRole('button', { name: 'View Certificates and licenses 2', exact: true }))
    .toHaveAttribute('aria-current', 'true')
})

test('profile delete list scrolls through many headshots', async ({ page }) => {
  const headshot = Array.from({ length: 16 }, (_, index) => `https://headshot-list.example.test/${index}.png`)
  const { calls } = await mockApi(page, { headshot })
  await page.route('https://headshot-list.example.test/**', route =>
    route.fulfill({ contentType: 'image/png', body: photo.buffer }))
  const sidebar = await openProfilePosts(page)
  const opener = sidebar.getByRole('button', { name: 'Delete headshots', exact: true })
  await opener.click()

  const dialog = page.getByRole('dialog', { name: 'Delete headshots', exact: true })
  const list = dialog.getByRole('list')
  await expect(list.getByRole('listitem')).toHaveCount(headshot.length)
  expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  const lastDelete = list.getByRole('button', { name: 'Delete headshot 16', exact: true })
  await lastDelete.click()
  const confirmation = page.getByRole('dialog', { name: 'Delete headshot 16', exact: true })
  await expect(confirmation.getByText('Remove headshot 16 from your profile?')).toBeVisible()
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog.getByRole('listitem')).toHaveCount(headshot.length)
  await expect(lastDelete).toBeFocused()
  await dialog.getByRole('button', { name: 'Close Delete headshots', exact: true }).click()
  await expect(opener).toBeFocused()
  expect(calls.filter(call => call.method === 'PUT' && call.path === 'user/profile')).toHaveLength(0)
})

test('profile carousel shows one dot for one item and cycles through five dots', async ({ page }, info) => {
  const files = (item, count) => Array.from({ length: count }, (_, index) => `https://carousel.example.test/${item}-${index + 1}.png`)
  await mockApi(page, { headshot: files('headshot', 7), certificates_or_licences: files('certificate', 1), resume: oldResume })
  await page.route('https://carousel.example.test/**', route =>
    route.fulfill({ contentType: 'image/png', body: photo.buffer }))
  const sidebar = await openProfilePosts(page)
  await sidebar.screenshot({ path: info.outputPath('profile-carousel-dot-limit.png') })

  const dots = sidebar.getByRole('group', { name: 'Headshots pages', exact: true }).getByRole('button')
  await expect(dots).toHaveCount(5)
  const singleDot = sidebar.getByRole('group', { name: 'Certificates and licenses pages', exact: true }).getByRole('button')
  await expect(singleDot).toHaveCount(1)
  await expect(singleDot).toHaveAttribute('aria-current', 'true')
  await expect(sidebar.getByRole('button', { name: 'Next certificate', exact: true })).toHaveCount(0)

  const strip = sidebar.getByRole('group', { name: 'Headshots', exact: true })
  await dots.nth(4).click()
  await expect(dots.nth(4)).toHaveAttribute('aria-current', 'true')
  await strip.evaluate(el => el.scrollTo({
    left: el.children[5].offsetLeft - el.firstElementChild.offsetLeft, behavior: 'instant',
  }))
  await expect(dots.first()).toHaveAccessibleName('Show headshot 6')
  await expect(dots.first()).toHaveAttribute('aria-current', 'true')
  await dots.nth(1).click()
  await expect(dots.nth(1)).toHaveAccessibleName('Show headshot 7')
  await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true')
  await dots.nth(4).click()
  await expect(dots.nth(4)).toHaveAccessibleName('Show headshot 5')
  await expect(dots.nth(4)).toHaveAttribute('aria-current', 'true')
})
