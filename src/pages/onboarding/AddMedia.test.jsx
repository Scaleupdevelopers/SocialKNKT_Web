import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { AddMedia } from './AddMedia'
import { createPost, getAllMyFeed, updateBannerImage, updateProfile, uploadFile } from '../../action/action'
import { useProfile } from '../../context/ProfileContext'

vi.mock('../../action/action', () => ({
  createPost: vi.fn(),
  getAllMyFeed: vi.fn(),
  updateBannerImage: vi.fn(),
  updateProfile: vi.fn(),
  uploadFile: vi.fn(),
}))
vi.mock('../../context/ProfileContext', () => ({ useProfile: vi.fn() }))
const profile = { id: 'me', bio: 'Keep bio', website: 'https://example.com' }
const setProfile = vi.fn()
const refreshProfile = vi.fn()
const photo = new File(['photo'], 'photo.png', { type: 'image/png' })
const banner = new File(['banner'], 'banner.jpg', { type: 'image/jpeg' })
function setup() {
  return render(
    <MemoryRouter initialEntries={['/add-media']}>
      <Routes>
        <Route path="/add-media" element={<AddMedia />} />
        <Route path="/home" element={<h1>Home destination</h1>} />
      </Routes>
    </MemoryRouter>,
  )
}
function choose(label, file) {
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } })
}
beforeEach(() => {
  vi.resetAllMocks()
  useProfile.mockReturnValue({ profile, setProfile, refreshProfile })
  refreshProfile.mockResolvedValue(profile)
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: vi.fn((file) => 'blob:' + file.name),
      revokeObjectURL: vi.fn(),
    }),
  )
  uploadFile.mockImplementation(async (file) => 'https://example.com/' + file.name)
  updateProfile.mockResolvedValue({
    status: true,
    data: { ...profile, image: 'https://example.com/photo.png' },
  })
  createPost.mockResolvedValue({ status: true })
  getAllMyFeed.mockResolvedValue({ data: [] })
  updateBannerImage.mockResolvedValue({ status: true })
})
it('saves profile and banner through existing actions preserving unrelated fields', async () => {
  setup()
  choose('Profile Picture', photo)
  choose('Banner', banner)
  fireEvent.click(screen.getByText('Continue'))
  await screen.findByText('Home destination')
  expect(updateProfile).toHaveBeenCalledWith({
    bio: profile.bio,
    website: profile.website,
    image: 'https://example.com/photo.png',
  })
  expect(updateBannerImage).toHaveBeenCalledWith('https://example.com/banner.jpg')
  expect(refreshProfile).not.toHaveBeenCalled()
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2))
})
it('retries partial failure without reuploading or resaving the completed photo', async () => {
  updateBannerImage
    .mockRejectedValueOnce(new Error('Private diagnostics'))
    .mockResolvedValueOnce({ status: true })
  setup()
  choose('Profile Picture', photo)
  choose('Banner', banner)
  fireEvent.click(screen.getByText('Continue'))
  await screen.findByRole('alert')
  expect(screen.getByRole('alert').textContent).not.toContain('Private diagnostics')
  fireEvent.click(screen.getByText('Continue'))
  await screen.findByText('Home destination')
  expect(uploadFile).toHaveBeenCalledTimes(2)
  expect(updateProfile).toHaveBeenCalledTimes(1)
  expect(updateBannerImage).toHaveBeenCalledTimes(2)
})
it('locks repeated submissions and skips safely without writes', async () => {
  let done
  uploadFile.mockReturnValueOnce(
    new Promise((resolve) => {
      done = resolve
    }),
  )
  const view = setup()
  choose('Profile Picture', photo)
  fireEvent.click(screen.getByText('Continue'))
  fireEvent.submit(screen.getByText('Saving…').closest('form'))
  expect(uploadFile).toHaveBeenCalledTimes(1)
  expect(screen.getByText('Skip for now').disabled).toBe(true)
  view.unmount()
  await act(async () => done('https://example.com/photo.png'))
  expect(updateProfile).not.toHaveBeenCalled()
  setup()
  fireEvent.click(screen.getByText('Skip for now'))
  await screen.findByText('Home destination')
  expect(updateProfile).not.toHaveBeenCalled()
})
it('rejects unsupported files without uploading', () => {
  setup()
  choose('Profile Picture', new File(['x'], 'script.svg', { type: 'image/svg+xml' }))
  expect(screen.getByRole('alert').textContent).toContain('PNG or JPG')
  expect(uploadFile).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Select Photo').disabled).toBe(false)
})

it('keeps the form without shimmer on initial load and preserves selected photos during refresh', () => {
  const context = { profile: null, authToken: 'same-account', setProfile, isLoading: true }
  useProfile.mockReturnValue(context)
  const view = render(
    <MemoryRouter>
      <AddMedia />
    </MemoryRouter>,
  )
  expect(view.container.querySelector('.loading-skeleton')).toBeNull()
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  useProfile.mockReturnValue({ ...context, profile, isLoading: false })
  view.rerender(
    <MemoryRouter>
      <AddMedia />
    </MemoryRouter>,
  )
  choose('Profile Picture', photo)
  const input = screen.getByLabelText('Profile Picture')
  const preview = screen.getByAltText('photo.png')
  useProfile.mockReturnValue({ ...context, profile, isLoading: true })
  view.rerender(
    <MemoryRouter>
      <AddMedia />
    </MemoryRouter>,
  )
  expect(screen.getByLabelText('Profile Picture')).toBe(input)
  expect(screen.getByAltText('photo.png')).toBe(preview)
  expect(view.container.querySelector('.loading-skeleton')).toBeNull()
})

function selectContentPhoto(file) {
  fireEvent.change(screen.getByLabelText('Select Photo'), { target: { files: [file] } })
}
function savePreview() {
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
}
it('previews separate captions and audiences; Cancel discards edits and remove excludes a post', async () => {
  setup()
  selectContentPhoto(photo)
  fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'First caption' } })
  fireEvent.click(screen.getByRole('button', { name: /^Audience:/ }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Professional', exact: true }))
  savePreview()
  selectContentPhoto(banner)
  fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Second caption' } })
  savePreview()
  expect(createPost).not.toHaveBeenCalled()
  fireEvent.click(screen.getByLabelText('Preview photo 1'))
  expect(screen.getByLabelText('Caption')).toHaveValue('First caption')
  fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Discard' } })
  fireEvent.click(screen.getByText('Cancel'))
  fireEvent.click(screen.getByLabelText('Remove photo 2'))
  fireEvent.click(screen.getByText('Continue'))
  await screen.findByText('Home destination')
  expect(createPost).toHaveBeenCalledExactlyOnceWith({ media: 'https://example.com/photo.png', mediaType: 'image', description: 'First caption', postType: 1 })
})
it('retries a failed upload without republishing completed posts', async () => {
  uploadFile.mockResolvedValueOnce('https://example.com/photo.png').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('https://example.com/banner.jpg')
  setup()
  selectContentPhoto(photo)
  savePreview()
  selectContentPhoto(banner)
  savePreview()
  fireEvent.click(screen.getByText('Continue'))
  await screen.findByRole('alert')
  expect(createPost).toHaveBeenCalledTimes(1)
  expect(refreshProfile).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Continue'))
  await screen.findByText('Home destination')
  expect(createPost).toHaveBeenCalledTimes(2)
  expect(uploadFile).toHaveBeenCalledTimes(3)
  expect(refreshProfile).toHaveBeenCalledExactlyOnceWith()
  expect(refreshProfile).toHaveBeenCalledAfter(createPost)
})
it('reconciles a lost post response without ever repeating the create request', async () => {
  createPost.mockRejectedValueOnce(new Error('timeout'))
  setup()
  selectContentPhoto(photo)
  savePreview()
  fireEvent.click(screen.getByText('Continue'))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByText('Continue'))
  await waitFor(() => expect(getAllMyFeed).toHaveBeenCalledTimes(1))
  await screen.findByRole('alert')
  expect(createPost).toHaveBeenCalledTimes(1)
  getAllMyFeed.mockResolvedValue({ data: [{ media: 'https://example.com/photo.png' }] })
  fireEvent.click(screen.getByText('Continue'))
  await screen.findByText('Home destination')
  expect(createPost).toHaveBeenCalledTimes(1)
  expect(uploadFile).toHaveBeenCalledTimes(1)
})
it('cancels a new selection and rejects invalid photos without writes', () => {
  setup()
  selectContentPhoto(photo)
  fireEvent.click(screen.getByText('Cancel'))
  expect(screen.queryByLabelText('Preview photo 1')).not.toBeInTheDocument()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo.png')
  selectContentPhoto(new File(['x'], 'bad.svg', { type: 'image/svg+xml' }))
  expect(screen.getByRole('alert')).toHaveTextContent('PNG or JPG')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(uploadFile).not.toHaveBeenCalled()
})

it('locks double Continue while publishing and stops subsequent posts after unmount', async () => {
  let finish
  createPost.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const view = setup()
  selectContentPhoto(photo)
  savePreview()
  selectContentPhoto(banner)
  savePreview()
  fireEvent.click(screen.getByText('Continue'))
  await waitFor(() => expect(createPost).toHaveBeenCalledTimes(1))
  fireEvent.submit(screen.getByText('Saving…').closest('form'))
  expect(createPost).toHaveBeenCalledTimes(1)
  expect(screen.getByLabelText('Select Photo')).toBeDisabled()
  view.unmount()
  await act(async () => finish({ status: true }))
  expect(createPost).toHaveBeenCalledTimes(1)
  expect(uploadFile).toHaveBeenCalledTimes(1)
})
it('Escape closes Audience first and preserves the draft until the editor itself is cancelled', () => {
  setup()
  selectContentPhoto(photo)
  fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Keep draft' } })
  const audience = screen.getByRole('button', { name: /^Audience:/ })
  fireEvent.click(audience)
  fireEvent.keyDown(audience, { key: 'Escape' })
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(screen.getByLabelText('Caption')).toHaveValue('Keep draft')
  expect(audience).toHaveAttribute('aria-expanded', 'false')
  fireEvent.keyDown(audience, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('falls back to the neutral avatar when the supplied profile photo is broken', () => {
  useProfile.mockReturnValue({ profile: { ...profile, image: '/broken.png' }, setProfile })
  setup()
  selectContentPhoto(photo)
  const avatar = document.querySelector('.post-modal-user > img')
  fireEvent.error(avatar)
  expect(avatar).toHaveAttribute('src', '/assets/logo_icons/profile_alt.avif')
  expect(screen.queryByLabelText('Next photo')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Previous photo')).not.toBeInTheDocument()
})

it('closes the audience menu on focus leaving so Escape still closes the preview', () => {
  setup()
  selectContentPhoto(photo)
  const audience = screen.getByRole('button', { name: 'Audience: Both' })
  fireEvent.click(audience)
  const caption = screen.getByLabelText('Caption')
  fireEvent.blur(audience, { relatedTarget: caption })
  expect(audience).toHaveAttribute('aria-expanded', 'false')
  fireEvent.keyDown(caption, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('accepts images above 10 MB for profile, banner and content', async () => {
  const large = new File(['image'], 'large.jpg', { type: 'image/jpeg' })
  Object.defineProperty(large, 'size', { value: 25 * 1024 * 1024 })
  setup()
  choose('Profile Picture', large)
  choose('Banner', large)
  selectContentPhoto(large)
  savePreview()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  fireEvent.click(screen.getByText('Continue'))
  await screen.findByText('Home destination')
  expect(updateProfile).toHaveBeenCalled()
  expect(updateBannerImage).toHaveBeenCalled()
  expect(createPost).toHaveBeenCalled()
})
