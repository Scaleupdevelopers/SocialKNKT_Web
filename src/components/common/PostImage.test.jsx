import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PostImage } from './PostImage'
import { uploadPrivatePostImage } from '../../action/action'
import { AUTH_STORAGE_KEY } from '../../utils/helper'
import config from '../../utils/config'

const path = '/private-post-image/0123456789abcdef01234567/0123456789abcdef0123456789abcdef.png'

function setSession(token) {
  if (token) localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ token }))
  else localStorage.removeItem(AUTH_STORAGE_KEY)
  window.dispatchEvent(new Event('auth-change'))
}

describe('PostImage', () => {
  const fetchImage = vi.fn()
  const createObjectURL = vi.fn()
  const revokeObjectURL = vi.fn()

  beforeEach(() => {
    fetchImage.mockReset()
    createObjectURL.mockReset().mockReturnValue('blob:private-image')
    revokeObjectURL.mockReset()
    vi.stubGlobal('fetch', fetchImage)
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
  })

  afterEach(() => {
    localStorage.removeItem(AUTH_STORAGE_KEY)
    vi.unstubAllGlobals()
  })

  it('renders an authorized image without putting auth or storage URLs into the DOM, then revokes it on logout', async () => {
    setSession('test-authorized-session')
    fetchImage.mockResolvedValue(new Response('fixture', { headers: { 'Content-Type': 'image/png' } }))
    render(<PostImage src={path} alt="Restricted image" />)
    expect(await screen.findByRole('img', { name: 'Restricted image' })).toHaveAttribute('src', 'blob:private-image')
    expect(fetchImage).toHaveBeenCalledWith(config.API_URL + path, expect.objectContaining({
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: 'Bearer test-authorized-session' },
    }))
    act(() => setSession(null))
    expect(screen.queryByRole('img', { name: 'Restricted image' })).not.toBeInTheDocument()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:private-image')
    expect(fetchImage).toHaveBeenCalledOnce()
  })

  it('discards a previous account response when auth changes and handles an ineligible viewer without fallback', async () => {
    setSession('test-first-session')
    let lateResponse
    fetchImage.mockImplementationOnce(() => new Promise(resolve => { lateResponse = resolve }))
    fetchImage.mockResolvedValueOnce(new Response(null, { status: 404 }))
    render(<PostImage src={path} alt="Restricted image" />)
    await waitFor(() => expect(fetchImage).toHaveBeenCalledOnce())
    act(() => setSession('test-other-session'))
    expect(await screen.findByRole('status')).toHaveTextContent('Image unavailable.')
    await act(async () => lateResponse(new Response('fixture', { headers: { 'Content-Type': 'image/png' } })))
    expect(screen.queryByRole('img', { name: 'Restricted image' })).not.toBeInTheDocument()
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it('uploads using the signed private form and returns only the protected image reference', async () => {
    const url = 'https://private-storage.example.invalid'
    setSession('test-authorized-session')
    fetchImage.mockResolvedValueOnce(new Response(JSON.stringify({
      status: true,
      data: { url, fields: { key: 'private-key', 'Content-Type': 'image/png' }, media: path },
    })))
    fetchImage.mockResolvedValueOnce(new Response(null, { status: 204 }))
    const file = new File(['pixel'], 'fixture.png', { type: 'image/png' })
    await expect(uploadPrivatePostImage(file)).resolves.toBe(path)
    expect(fetchImage.mock.calls[0][0]).toBe(config.API_URL + '/private-post-image/upload')
    const [uploadUrl, options] = fetchImage.mock.calls[1]
    expect(uploadUrl).toBe(url)
    expect(options.method).toBe('POST')
    expect(options.body.get('key')).toBe('private-key')
    expect(options.body.get('file').name).toBe(file.name)
  })

  it('keeps legacy image rendering and requests no protected media while signed out', () => {
    setSession(null)
    render(<>
      <PostImage src={path} alt="Restricted image" />
      <PostImage src="/assets/logo_icons/post_card_img.svg" alt="Legacy image" />
    </>)
    expect(screen.getByRole('img', { name: 'Legacy image' })).toHaveAttribute('src', '/assets/logo_icons/post_card_img.svg')
    expect(screen.queryByRole('img', { name: 'Restricted image' })).not.toBeInTheDocument()
    expect(fetchImage).not.toHaveBeenCalled()
  })
})
