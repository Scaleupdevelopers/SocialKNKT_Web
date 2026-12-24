import { expect, test } from '@playwright/test'
import { mockApi, other } from './fixtures'

test('Messages restores each draft after leaving its conversation', async ({ page, isMobile }, info) => {
  await mockApi(page)
  await page.route('**/api/v1/user/chat/room', route => route.fulfill({
    json: { status: true, data: [
      { id: 'draft-room-a', user: { id: other, fname: 'Alice', username: 'alice' } },
      { id: 'draft-room-b', user: { id: 'draft-recipient-b', fname: 'Bob', username: 'bob' } },
    ] },
  }))
  await page.goto('/chat')
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  async function openRoom(name) {
    if (isMobile && await message.isVisible()) {
      await page.getByRole('button', { name: 'Back to conversations' }).click()
    }
    await page.getByRole('button', { name }).click()
  }

  await openRoom(/Alice/)
  await message.fill('Draft for Alice')
  await openRoom(/Bob/)
  await expect(message).toHaveValue('')
  await message.fill('Draft for Bob')
  await openRoom(/Alice/)
  await page.screenshot({ path: info.outputPath('1437-draft-on-reopen.png') })
  await expect(message).toHaveValue('Draft for Alice')
  await openRoom(/Bob/)
  await expect(message).toHaveValue('Draft for Bob')
})
