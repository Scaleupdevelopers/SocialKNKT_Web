import { act, fireEvent, render as renderTest, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { Search } from './Search'
import { connectionsChanged } from '../../utils/helper'
import { searchContent, sendConnection } from '../../action/action'
vi.mock('../../layouts/Header', () => ({ Header: () => null }))
vi.mock('../home/components/PostCard', () => ({
  PostCard: ({ post }) => <p>{post.description}</p>,
}))
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../../context/ProfileContext', () => ({ useProfile: () => ({ refreshProfile: vi.fn() }) }))
vi.mock('../../action/action', () => ({ searchContent: vi.fn(), sendConnection: vi.fn(), SEARCH_PAGE_SIZE: 10 }))
let intersect
beforeEach(() => {
  vi.resetAllMocks()
  sendConnection.mockResolvedValue({ status: true })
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
function Navigation() {
  const navigate = useNavigate()
  return <button onClick={() => navigate('/search?q=new&type=people')}>New query</button>
}
it('replaces results after the header changes the URL query', async () => {
  searchContent.mockImplementation((kind, query) =>
    Promise.resolve({ data: [{ id: query, fname: `Result ${query}` }] }),
  )
  render(
    <MemoryRouter initialEntries={['/search?q=old&type=people']}>
      <Navigation />
      <Search />
    </MemoryRouter>,
  )
  await screen.findByText('Result old')
  fireEvent.click(screen.getByText('New query'))
  await screen.findByText('Result new')
  expect(screen.queryByText('Result old')).toBeNull()
  expect(searchContent).toHaveBeenLastCalledWith('people', 'new', 0, expect.any(AbortSignal))
  fireEvent.click(screen.getByText('Connect'))
  await screen.findByText('Request sent')
  expect(sendConnection).toHaveBeenCalledExactlyOnceWith('new', 'initial')
  expect(screen.queryByRole('menu')).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
})
it('ignores an old query response after navigation', async () => {
  let resolveOld
  searchContent.mockImplementation((kind, query) =>
    query === 'old'
      ? new Promise((resolve) => {
          resolveOld = resolve
        })
      : Promise.resolve({ data: [{ id: 'new', fname: 'New person' }] }),
  )
  render(
    <MemoryRouter initialEntries={['/search?q=old&type=people']}>
      <Navigation />
      <Search />
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByText('New query'))
  await screen.findByText('New person')
  await act(async () => resolveOld({ data: [{ id: 'old', fname: 'Old person' }] }))
  expect(screen.queryByText('Old person')).toBeNull()
})
it('retries the same failed page and keeps existing results', async () => {
  searchContent
    .mockResolvedValueOnce({
      data: Array.from({ length: 10 }, (_, i) => ({
        id: String(i),
        fname: `Person ${i}`,
      })),
    })
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({ data: [{ id: '10', fname: 'Last person' }] })
  render(
    <MemoryRouter initialEntries={['/search?q=person&type=people']}>
      <Search />
    </MemoryRouter>,
  )
  await screen.findByText('Person 0')
  expect(screen.queryByRole('button', { name: /Load more/i })).toBeNull()
  act(() => {
    intersect([{ isIntersecting: true }])
    intersect([{ isIntersecting: true }])
  })
  await screen.findByText('Retry')
  act(() => intersect([{ isIntersecting: true }]))
  expect(searchContent).toHaveBeenCalledTimes(2)
  fireEvent.click(await screen.findByText('Retry'))
  await screen.findByText('Last person')
  expect(screen.getByText('Person 0')).toBeTruthy()
  await waitFor(() =>
    expect(searchContent).toHaveBeenLastCalledWith('people', 'person', 1, expect.any(AbortSignal)),
  )
  expect(searchContent.mock.calls.map((call) => call[2])).toEqual([0, 1, 1])
})
import { SessionQueryProvider } from '../../context/SessionQueryProvider'

function render(children) {
  return renderTest(<SessionQueryProvider>{children}</SessionQueryProvider>)
}


it('has only the four design categories and no page search form or thread request', async () => {
  searchContent.mockResolvedValue({ data: [] })
  render(
    <MemoryRouter initialEntries={['/search?q=test&type=threads']}>
      <Search />
    </MemoryRouter>,
  )
  await waitFor(() => expect(searchContent).toHaveBeenCalledTimes(3))
  expect(searchContent.mock.calls.map((call) => call[0])).toEqual(['people', 'posts', 'media'])
  expect(screen.queryByRole('search')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Threads' })).toBeNull()
})

it('keeps the All Media preview when the first page of Posts contains only text', async () => {
  const text = Array.from({ length: 10 }, (_, index) => ({
    id: `text-${index}`, description: `Text result ${index}`, mediaType: '',
  }))
  const photo = { id: 'image', mediaType: 'image', media: '/photo.jpg', fname: 'Photographer' }
  searchContent.mockImplementation(kind => Promise.resolve({
    data: kind === 'posts' ? text : kind === 'media' ? [photo] : [],
  }))
  render(<MemoryRouter initialEntries={['/search?q=QA+Dec+16&type=all']}><Search /></MemoryRouter>)
  expect(await screen.findByText('Text result 0')).toBeVisible()
  expect(await screen.findByRole('link', { name: 'View post by Photographer' })).toBeVisible()
})

it('clears a cached Personal thumbnail while Media search rechecks connection access (#1434)', async () => {
  let finishSearch
  searchContent.mockResolvedValueOnce({ data: [{
    id: 'personal', postType: 2, mediaType: 'image', media: '/fixture.jpg', description: 'Personal fixture',
  }] }).mockImplementationOnce(() => new Promise(resolve => { finishSearch = resolve }))
  render(<MemoryRouter initialEntries={['/search?q=fixture&type=media']}><Search /></MemoryRouter>)
  expect(await screen.findByRole('img', { name: 'Personal fixture' })).toBeVisible()
  act(() => { connectionsChanged() })
  await waitFor(() => expect(screen.queryByRole('img', { name: 'Personal fixture' })).toBeNull())
  await act(async () => finishSearch({ data: [] }))
  expect(await screen.findByText('No media found.')).toBeVisible()
  expect(screen.queryByRole('link', { name: /View post/ })).toBeNull()
})

it('filters loaded posts by audience without changing raw pagination', async () => {
  searchContent.mockResolvedValue({
    data: [
      { id: 'p', postType: 2, description: 'Personal result' },
      { id: 'w', postType: 1, description: 'Professional result' },
      { id: 'b', postType: 3, description: 'Shared result' },
    ],
  })
  render(
    <MemoryRouter initialEntries={['/search?q=test&type=posts']}>
      <Search />
    </MemoryRouter>,
  )
  await screen.findByText('Personal result')
  fireEvent.click(screen.getByRole('button', { name: 'Professional', exact: true }))
  expect(screen.queryByText('Personal result')).toBeNull()
  expect(screen.getByText('Professional result')).toBeVisible()
  expect(screen.getByText('Shared result')).toBeVisible()
  expect(searchContent).toHaveBeenCalledTimes(1)
})

it('shows unfiltered previews after switching from Professional posts to All', async () => {
  searchContent.mockImplementation((kind) =>
    Promise.resolve({
      data:
        kind === 'people'
          ? []
          : [
              { id: 'p', postType: 2, description: 'Personal preview' },
              { id: 'w', postType: 1, description: 'Professional preview' },
            ],
    }),
  )
  render(
    <MemoryRouter initialEntries={['/search?q=test&type=posts']}>
      <Search />
    </MemoryRouter>,
  )
  await screen.findByText('Personal preview')
  fireEvent.click(screen.getByRole('button', { name: 'Professional', exact: true }))
  expect(screen.queryByText('Personal preview')).toBeNull()
  fireEvent.click(screen.getAllByRole('button', { name: 'All', exact: true })[0])
  expect(screen.getByText('Personal preview')).toBeVisible()
})

it.each([
  [true, 'none', 'Connected'],
  [true, 'outgoing', 'Connected'],
  [false, 'outgoing', 'Request sent'],
  [false, 'incoming', 'Request received'],
])('uses server relationship %s/%s without sending a duplicate request', async (isConnected, requestStatus, label) => {
  searchContent.mockResolvedValue({ data: [{ id: 'person', fname: 'Person', isConnected, requestStatus }] })
  render(<MemoryRouter initialEntries={['/search?q=person&type=people']}><Search /></MemoryRouter>)
  const button = await screen.findByRole('button', { name: label, exact: true })
  expect(button).toBeDisabled()
  fireEvent.click(button)
  expect(sendConnection).not.toHaveBeenCalled()
})

it('sends initial request for an explicitly unconnected search result', async () => {
  searchContent.mockResolvedValue({ data: [{ id: 'person', fname: 'Person', isConnected: false, requestStatus: 'none' }] })
  render(<MemoryRouter initialEntries={['/search?q=person&type=people']}><Search /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: 'Connect', exact: true }))
  expect(await screen.findByRole('button', { name: 'Request sent' })).toBeDisabled()
  expect(sendConnection).toHaveBeenCalledExactlyOnceWith('person', 'initial')
})
