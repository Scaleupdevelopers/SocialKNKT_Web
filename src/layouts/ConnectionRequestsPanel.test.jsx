import { act, render as renderTest, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { ConnectionRequestsPanel } from './ConnectionRequestsPanel'
import { getConnectionRequests, answerConnection } from '../action/action'
vi.mock('../action/action', () => ({
  getConnectionRequests: vi.fn(),
  answerConnection: vi.fn(),
  connectionsChanged: vi.fn(),
}))
vi.mock('../context/ProfileContext', () => ({
  useProfile: () => ({ refreshProfile: vi.fn() }),
}))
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
  getConnectionRequests.mockResolvedValue({
    data: [{ _id: 'rel', fname: 'Test', lname: 'Person' }],
  })
  answerConnection.mockResolvedValue({ status: true })
})
const mount = () =>
  render(
    <MemoryRouter>
      <ConnectionRequestsPanel />
    </MemoryRouter>,
  )
it('automatically pages requests without retrying failures in a loop', async () => {
  getConnectionRequests
    .mockResolvedValueOnce({
      data: Array.from({ length: 10 }, (_, index) => ({
        _id: String(index),
        fname: `Member ${index}`,
      })),
    })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ data: [{ _id: 'last', fname: 'Final' }] })
  mount()
  await screen.findByText('Member 0 sent a connection request')
  await waitFor(() => expect(intersect).toBeTypeOf('function'))
  expect(screen.queryByRole('button', { name: /Load more/i })).toBeNull()
  act(() => {
    intersect([{ isIntersecting: true }])
    intersect([{ isIntersecting: true }])
  })
  await screen.findByRole('alert')
  act(() => intersect([{ isIntersecting: true }]))
  expect(getConnectionRequests).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByText('Try again'))
  await screen.findByText('Final sent a connection request')
  expect(getConnectionRequests.mock.calls.map((call) => call[0])).toEqual([0, 1, 1])
})
it('persists chosen acceptance status before removing request', async () => {
  mount()
  fireEvent.click(await screen.findByText('Accept'))
  getConnectionRequests.mockResolvedValue({ data: [] })
  fireEvent.click(screen.getByText('Professional'))
  await waitFor(() => expect(answerConnection).toHaveBeenCalledWith('rel', 1))
  await screen.findByText('No pending requests.')
})
it('keeps declined request visible on failure and can retry', async () => {
  answerConnection.mockRejectedValueOnce(new Error('offline'))
  mount()
  fireEvent.click(await screen.findByText('Decline'))
  await screen.findByRole('alert')
  expect(screen.getByText('Test Person sent a connection request')).toBeVisible()
  getConnectionRequests.mockResolvedValue({ data: [] })
  fireEvent.click(screen.getByText('Decline'))
  await screen.findByText('No pending requests.')
  expect(answerConnection).toHaveBeenLastCalledWith('rel', 4)
})
import { SessionQueryProvider } from '../context/SessionQueryProvider'

function render(children) {
  const wrap = element => <SessionQueryProvider>{element}</SessionQueryProvider>
  const result = renderTest(wrap(children))
  return { ...result, rerender: element => result.rerender(wrap(element)) }
}



it('shows the timestamp and accepts a typed request through its dropdown', async () => {
  getConnectionRequests.mockResolvedValue({ data: [
    { _id: 'rel', fname: 'Test', lname: 'Person', connectionType: 'personal', createdAt: Date.now() },
  ] })
  mount()
  expect(await screen.findByText('Now')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Accept', exact: true }))
  expect(screen.queryByRole('button', { name: 'Both', exact: true })).toBeNull()
  expect(answerConnection).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Personal', exact: true }))
  await waitFor(() => expect(answerConnection).toHaveBeenCalledExactlyOnceWith('rel', 2))
})


it('shows acceptance progress on the button while the request is saving', async () => {
  let finish
  answerConnection.mockReturnValue(new Promise(resolve => { finish = resolve }))
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Accept', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Professional', exact: true }))
  expect(screen.getByRole('button', { name: 'Accepting…', exact: true })).toBeDisabled()
  expect(screen.queryByText('Updating…')).not.toBeInTheDocument()
  getConnectionRequests.mockResolvedValue({ data: [] })
  await act(async () => finish({ status: true }))
  expect(await screen.findByText('No pending requests.')).toBeVisible()
})
