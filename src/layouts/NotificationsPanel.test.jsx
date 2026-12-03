import { act, fireEvent, render as renderTest, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { NotificationsPanel } from './NotificationsPanel'
import { answerHeaderConnection } from './answerHeaderConnection'
import { answerConnection, getNotifications, getPostComment } from '../action/action'
import { SessionQueryProvider } from '../context/SessionQueryProvider'

function render(children) {
  const wrap = element => <SessionQueryProvider>{element}</SessionQueryProvider>
  const result = renderTest(wrap(children))
  return { ...result, rerender: element => result.rerender(wrap(element)) }
}


vi.mock('../context/ProfileContext', () => ({ useProfile: () => ({}) }))

vi.mock('../action/action', () => ({ getNotifications: vi.fn(), getPostComment: vi.fn(), answerConnection: vi.fn() }))

const postId = '1234567890abcdef12345678'
const commentId = 'abcdef1234567890abcdef12'
const notification = {
  id: 'notice',
  type: 'comment-like',
  entityId: commentId,
  user1: { fname: 'Test' },
}
function Location() {
  const location = useLocation()
  return <output aria-label="Current location">{location.pathname + location.search}</output>
}
function mount(item = notification) {
  getNotifications.mockResolvedValue({ data: [item] })
  const close = vi.fn()
  return {
    close,
    ...render(
      <MemoryRouter initialEntries={['/home']}>
        <NotificationsPanel onClose={close} />
        <Location />
      </MemoryRouter>,
    ),
  }
}
let intersect
beforeEach(() => {
  vi.resetAllMocks()
  intersect = undefined
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback) {
        intersect = callback
      }
      observe() {}
      disconnect() {}
    },
  )
})

it('groups calendar dates and merges notifications from the same date across pages', async () => {
  const today = new Date()
  const day = (offset) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, 12)
  const label = date => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(date)
  const row = (name, timestamp) => ({ ...notification, id: name, user1: { fname: name }, ...timestamp })
  getNotifications
    .mockResolvedValueOnce({ data: [
      row('Unknown', { createdAt: 'invalid' }),
      row('Older', { createdAt: day(-2).toISOString() }),
      row('Yesterday', { updatedAt: String(day(-1).getTime()) }),
      ...Array.from({ length: 7 }, (_, i) => row(`Today ${i}`, { createdAt: day(0).getTime() })),
    ] })
    .mockResolvedValueOnce({ data: [
      row('Same date', { createdAt: day(-2).getTime() }),
      row('Oldest', { createdAt: day(-3).getTime() }),
    ] })
  render(<MemoryRouter><NotificationsPanel onClose={vi.fn()} /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Today', exact: true })
  await waitFor(() => expect(intersect).toBeTypeOf('function'))
  act(() => intersect([{ isIntersecting: true }]))
  await screen.findByText('Oldest liked your comment.')
  expect(screen.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent))
    .toEqual(['Today', 'Yesterday', label(day(-2)), label(day(-3)), 'Date unavailable'])
  const sameDay = within(screen.getByRole('region', { name: label(day(-2)) }))
  expect(sameDay.getAllByRole('button')).toHaveLength(2)
  expect(sameDay.getByText('Same date liked your comment.')).toBeVisible()
  expect(screen.getAllByRole('heading', { name: label(day(-2)) })).toHaveLength(1)
})

it('reads only page zero when reopening a previously paginated notifications panel', async () => {
  const rows = Array.from({ length: 10 }, (_, index) => ({ ...notification, id: String(index) }))
  getNotifications
    .mockResolvedValueOnce({ data: rows })
    .mockResolvedValueOnce({ data: [{ ...notification, id: 'last', user1: { fname: 'Older' } }] })
    .mockResolvedValueOnce({ data: [{ ...notification, id: 'new', user1: { fname: 'Newer' } }] })
  const panel = open => <MemoryRouter>{open && <NotificationsPanel onClose={() => {}} />}</MemoryRouter>
  const { rerender } = render(panel(true))
  await screen.findAllByText('Test liked your comment.')
  await waitFor(() => expect(intersect).toBeTypeOf('function'))
  act(() => intersect([{ isIntersecting: true }]))
  await screen.findByText('Older liked your comment.')
  rerender(panel(false))
  rerender(panel(true))
  expect(screen.getAllByText('Test liked your comment.')).toHaveLength(10)
  await screen.findByText('Newer liked your comment.')
  expect(getNotifications.mock.calls.map(([page]) => page)).toEqual([0, 1, 0])
})

it('supersedes a pending older page with the explicit read on reopen', async () => {
  const rows = Array.from({ length: 10 }, (_, index) => ({ ...notification, id: String(index) }))
  let release
  getNotifications
    .mockResolvedValueOnce({ data: rows })
    .mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    .mockResolvedValueOnce({ data: [{ ...notification, id: 'new', user1: { fname: 'Newer' } }] })
  const panel = open => <MemoryRouter>{open && <NotificationsPanel onClose={() => {}} />}</MemoryRouter>
  const { rerender } = render(panel(true))
  await screen.findAllByText('Test liked your comment.')
  await waitFor(() => expect(intersect).toBeTypeOf('function'))
  act(() => intersect([{ isIntersecting: true }]))
  await waitFor(() => expect(release).toBeTypeOf('function'))
  rerender(panel(false))
  rerender(panel(true))
  await screen.findByText('Newer liked your comment.')
  await act(async () => release({ data: [{ ...notification, id: 'old', user1: { fname: 'Old page' } }] }))
  expect(screen.queryByText('Old page liked your comment.')).not.toBeInTheDocument()
  expect(getNotifications.mock.calls.map(([page]) => page)).toEqual([0, 1, 0])
})

it('automatically pages notifications and stops observing after failure until retry', async () => {
  getNotifications
    .mockResolvedValueOnce({
      data: Array.from({ length: 10 }, (_, index) => ({ ...notification, id: String(index) })),
    })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      data: [{ ...notification, id: 'last', user1: { fname: 'Final' } }],
    })
  mount()
  await screen.findAllByText('Test liked your comment.')
  await waitFor(() => expect(intersect).toBeTypeOf('function'))
  expect(screen.queryByRole('button', { name: /Load more/i })).toBeNull()
  act(() => {
    intersect([{ isIntersecting: true }])
    intersect([{ isIntersecting: true }])
  })
  await screen.findByRole('alert')
  act(() => intersect([{ isIntersecting: true }]))
  expect(getNotifications).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByText('Try again'))
  await screen.findByText('Final liked your comment.')
  expect(getNotifications.mock.calls.map((call) => call[0])).toEqual([0, 1, 1])
})

it('resolves a comment-like entity to its parent post and locks repeat clicks', async () => {
  let resolve
  getPostComment.mockReturnValue(
    new Promise((done) => {
      resolve = done
    }),
  )
  const { close } = mount()
  const row = await screen.findByRole('button', { name: 'Test liked your comment.' })
  act(() => {
    row.click()
    row.click()
  })
  expect(getPostComment).toHaveBeenCalledExactlyOnceWith(commentId)
  expect(row).toBeDisabled()
  expect(screen.getByRole('status', { name: 'Opening notification…' })).toHaveClass(
    'loading-skeleton',
  )
  await act(async () =>
    resolve({ status: true, data: { id: commentId, postId, isBlocked: false } }),
  )
  expect(screen.getByLabelText('Current location')).toHaveTextContent('/home?postId=' + postId)
  expect(close).toHaveBeenCalledOnce()
})

it.each([undefined, null, {}, [], { postId, deletedAt: 1 }, { postId, isBlocked: true }])(
  'marks missing, deleted or blocked comment unavailable: %j',
  async (data) => {
    getPostComment.mockResolvedValue({ status: true, data })
    const { close } = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Test liked your comment.' }))
    expect(await screen.findByText('Content is no longer available.')).toBeVisible()
    expect(screen.getByRole('button', { name: /Test liked/ })).toBeDisabled()
    expect(screen.getByLabelText('Current location')).toHaveTextContent('/home')
    expect(close).not.toHaveBeenCalled()
  },
)

it('keeps HTTP lookup failures retryable without exposing raw server errors', async () => {
  getPostComment
    .mockRejectedValueOnce(Object.assign(new Error('internal details'), { status: 503 }))
    .mockResolvedValueOnce({ data: { postId } })
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Test liked your comment.' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Select it to retry.')
  expect(screen.queryByText('internal details')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Test liked/ }))
  await waitFor(() =>
    expect(screen.getByLabelText('Current location')).toHaveTextContent(
      '/home?postId=' + postId,
    ),
  )
})

it('ignores a lookup completed after the panel closes', async () => {
  let resolve
  getPostComment.mockReturnValue(
    new Promise((done) => {
      resolve = done
    }),
  )
  const view = mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Test liked your comment.' }))
  view.unmount()
  await act(async () => resolve({ data: { postId } }))
  expect(view.close).not.toHaveBeenCalled()
})

it.each(['thread-like', 'thread-comment'])(
  'labels %s as a thread without requiring parentThreadId',
  async (type) => {
    const { close } = mount({ ...notification, type, entityId: postId })
    const row = await screen.findByRole('button', { name: /Test .* your thread\./ })
    fireEvent.click(row)
    expect(screen.getByLabelText('Current location')).toHaveTextContent(
      '/knkt?threadId=' + postId,
    )
    expect(getPostComment).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledOnce()
  },
)

it('preserves explicit parent routing and inaccessible notification gating', async () => {
  const view = mount({ ...notification, connectionExists: false })
  expect(
    await screen.findByRole('button', { name: /Content is no longer available/ }),
  ).toBeDisabled()
  expect(getPostComment).not.toHaveBeenCalled()
  view.unmount()
  mount({ ...notification, parentPostId: postId })
  fireEvent.click(await screen.findByRole('button', { name: 'Test liked your comment.' }))
  expect(screen.getByLabelText('Current location')).toHaveTextContent('/home?postId=' + postId)
  expect(getPostComment).not.toHaveBeenCalled()
})


it('shows mobile-style request actions and saves the chosen type', async () => {
  answerConnection.mockResolvedValue({ status: true, data: { status: 1 } })
  const peer = { id: 'peer', fname: 'Test' }
  mount({ id: 'request', entityId: 'relationship', type: 'connection', connectionUser: peer,
    connectionStatus: 0, connectionType: 'initial' })
  fireEvent.click(await screen.findByRole('button', { name: 'Accept', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Professional', exact: true }))
  expect(await screen.findByText('Accepted')).toBeVisible()
  expect(answerConnection).toHaveBeenCalledExactlyOnceWith('relationship', 1)
  expect(screen.getByLabelText('Current location')).toHaveTextContent('/home')
})

it('accepts a typed request through its dropdown and keeps failed declines retryable', async () => {
  answerConnection.mockRejectedValueOnce(new Error('Failed')).mockResolvedValueOnce({ status: true, data: { status: 2 } })
  mount({ id: 'request', entityId: 'relationship', type: 'connection',
    connectionUser: { id: 'peer', fname: 'Test' }, connectionStatus: 0, connectionType: 'personal' })
  fireEvent.click(await screen.findByRole('button', { name: 'Decline connection request' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to update request')
  fireEvent.click(screen.getByRole('button', { name: 'Accept', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Personal', exact: true }))
  expect(await screen.findByText('Accepted')).toBeVisible()
  expect(answerConnection.mock.calls).toEqual([['relationship', 4], ['relationship', 2]])
})


it('does not route reply IDs as post or thread IDs without a parent', async () => {
  mount({ ...notification, type: 'thread-comment-reply' })
  expect(await screen.findByRole('button', { name: /Content is no longer available/ })).toBeDisabled()
  expect(screen.getByLabelText('Current location')).toHaveTextContent('/home')
})

it('refreshes an empty acceptance response before showing the request status', async () => {
  const request = { id: 'request', entityId: 'relationship', type: 'connection',
    connectionUser: { id: 'peer', fname: 'Test' }, connectionStatus: 0, connectionType: 'personal' }
  answerConnection.mockResolvedValue({ status: true, data: [] })
  mount(request)
  const accept = await screen.findByRole('button', { name: 'Accept', exact: true })
  getNotifications.mockResolvedValue({ data: [{ ...request, connectionStatus: 4 }] })
  fireEvent.click(accept)
  fireEvent.click(screen.getByRole('button', { name: 'Personal', exact: true }))
  expect(await screen.findByText('Declined')).toBeVisible()
  expect(screen.queryByText('Accepted')).not.toBeInTheDocument()
})


it('locks conflicting answers even when the notification panel closes', async () => {
  let finish
  answerConnection.mockReturnValue(new Promise(resolve => { finish = resolve }))
  const view = mount({ id: 'request', entityId: 'relationship', type: 'connection',
    connectionUser: { id: 'peer', fname: 'Test' }, connectionStatus: 0, connectionType: 'personal' })
  fireEvent.click(await screen.findByRole('button', { name: 'Accept', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Personal', exact: true }))
  expect(screen.getByRole('button', { name: 'Accepting…', exact: true })).toBeDisabled()
  view.unmount()
  await expect(answerHeaderConnection('relationship', 4)).rejects.toThrow('already being updated')
  await act(async () => finish({ status: true, data: { status: 2 } }))
  expect(answerConnection).toHaveBeenCalledExactlyOnceWith('relationship', 2)
})
