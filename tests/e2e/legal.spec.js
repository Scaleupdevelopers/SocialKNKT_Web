import { test, expect } from '@playwright/test'

for (const [path, title, sections, end] of [
  ['terms', 'Terms & Conditions (Terms of Service) for SocialKNKT Mobile Application', 16, '16. Contact Us'],
  ['privacy', 'Privacy Policy for SocialKNKT Mobile Application', 10, '10. Contact Us'],
]) {
  test(`${path} is public, complete and responsive`, async ({ page }, info) => {
    await page.goto('/' + path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    await expect(page.locator('.legal-brand img')).toBeVisible()
    expect(await page.locator('.legal-brand img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true)
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(sections)
    await expect(page.getByText('Effective Date: Oct. 01 2026')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(path + '.png') })
    await page.getByRole('heading', { name: end, exact: true }).scrollIntoViewIfNeeded()
    await expect(page.getByText('Address: 2168 Darby St. Escondido, CA 92025')).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    const other = path === 'terms' ? 'Privacy Policy' : 'Terms of Service'
    await page.getByRole('link', { name: other, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(title)
  })
}
