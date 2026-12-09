import { act, render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'react-toastify'
import { Connections } from './Connections'
import { getOtherUserProfile, removeConnection, getProfileConnections, sendConnection } from '../../action/action'
import { useProfile } from '../../context/ProfileContext'

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('../../layouts/Header', () => ({ Header: () => null }))
vi.mock('../../context/ProfileContext', () => ({
  useProfile: vi.fn(),
}))
vi.mock('../../action/action', async (original) => ({
  ...(await original()),
  getProfileConnections: vi.fn(),
  getOtherUserProfile: vi.fn(),
  sendConnection: vi.fn(),
  connectionsChanged: vi.fn(),
  answerConnection: vi.fn(),
  removeConnection: vi.fn(),
}))

const connection = {
  userId: 'other',
  connectionId: 'rel',
  fname: 'Sample',
  lname: 'Member',
  username: 'sample',
  personalConnection: true,
  professionalConnection: false,
}
const mount = (url = '/connections') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Connections />
    </MemoryRouter>,
  )
let intersect
beforeEach(() => {
  vi.clearAllMocks()
  getProfileConnections.mockReset()
  intersect = undefined
  useProfile.mockReturnValue({ profile: { id: 'me' }, authToken: 'session-a', refreshProfile: vi.fn() })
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
  getProfileConnections.mockResolvedValue({ data: [connection] })
  sendConnection.mockResolvedValue({ status: true })
})
describe('Connections integration', () => {
  it('automatically appends pages, pauses on errors and resets the filter to page zero', async () => {
    const firstPage = {
      data: Array.from({ length: 10 }, (_, index) => ({
        ...connection,
        userId: String(index),
        fname: `Member ${index}`,
      })),
    }
    getProfileConnections
      .mockResolvedValueOnce(firstPage)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce({ data: [{ ...connection, fname: 'Final' }] })
    mount()
    await screen.findByText('Member 0 Member')
    expect(screen.queryByRole('button', { name: /Load more/i })).toBeNull()
    await waitFor(() => expect(intersect).toBeTypeOf('function'))
    act(() => {
      intersect([{ isIntersecting: true }])
      intersect([{ isIntersecting: true }])
    })
    await screen.findByText('Unable to load connections.')
    const failedObserver = intersect
    act(() => failedObserver([{ isIntersecting: true }]))
    expect(getProfileConnections).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    fireEvent.focus(window)
    await waitFor(() => expect(intersect).not.toBe(failedObserver))
    act(() => intersect([{ isIntersecting: true }]))
    await screen.findByText('Final Member')
    expect(screen.getByText('Member 0 Member')).toBeVisible()
    expect(getProfileConnections.mock.calls.map((call) => call[0])).toEqual([0, 1, 0, 1])
    fireEvent.click(screen.getByLabelText('Filter connections'))
    fireEvent.click(screen.getByText('Personal'))
    await waitFor(() =>
      expect(getProfileConnections).toHaveBeenLastCalledWith(0, 2, '', 10, 'me'),
    )
  })
  it('uses professional=1 and personal=2 contract filters', async () => {
    mount()
    await screen.findByText('Sample Member')
    fireEvent.click(screen.getByLabelText('Filter connections'))
    fireEvent.click(screen.getByText('Professional'))
    await waitFor(() =>
      expect(getProfileConnections).toHaveBeenLastCalledWith(0, 1, '', 10, 'me'),
    )
    fireEvent.click(screen.getByLabelText('Filter connections'))
    fireEvent.click(screen.getByText('Personal'))
    await waitFor(() =>
      expect(getProfileConnections).toHaveBeenLastCalledWith(0, 2, '', 10, 'me'),
    )
  })
  it('persists request and prevents repeat submission while pending', async () => {
    let resolve
    sendConnection.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done
        }),
    )
    mount()
    const button = await screen.findByRole('button', { name: 'Add Professional' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(sendConnection).toHaveBeenCalledExactlyOnceWith('other', 'professional')
    resolve({ status: true })
    expect(await screen.findByRole('button', { name: 'Requested' })).toBeDisabled()
  })
  it.each(['Request already exists', 'Requests already exists', ''])('shows backend error toast and allows retry: %s', async (message) => {
    sendConnection.mockRejectedValueOnce(new Error(message))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Add Professional' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      message || 'Unable to send request. Please try again.',
    ))
    expect(document.querySelector('.connection-row [role="alert"]')).toBeNull()
    expect(screen.getByText('Sample Member')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Add Professional' }))
    await screen.findByRole('button', { name: 'Requested' })
  })
  it('does not expose relationship mutations on another user connection list', async () => {
    mount('/connections?userId=someone')
    await screen.findByText('Sample Member')
    expect(screen.queryByRole('button', { name: 'Add Professional' })).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText('Manage connection with Sample Member'),
    ).not.toBeInTheDocument()
  })
})

it('shows a request from the API on first load and restores Add after a decline', async () => {
  getProfileConnections.mockResolvedValueOnce({ data: [{ ...connection, isRequested: true }] })
  getProfileConnections.mockResolvedValue({ data: [{ ...connection, isRequested: false }] })
  mount()
  expect(await screen.findByRole('button', { name: 'Requested' })).toBeDisabled()
  getOtherUserProfile.mockResolvedValue({ data: { personalConnection: 'personal-id' } })
  fireEvent.click(screen.getByLabelText('Manage connection with Sample Member'))
  expect(await screen.findByRole('menuitem', { name: 'Add Professional' })).toBeDisabled()
  fireEvent.focus(window)
  expect(await screen.findByRole('button', { name: 'Add Professional' })).toBeEnabled()
  expect(screen.getByRole('menuitem', { name: 'Add Professional' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Requested' })).toBeNull()
})

it('lets the API clear a request sent in this session and permits a retry', async () => {
  const response = isRequested => ({ data: [{ ...connection, isRequested }] })
  getProfileConnections.mockResolvedValue(response(false))
  sendConnection.mockImplementation(async () => {
    getProfileConnections.mockResolvedValue(response(true))
    return { status: true }
  })
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Add Professional' }))
  expect(await screen.findByRole('button', { name: 'Requested' })).toBeDisabled()
  await waitFor(() => expect(getProfileConnections).toHaveBeenCalledTimes(2))
  getProfileConnections.mockResolvedValue(response(false))
  fireEvent.focus(window)
  fireEvent.click(await screen.findByRole('button', { name: 'Add Professional' }))
  expect(sendConnection).toHaveBeenCalledTimes(2)
})

it('hides Requested after acceptance when both connection types are active', async () => {
  getProfileConnections.mockResolvedValueOnce({ data: [{ ...connection, isRequested: true }] })
  getProfileConnections.mockResolvedValue({
    data: [{ ...connection, isRequested: false, professionalConnection: true }],
  })
  getOtherUserProfile.mockResolvedValueOnce({ data: { personalConnection: 'personal-id' } })
  getOtherUserProfile.mockResolvedValue({
    data: { personalConnection: 'personal-id', professionalConnection: 'professional-id' },
  })
  mount()
  await screen.findByRole('button', { name: 'Requested' })
  fireEvent.click(screen.getByLabelText('Manage connection with Sample Member'))
  expect(await screen.findByRole('menuitem', { name: 'Add Professional' })).toBeDisabled()
  fireEvent.focus(window)
  expect(await screen.findByRole('menuitem', { name: 'Remove Professional' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Requested' })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Add / })).toBeNull()
  expect(screen.queryByRole('menuitem', { name: 'Add Professional' })).toBeNull()
  expect(screen.getByLabelText('Manage connection with Sample Member')).toBeEnabled()
})

it('refreshes loaded pages while a visible request is pending', async () => {
  const intervals = vi.spyOn(window, 'setInterval')
  try {
    const firstPage = Array.from({ length: 10 }, (_, index) => ({
      ...connection, userId: String(index), fname: `Member ${index}`, isRequested: false,
    }))
    getProfileConnections.mockImplementation(async (page) => ({
      data: page === 0 ? firstPage : [{ ...connection, isRequested: true }],
    }))
    mount()
    await screen.findByText('Member 0 Member')
    await waitFor(() => expect(intersect).toBeTypeOf('function'))
    act(() => intersect([{ isIntersecting: true }]))
    await screen.findByRole('button', { name: 'Requested' })
    const [refreshPending] = intervals.mock.calls.find(([, delay]) => delay === 15_000)
    getProfileConnections.mockImplementation(async (page) => ({
      data: page === 0 ? firstPage : [{ ...connection, isRequested: false }],
    }))
    await act(async () => refreshPending())
    expect(screen.getByText('Member 0 Member')).toBeVisible()
    expect(screen.getByText('Sample Member')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Requested' })).toBeNull()
    expect(getProfileConnections.mock.calls.map(([page]) => page)).toEqual([0, 1, 0, 1])
  } finally {
    intervals.mockRestore()
  }
})

it('renders actual designation, count and full location from the API', async () => {
  getProfileConnections.mockResolvedValue({ data: [{ ...connection,
    jobTitle: 'Product Designer', totalNoOfConnections: 24,
    cityName: 'Indore', countryName: 'India', image: 'https://example.test/avatar.png',
  }] })
  mount()
  await screen.findByText('Product Designer • 24 Connections')
  expect(screen.getByText('@sample')).toBeVisible()
  expect(screen.getByText('Indore, India')).toBeVisible()
  expect(document.querySelector('.connection-avatar')).toHaveAttribute('src', 'https://example.test/avatar.png')
  expect(screen.queryByText(/SocialKNKT member/)).toBeNull()
})

it('does not invent missing designation, count, username or location', async () => {
  getProfileConnections.mockResolvedValue({ data: [{ ...connection, username: null }] })
  mount()
  await screen.findByText('Sample Member')
  expect(document.querySelector('.connection-info p')).toBeNull()
  expect(document.querySelector('.connection-location')).toBeNull()
  expect(document.querySelector('.connection-name-line span')).toBeNull()
})

it('preserves a real zero connection count without a dangling separator', async () => {
  getProfileConnections.mockResolvedValue({ data: [{ ...connection,
    totalNoOfConnections: 0, countryName: 'India',
  }] })
  mount()
  await screen.findByText('0 Connections')
  expect(screen.getByText('India')).toBeVisible()
  expect(document.querySelector('.connection-info p')).toHaveTextContent(/^0 Connections$/)
})

it.each([
  [true, false, 'Add Professional'],
  [false, true, 'Add Personal'],
  [false, false, 'Add Personal'],
  [true, true, null],
  [undefined, undefined, null],
])('matches mobile CTA visibility for personal=%s professional=%s', async (personal, professional, label) => {
  getProfileConnections.mockResolvedValue({ data: [{ ...connection,
    personalConnection: personal, professionalConnection: professional,
  }] })
  mount()
  await screen.findByText('Sample Member')
  if (label) expect(screen.getByRole('button', { name: label })).toBeVisible()
  else expect(screen.queryByRole('button', { name: /^Add / })).toBeNull()
})

it('sends the personal upgrade using the peer ID, not the relationship ID', async () => {
  getProfileConnections.mockResolvedValue({ data: [{ ...connection,
    personalConnection: false, professionalConnection: true,
  }] })
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Add Personal' }))
  await screen.findByRole('button', { name: 'Requested' })
  expect(sendConnection).toHaveBeenCalledExactlyOnceWith('other', 'personal')
})

it('retains successful request state across filters and resets filtering for search', async () => {
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Add Professional' }))
  await screen.findByRole('button', { name: 'Requested' })
  fireEvent.click(screen.getByLabelText('Filter connections'))
  fireEvent.click(screen.getByText('Professional'))
  expect(await screen.findByRole('button', { name: 'Requested' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Search connections'), { target: { value: 'Sample' } })
  expect(screen.queryByLabelText('Filter connections')).toBeNull()
  await waitFor(() => expect(getProfileConnections).toHaveBeenLastCalledWith(0, null, 'Sample', 10, 'me'))
  expect(await screen.findByRole('button', { name: 'Requested' })).toBeDisabled()
  expect(sendConnection).toHaveBeenCalledTimes(1)
})

it('keeps an in-flight upgrade locked when filters remount its row', async () => {
  let finish
  let finishRefresh
  getProfileConnections.mockResolvedValue({ data: [{ ...connection, isRequested: false }] })
  sendConnection.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Add Professional' }))
  fireEvent.click(screen.getByLabelText('Filter connections'))
  fireEvent.click(screen.getByText('Personal'))
  const pending = await screen.findByRole('button', { name: 'Sending…' })
  expect(pending).toBeDisabled()
  fireEvent.click(pending)
  expect(sendConnection).toHaveBeenCalledTimes(1)
  getProfileConnections.mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve }))
  await act(async () => finish({ status: true }))
  expect(await screen.findByRole('button', { name: 'Requested' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Requested' }))
  expect(sendConnection).toHaveBeenCalledTimes(1)
  await act(async () => finishRefresh({ data: [{ ...connection, isRequested: true }] }))
})

it('isolates pending request state when the signed-in account changes', async () => {
  let finishOld
  sendConnection.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
  const view = mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Add Professional' }))
  useProfile.mockReturnValue({ profile: { id: 'new-account' }, authToken: 'session-b', refreshProfile: vi.fn() })
  view.rerender(<MemoryRouter><Connections /></MemoryRouter>)
  const newButton = await screen.findByRole('button', { name: 'Add Professional' })
  expect(newButton).toBeEnabled()
  await act(async () => finishOld({ status: true }))
  expect(screen.queryByRole('button', { name: 'Requested' })).toBeNull()
  expect(newButton).toBeEnabled()
})

it('does not toast a stale request failure after switching accounts', async () => {
  let reject
  sendConnection.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
  const view = mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Add Professional' }))
  useProfile.mockReturnValue({ profile: { id: 'new-account' }, authToken: 'session-b', refreshProfile: vi.fn() })
  view.rerender(<MemoryRouter><Connections /></MemoryRouter>)
  await screen.findByRole('button', { name: 'Add Professional' })
  await act(async () => reject(new Error('Request already exists')))
  expect(toast.error).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Add Professional' })).toBeEnabled()
})

it('opens the shared dropdown and removes using the profile relationship ID', async () => {
  getOtherUserProfile.mockResolvedValue({ data: { personalConnection: 'personal-id', professionalConnection: null } })
  removeConnection.mockResolvedValue({ status: true })
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Manage connection with Sample Member' }))
  expect(await screen.findByRole('menu', { name: 'Manage Connection' })).toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('menuitem', { name: 'Add Professional' })).toBeVisible()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove Personal' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remove', exact: true }))
  await waitFor(() => expect(removeConnection).toHaveBeenCalledWith('personal-id', 'personal'))
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  expect(getProfileConnections).toHaveBeenCalledTimes(2)
})

it('keeps the manage menu usable when relationship flags refresh during removal', async () => {
  let finishProfile
  useProfile.mockReturnValue({
    profile: { id: 'me' },
    authToken: 'session-a',
    refreshProfile: () => new Promise(resolve => { finishProfile = resolve }),
  })
  getProfileConnections.mockResolvedValueOnce({ data: [{ ...connection, professionalConnection: true }] })
  getProfileConnections.mockResolvedValue({ data: [{ ...connection, personalConnection: false, professionalConnection: true }] })
  getOtherUserProfile.mockResolvedValue({ data: { personalConnection: 'personal-id', professionalConnection: 'professional-id' } })
  removeConnection.mockResolvedValue({ status: true })
  mount()
  const trigger = await screen.findByRole('button', { name: 'Manage connection with Sample Member' })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove Personal' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remove', exact: true }))
  expect(await screen.findByRole('button', { name: 'Add Personal' })).toBeVisible()
  expect(trigger).toBeDisabled()
  await act(async () => finishProfile())
  expect(trigger).toBeEnabled()
  expect(screen.queryByRole('menu')).toBeNull()
})

it('closes the dropdown on Escape and restores trigger focus', async () => {
  getOtherUserProfile.mockResolvedValue({ data: { personalConnection: 'personal-id' } })
  mount()
  const trigger = await screen.findByRole('button', { name: 'Manage connection with Sample Member' })
  fireEvent.click(trigger)
  const option = await screen.findByRole('menuitem', { name: 'Remove Personal' })
  fireEvent.keyDown(option, { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
  expect(trigger).toHaveFocus()
})
it('closes a failed connection menu and lets the trigger retry with focus intact', async () => {
  getOtherUserProfile.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: { personalConnection: 'personal-id' } })
  mount()
  const trigger = await screen.findByRole('button', { name: 'Manage connection with Sample Member' })
  fireEvent.click(trigger)
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Unable to open connection options.'))
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(trigger).toHaveFocus()
  fireEvent.click(trigger)
  expect(await screen.findByRole('menuitem', { name: 'Remove Personal' })).toBeVisible()
})

it('lets the user reopen after a response without profile data', async () => {
  getOtherUserProfile
    .mockResolvedValueOnce({ status: true, data: null })
    .mockResolvedValueOnce({ data: { personalConnection: 'personal-id' } })
  mount()
  const trigger = await screen.findByRole('button', { name: 'Manage connection with Sample Member' })
  fireEvent.click(trigger)
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Unable to open connection options.'))
  expect(trigger).toHaveAttribute('aria-busy', 'false')
  fireEvent.click(trigger)
  expect(await screen.findByRole('menuitem', { name: 'Remove Personal' })).toBeVisible()
})

it('ignores a failed profile request after the menu closes', async () => {
  let rejectProfile
  getOtherUserProfile.mockImplementationOnce(() => new Promise((_, reject) => { rejectProfile = reject }))
  mount()
  const trigger = await screen.findByRole('button', { name: 'Manage connection with Sample Member' })
  fireEvent.click(trigger)
  await waitFor(() => expect(getOtherUserProfile).toHaveBeenCalledTimes(1))
  fireEvent.keyDown(trigger, { key: 'Escape' })
  expect(getOtherUserProfile.mock.calls[0][1].aborted).toBe(true)
  await act(async () => rejectProfile(new Error('offline')))
  expect(toast.error).not.toHaveBeenCalled()
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
})

it('shows loading while reopening and replaces it with the latest options', async () => {
  let finishProfile
  getOtherUserProfile
    .mockResolvedValueOnce({ data: { personalConnection: 'personal-id' } })
    .mockImplementationOnce(() => new Promise(resolve => { finishProfile = resolve }))
  mount()
  const trigger = await screen.findByRole('button', { name: 'Manage connection with Sample Member' })
  fireEvent.click(trigger)
  await screen.findByRole('menuitem', { name: 'Remove Personal' })
  fireEvent.click(trigger)
  fireEvent.click(trigger)
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(trigger).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByRole('menu')).toBeNull()
  expect(screen.getByText('Loading connection…')).toBeVisible()
  await act(async () => finishProfile({ data: { personalConnection: 'relation-id', professionalConnection: 'relation-id' } }))
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
    'Remove Personal', 'Remove Professional', 'Remove Both',
  ])
  expect(screen.queryByText('Loading connection…')).toBeNull()
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(trigger).toHaveAttribute('aria-busy', 'false')
})

it('shares pending and sent request state between dropdown and row actions', async () => {
  getOtherUserProfile.mockResolvedValue({ data: { personalConnection: 'personal-id' } })
  let finish
  sendConnection.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Manage connection with Sample Member' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Add Professional' }))
  expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled()
  expect(screen.queryByRole('menu')).toBeNull()
  await act(async () => finish({ status: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Manage connection with Sample Member' }))
  expect(await screen.findByRole('menuitem', { name: 'Add Professional' })).toBeDisabled()
  expect(sendConnection).toHaveBeenCalledExactlyOnceWith('other', 'professional')
})
