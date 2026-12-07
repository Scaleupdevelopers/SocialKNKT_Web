import { expect, it, vi } from 'vitest'
import { deleteRequest, getRequestAllowFailure, postRequest } from './helper'

function respond(status, body) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    }),
  )
}

it.each([400, 401, 403, 429, 500])(
  'rejects HTTP %s even when business failure is allowed',
  async (status) => {
    respond(status, { status: false, message: 'Request rejected', data: [] })
    await expect(getRequestAllowFailure('sso', {})).rejects.toThrow()
  },
)

it('permits a successful HTTP response for incomplete social signup', async () => {
  const body = { status: false, data: { id: 'partial-user', isEmailVerified: false } }
  respond(200, body)
  await expect(getRequestAllowFailure('sso', {})).resolves.toEqual(body)
})

it('preserves normal login success and business-error rejection', async () => {
  const body = { status: true, data: { id: 'user', token: 'synthetic-token' } }
  respond(200, body)
  await expect(
    postRequest('login', { email: 'member@example.com', password: 'synthetic' }),
  ).resolves.toEqual(body)
  respond(200, { status: false, message: 'Invalid email or password' })
  await expect(postRequest('login', {})).rejects.toThrow('Invalid email or password')
})

it('preserves a structured code when an HTTP 200 response rejects a comment deletion', async () => {
  respond(200, { status: false, code: 'COMMENT_NOT_FOUND', message: 'Comment not found' })
  await expect(deleteRequest('user/post/comment')).rejects.toMatchObject({
    code: 'COMMENT_NOT_FOUND', message: 'Comment not found',
  })
})

it('clears the matching session on unauthorized responses', async () => {
  localStorage.setItem('socialknkt_auth', JSON.stringify({ token: 'synthetic-token' }))
  respond(401, { status: false })
  await expect(getRequestAllowFailure('sso', {})).rejects.toThrow()
  expect(localStorage.getItem('socialknkt_auth')).toBeNull()
})

it('rejects HTTP failure even when the response body claims success', async () => {
  respond(500, { status: true })
  await expect(getRequestAllowFailure('sso', {})).rejects.toThrow(
    'Unable to complete this request. Please try again.',
  )
})

it('does not clear a newer session when an old request returns unauthorized', async () => {
  localStorage.setItem('socialknkt_auth', JSON.stringify({ token: 'old-token' }))
  let finish
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    ),
  )
  const pending = getRequestAllowFailure('sso', {})
  localStorage.setItem('socialknkt_auth', JSON.stringify({ token: 'new-token' }))
  finish({ ok: false, status: 401, json: async () => ({ status: false }) })
  await expect(pending).rejects.toThrow()
  expect(JSON.parse(localStorage.getItem('socialknkt_auth')).token).toBe('new-token')
})

it('aborts a stalled API request and allows a later retry', async () => {
  vi.useFakeTimers()
  try {
    vi.stubGlobal('fetch', vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    })))
    const result = expect(postRequest('user/profile', {})).rejects.toThrow('Unable to connect')
    await vi.advanceTimersByTimeAsync(30000)
    await result
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true)
    respond(200, { status: true })
    await expect(postRequest('user/profile', {})).resolves.toEqual({ status: true })
  } finally { vi.useRealTimers() }
})

it('rejects when the response body stalls after headers arrive', async () => {
  vi.useFakeTimers()
  try {
    vi.stubGlobal('fetch', vi.fn(async (_url, { signal }) => ({
      ok: true, status: 200,
      json: () => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      }),
    })))
    const result = expect(postRequest('user/profile', {})).rejects.toThrow('Request timed out')
    await vi.advanceTimersByTimeAsync(30000)
    await result
  } finally { vi.useRealTimers() }
})

it('rejects a proxy HTML response even when HTTP status is 200', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html></html>', { status: 200 })))
  await expect(postRequest('user/post', { description: 'Test' })).rejects.toThrow('Unexpected server response')
})
