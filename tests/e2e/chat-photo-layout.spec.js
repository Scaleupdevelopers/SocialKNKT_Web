import { expect, test } from '@playwright/test'
import { me, mockApi, other } from './fixtures'

test('portrait and landscape chat photos fit their bubbles on both sides', async ({ page }, info) => {
  await mockApi(page)
  const origin = 'https://socialknkt-dev-buck.s3-accelerate.amazonaws.com'
  const photos = [
    { width: 390, height: 844, sender: other },
    { width: 1200, height: 800, sender: me },
    { width: 390, height: 844, sender: me },
  ]
  const messages = []
  for (const [index, { width, height, sender }] of photos.entries()) {
    const url = origin + '/' + String(index).padStart(32, '0') + '.png'
    await page.route(url, route => route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="teal"/></svg>`,
    }))
    messages.push({ id: String(index), roomId: 'room', userId: sender, message: url, createdAt: 1700000000000 + index })
  }
  await page.route('**/user/chat/messages?**', route => route.fulfill({ json: { status: true, data: messages } }))
  await page.goto('/chat')
  await page.getByRole('button', { name: /Sample Member/ }).click()
  const images = page.getByRole('img', { name: 'Shared photo', exact: true })
  await expect(images).toHaveCount(photos.length)
  await images.evaluateAll(elements => Promise.all(elements.map(image => image.decode())))
  await page.locator('.chat-conversation').screenshot({ path: info.outputPath('photo-layout.png') })
  for (const image of await images.all()) {
    const layout = await image.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      const bubble = element.closest('article').getBoundingClientRect()
      return {
        width: bounds.width, height: bounds.height, bubbleWidth: bubble.width,
        proportionalWidth: bounds.height * element.naturalWidth / element.naturalHeight,
      }
    })
    expect(Math.abs(layout.width - layout.proportionalWidth)).toBeLessThan(1)
    expect(Math.abs(layout.width - layout.bubbleWidth)).toBeLessThan(1)
    expect(Math.max(layout.width, layout.height)).toBeCloseTo(240, 0)
  }
})
