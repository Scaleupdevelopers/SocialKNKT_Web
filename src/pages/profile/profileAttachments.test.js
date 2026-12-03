import { expect, test, vi } from 'vitest'
import { getUserProfile, updateProfile } from '../../action/action'
import { removeAttachmentUrl, writeAttachmentField } from './profileAttachments'

vi.mock('../../action/action', () => ({
  getUserProfile: vi.fn(),
  updateProfile: vi.fn(),
}))

test('removal applies to the latest list and preserves another newly added attachment', async () => {
  getUserProfile.mockResolvedValueOnce({ data: { headshot: ['selected', 'existing', 'new'] } })
  const updated = { headshot: ['existing', 'new'] }
  updateProfile.mockResolvedValueOnce({ status: true, data: updated })

  await expect(writeAttachmentField('headshot', () => true, latest => removeAttachmentUrl(latest, { url: 'selected' }, false)))
    .resolves.toBe(updated)
  expect(updateProfile).toHaveBeenLastCalledWith(updated)
})

test('removal leaves a newer resume untouched and skips writes after a session change', async () => {
  updateProfile.mockClear()
  const profile = { resume: 'new' }
  getUserProfile.mockResolvedValueOnce({ data: profile })
  await expect(writeAttachmentField('resume', () => true, latest => removeAttachmentUrl(latest, { url: 'old' }, true)))
    .resolves.toBe(profile)

  getUserProfile.mockResolvedValueOnce({ data: { resume: 'old' } })
  const session = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false)
  await expect(writeAttachmentField('resume', session, latest => removeAttachmentUrl(latest, { url: 'old' }, true)))
    .resolves.toBeNull()
  expect(updateProfile).not.toHaveBeenCalled()
})

test('clearing a resume sends an empty string and clearing a list sends an empty array', () => {
  expect(removeAttachmentUrl(['selected'], { url: 'selected' }, true)).toBe('')
  expect(removeAttachmentUrl(['selected'], { url: 'selected' }, false)).toEqual([])
  expect(removeAttachmentUrl(['selected', 'existing'], { url: 'selected' }, true)).toBe('existing')
  expect(() => removeAttachmentUrl(['selected', 'existing', 'other'], { url: 'selected' }, true)).toThrow('legacy-resume-list')
})

test('removing a duplicate URL deletes only the selected occurrence and a retry preserves the other', () => {
  const selected = { url: 'duplicate', occurrence: 2, count: 2 }
  const remaining = removeAttachmentUrl(['duplicate', 'existing', 'duplicate'], selected, false)
  expect(remaining).toEqual(['duplicate', 'existing'])
  expect(removeAttachmentUrl(remaining, selected, false)).toBeNull()
  const resume = { url: 'duplicate', count: 2 }
  expect(removeAttachmentUrl(['duplicate', 'duplicate'], resume, true)).toBe('duplicate')
  expect(removeAttachmentUrl(['duplicate'], resume, true)).toBeNull()
})
