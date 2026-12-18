import { StrictMode } from 'react'
import { act, fireEvent, render as renderTest, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { Profile } from './Profile'
import { useProfile } from '../../context/ProfileContext'
import * as api from '../../action/action'
import { AUTH_STORAGE_KEY } from '../../utils/helper'
import { SessionQueryProvider } from '../../context/SessionQueryProvider'

function render(children) {
  return renderTest(<SessionQueryProvider>{children}</SessionQueryProvider>)
}


let paginationObservers
async function intersectPagination(label) {
  await act(async () => {})
  let observer
  await waitFor(() => {
    observer = [...paginationObservers].find(
      (item) => item.target?.dataset.paginationSentinel === label,
    )
    expect(observer).toBeDefined()
  })
  await act(async () => {
    const entry = { target: observer.target, isIntersecting: true }
    observer.callback([entry])
    observer.callback([entry])
  })
  return observer
}

vi.mock('../../action/action', () => ({
  getConnectedProfileContent: vi.fn().mockResolvedValue({ data: [], hasMore: false }),
  getMyAllPosts: vi.fn(),
  getOtherUserPosts: vi.fn(),
  getOtherUserProfile: vi.fn(),
  getAllMyFeed: vi.fn(),
  getOtherUserFeed: vi.fn(),
  getAllMyFlicks: vi.fn(),
  getSavedPosts: vi.fn(),
  getPosts: vi.fn(),
  getFlicks: vi.fn(),
  getOtherUserFlicks: vi.fn(),
}))
vi.mock('../../context/ProfileContext', () => ({
  useProfile: vi.fn(),
  normalizeProfile: (data) => data,
}))
vi.mock('../../layouts/Header', () => ({ Header: () => null }))
vi.mock('../home/Home', () => ({ CreatePost: () => <div>Create post</div> }))
vi.mock('../home/components/PostCard', () => ({
  PostCard: ({ post, onDeleted }) => (
    <article>
      {post.title}
      <button onClick={() => onDeleted(post.id)}>Delete {post.title}</button>
    </article>
  ),
}))
vi.mock('../settings/components/ProfileHeader', () => ({
  ProfileHeader: ({ profileOverride, onRelationshipChanged }) => (
    <>
      <h1>{profileOverride?.fname}</h1>
      <button onClick={onRelationshipChanged}>Relationship changed</button>
    </>
  ),
}))
const own = {
  id: 'me',
  fname: 'Own profile',
  educations: [{ school: 'Verified college' }],
  places: [{ cityName: 'Pune', countryName: 'India', currentlyLiving: true }],
  record_name: 'https://example.test/name.mp3',
}
const posts = (prefix) =>
  Array.from({ length: 10 }, (_, i) => ({ id: prefix + i, title: prefix + i }))
const media = (prefix) =>
  Array.from({ length: 10 }, (_, i) => ({
    id: prefix + i,
    media: 'https://example.test/' + prefix + i + '.png',
  }))
function Navigation() {
  const navigate = useNavigate()
  return (
    <>
      <button onClick={() => navigate('/profile?userId=b')}>Visit B</button>
      <Profile />
    </>
  )
}
function mount(path = '/profile') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Navigation />
    </MemoryRouter>,
  )
}
beforeEach(() => {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ token: 'session' }))
  vi.clearAllMocks()
  paginationObservers = new Set()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback) {
        this.callback = callback
      }
      observe(target) {
        this.target = target
        paginationObservers.add(this)
      }
      disconnect() {
        paginationObservers.delete(this)
      }
    },
  )
  useProfile.mockReturnValue({
    profile: own,
    authToken: 'session',
    isLoading: false,
    refreshProfile: vi.fn(),
  })
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue({ data: [] })
  api.getOtherUserProfile.mockImplementation((id) =>
    Promise.resolve({ data: { id, fname: id === 'b' ? 'Profile B' : 'Profile A' } }),
  )
})

it('renders backend/mobile summary fields and recorded name audio', async () => {
  mount()
  expect(screen.getByText('Verified college')).toBeVisible()
  expect(screen.getByText('Pune, India')).toBeVisible()
  expect(screen.getByLabelText('Name pronunciation recording')).toHaveAttribute(
    'src',
    own.record_name,
  )
  await screen.findByText('No posts yet')
})

it('retries a failed viewed profile and refreshes it after relationship changes', async () => {
  api.getOtherUserProfile.mockRejectedValueOnce(new Error('private details'))
  mount('/profile?userId=a')
  fireEvent.click(await screen.findByRole('button', { name: 'Retry profile' }))
  await screen.findByText('Profile A')
  api.getOtherUserProfile.mockResolvedValueOnce({
    data: { id: 'a', fname: 'Updated relationship' },
  })
  fireEvent.click(screen.getByText('Relationship changed'))
  await screen.findByText('Updated relationship')
  expect(api.getOtherUserProfile).toHaveBeenCalledTimes(3)
  api.getOtherUserProfile.mockResolvedValueOnce({
    data: { id: 'a', fname: 'Connection refreshed' },
  })
  act(() => window.dispatchEvent(new Event('connections-change')))
  await screen.findByText('Connection refreshed')
})

it('offers own profile retry instead of empty summaries when context fails', () => {
  const refreshProfile = vi.fn()
  useProfile.mockReturnValue({
    profile: null,
    error: new Error('failed'),
    refreshProfile,
  })
  mount()
  fireEvent.click(screen.getByText('Retry profile'))
  expect(refreshProfile).toHaveBeenCalledOnce()
  expect(api.getMyAllPosts).not.toHaveBeenCalled()
})

it('retries the failed posts page without dropping existing posts or skipping offsets', async () => {
  api.getMyAllPosts
    .mockResolvedValueOnce({ data: posts('first') })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ data: [{ id: 'last', title: 'Last post' }] })
  mount()
  await intersectPagination('posts pagination')
  expect(screen.queryByRole('button', { name: /Load more/i })).not.toBeInTheDocument()
  const retry = await screen.findByText('Retry posts')
  expect([...paginationObservers]).toHaveLength(0)
  fireEvent.click(retry)
  await screen.findByText('Last post')
  expect(screen.getByText('first0')).toBeVisible()
  expect(api.getMyAllPosts.mock.calls.map((call) => call[0])).toEqual([0, 1, 1])
})

it('retries initial posts errors without presenting them as empty feeds', async () => {
  api.getMyAllPosts.mockRejectedValueOnce(new Error('offline'))
  mount()
  await screen.findByText('Retry posts')
  expect(screen.queryByText('No posts yet')).not.toBeInTheDocument()
  fireEvent.click(screen.getByText('Retry posts'))
  await screen.findByText('No posts yet')
})

it('discards a previous user pagination response after navigation', async () => {
  let finish
  api.getOtherUserPosts.mockImplementation((id, page) => {
    if (id === 'b') return Promise.resolve({ data: [{ id: 'b', title: 'B post' }] })
    return page === 0
      ? Promise.resolve({ data: posts('a') })
      : new Promise((resolve) => {
          finish = resolve
        })
  })
  mount('/profile?userId=a')
  await intersectPagination('posts pagination')
  fireEvent.click(screen.getByText('Visit B'))
  await screen.findByText('B post')
  await act(async () => finish({ data: [{ id: 'stale', title: 'Stale A' }] }))
  expect(screen.queryByText('Stale A')).not.toBeInTheDocument()
  expect(screen.queryByText('a0')).not.toBeInTheDocument()
})

it('uses endpoint filter inputs personal=1 and professional=2 and discards previous tab results', async () => {
  let finish
  api.getMyAllPosts.mockImplementation((page, limit, type) => {
    if (type === 1)
      return new Promise((resolve) => {
        finish = resolve
      })
    return Promise.resolve({
      data: type === 2 ? [{ id: 'pro', title: 'Professional post' }] : [],
    })
  })
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Posts', exact: true }))
  fireEvent.click(screen.getByRole('tab', { name: 'Personal' }))
  await waitFor(() => expect(api.getMyAllPosts).toHaveBeenLastCalledWith(0, 10, 1))
  fireEvent.click(screen.getByRole('tab', { name: 'Professional' }))
  await screen.findByText('Professional post')
  expect(api.getMyAllPosts).toHaveBeenLastCalledWith(0, 10, 2)
  await act(async () => finish({ data: [{ id: 'personal', title: 'Old personal' }] }))
  expect(screen.queryByText('Old personal')).not.toBeInTheDocument()
})

it('independently retries and paginates media and flicks without losing successful collections', async () => {
  api.getAllMyFeed
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ data: media('feed') })
    .mockResolvedValueOnce({ data: media('next').slice(0, 1) })
  api.getAllMyFlicks
    .mockResolvedValueOnce({ data: media('flick') })
    .mockResolvedValueOnce({ data: media('last').slice(0, 1) })
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  fireEvent.click(await screen.findByText('Retry feed media'))
  await screen.findByAltText('Feed media 1')
  expect(screen.getByLabelText('Preview Flick 1')).toBeVisible()
  await intersectPagination('feed media pagination')
  await intersectPagination('flicks pagination')
  await screen.findByAltText('Feed media 11')
  await screen.findByLabelText('Preview Flick 11')
  expect(api.getAllMyFeed.mock.calls.map((call) => call[0])).toEqual([0, 0, 1])
  expect(api.getAllMyFlicks.mock.calls.map((call) => call[0])).toEqual([0, 1])
})

it('clears media previews and rejects old media results when changing profile', async () => {
  let finish
  api.getOtherUserFeed.mockImplementation((id) =>
    id === 'a'
      ? new Promise((resolve) => {
          finish = resolve
        })
      : Promise.resolve({ data: [] }),
  )
  mount('/profile?userId=a')
  await screen.findByText('Profile A')
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  await waitFor(() => expect(api.getOtherUserFeed).toHaveBeenCalledWith('a', 0, 10))
  fireEvent.click(screen.getByText('Visit B'))
  await screen.findByText('Profile B')
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  await act(async () => finish({ data: media('stale') }))
  await screen.findByText('No records found')
  expect(screen.queryByAltText('Feed media 1')).not.toBeInTheDocument()
})

it.each(['All', 'Personal', 'Professional'])(
  'reloads offset pagination after deletion in %s posts',
  async (tab) => {
    let rows = [...posts('row'), { id: 'last', title: 'Eleventh post' }]
    api.getMyAllPosts.mockImplementation((page, limit) =>
      Promise.resolve({ data: rows.slice(page * limit, (page + 1) * limit) }),
    )
    mount()
    if (tab !== 'All') {
      fireEvent.click(screen.getByRole('button', { name: 'Posts', exact: true }))
      fireEvent.click(screen.getByRole('tab', { name: tab }))
    }
    await screen.findByText('row0')
    api.getMyAllPosts.mockClear()
    rows = rows.filter((row) => row.id !== 'row0')
    fireEvent.click(screen.getByRole('button', { name: 'Delete row0' }))
    await screen.findByText('Eleventh post')
    expect(screen.queryByText('row0')).not.toBeInTheDocument()
    expect(api.getMyAllPosts.mock.calls.map((call) => call[0])).toEqual([0])
    await intersectPagination('posts pagination')
    await waitFor(() => expect([...paginationObservers]).toHaveLength(0))
    expect(api.getMyAllPosts.mock.calls.map((call) => call[0])).toEqual([0, 1])
    expect(screen.getAllByRole('article')).toHaveLength(10)
  },
)

it('invalidates a pending posts page when deletion restarts pagination', async () => {
  let finishOldPage
  api.getMyAllPosts
    .mockResolvedValueOnce({ data: posts('row') })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOldPage = resolve
        }),
    )
    .mockResolvedValueOnce({
      data: [...posts('row').slice(1), { id: 'last', title: 'Eleventh post' }],
    })
    .mockResolvedValueOnce({ data: [] })
  mount()
  await intersectPagination('posts pagination')
  fireEvent.click(screen.getByRole('button', { name: 'Delete row0' }))
  await act(async () => finishOldPage({ data: [{ id: 'stale', title: 'Obsolete page' }] }))
  await screen.findByText('Eleventh post')
  expect(screen.queryByText('Obsolete page')).not.toBeInTheDocument()
  expect(screen.queryByText('row0')).not.toBeInTheDocument()
  await intersectPagination('posts pagination')
  await waitFor(() => expect([...paginationObservers]).toHaveLength(0))
  expect(api.getMyAllPosts.mock.calls.map((call) => call[0])).toEqual([0, 1, 0, 1])
})

it('shows empty posts only after the deletion reload confirms an empty collection', async () => {
  let finishReload
  api.getMyAllPosts
    .mockResolvedValueOnce({ data: [{ id: 'only', title: 'Only post' }] })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishReload = resolve
        }),
    )
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Delete Only post' }))
  expect(screen.queryByText('No posts yet')).not.toBeInTheDocument()
  await waitFor(() => expect(api.getMyAllPosts).toHaveBeenCalledTimes(2))
  await act(async () => finishReload({ data: [] }))
  await screen.findByText('No posts yet')
})

it.each([
  ['feed media pagination', 'getAllMyFeed', 'Loading feed media…', 'My Feed media'],
  ['flicks pagination', 'getAllMyFlicks', 'Loading flicks…', 'Your Flicks media'],
])(
  'appends %s once inside its independent scroll region',
  async (label, action, loadingLabel, regionName) => {
    let finish
    api[action].mockResolvedValueOnce({ data: media('first') }).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
    await intersectPagination(label)
    const region = screen.getByRole('region', { name: regionName })
    expect(region).toHaveAttribute('tabindex', '0')
    expect(region.querySelector(`[data-pagination-sentinel="${label}"]`)).toBeInTheDocument()
    expect(api[action].mock.calls.map(([page]) => page)).toEqual([0, 1])
    expect(await within(region).findByRole('status', { name: loadingLabel })).toBeInTheDocument()
    expect(region.querySelectorAll('.profile-media-cell, video')).toHaveLength(10)
    expect(screen.queryByRole('button', { name: /Load more/i })).not.toBeInTheDocument()
    await act(async () => finish({ data: [{ id: 'last', media: '/last.png' }] }))
    await waitFor(() => expect(within(region).queryByRole('status', { name: loadingLabel })).not.toBeInTheDocument())
    expect(region.querySelectorAll('.profile-media-cell, video')).toHaveLength(11)
  },
)

it('reads profile lists once during StrictMode effect replay', async () => {
  render(
    <StrictMode>
      <MemoryRouter>
        <Profile />
      </MemoryRouter>
    </StrictMode>,
  )
  await waitFor(() => expect(api.getMyAllPosts).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  await waitFor(() => expect(api.getAllMyFeed).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(api.getAllMyFlicks).toHaveBeenCalledTimes(1))
  await act(async () => {})
  expect(api.getMyAllPosts).toHaveBeenCalledTimes(1)
  expect(api.getAllMyFeed).toHaveBeenCalledTimes(1)
  expect(api.getAllMyFlicks).toHaveBeenCalledTimes(1)
})

it.each([
  { profileType: 2 },
  { profileType: '2', personalConnection: null },
  { profileType: 2, professionalConnection: 'accepted', isUserBlocked: true },
  { profileType: 2, connectionStatus: 0, connectionId: 'pending' },
])('shows the private state without requesting protected content: %j', async (privacy) => {
  api.getOtherUserProfile.mockResolvedValue({ data: {
    id: 'a', fname: 'Private member', username: 'private_member', bio: 'Visible bio', ...privacy,
  } })
  mount('/profile?userId=a')
  await screen.findByRole('region', { name: 'Private account' })
  expect(screen.getByText('Visible bio')).toBeVisible()
  expect(screen.getByText('This account is private, to see the content connect with @private_member')).toBeVisible()
  for (const tab of ['Media', 'Posts', 'All']) {
    fireEvent.click(screen.getByRole('button', { name: tab, exact: true }))
    expect(screen.getByRole('region', { name: 'Private account' })).toBeVisible()
  }
  expect(api.getOtherUserPosts).not.toHaveBeenCalled()
  expect(api.getOtherUserFeed).not.toHaveBeenCalled()
  expect(api.getOtherUserFlicks).not.toHaveBeenCalled()
  expect(screen.queryByText('Retry posts')).toBeNull()
})

it('allows the owner to read their own private posts and media', async () => {
  useProfile.mockReturnValue({ profile: { ...own, profileType: 2 }, authToken: 'session' })
  mount()
  await waitFor(() => expect(api.getMyAllPosts).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  await waitFor(() => expect(api.getAllMyFeed).toHaveBeenCalled())
  expect(api.getAllMyFlicks).toHaveBeenCalled()
  expect(screen.queryByRole('region', { name: 'Private account' })).toBeNull()
})

it('does not restore old public posts when a refreshed profile becomes private', async () => {
  let finishPosts
  api.getOtherUserPosts.mockImplementation(() => new Promise((resolve) => { finishPosts = resolve }))
  mount('/profile?userId=a')
  await waitFor(() => expect(finishPosts).toBeTypeOf('function'))
  api.getOtherUserProfile.mockResolvedValue({ data: { id: 'a', profileType: 2, username: 'private_member' } })
  fireEvent.click(screen.getByText('Relationship changed'))
  await screen.findByRole('region', { name: 'Private account' })
  await act(async () => finishPosts({ data: [{ id: 'old', title: 'Stale private post' }] }))
  expect(screen.queryByText('Stale private post')).toBeNull()
})

it.each([
  [{ personalConnection: 'personal-id' }, [2]],
  [{ professionalConnection: 'professional-id' }, [1]],
  [{ personalConnection: 'personal-id', professionalConnection: 'professional-id' }, [1, 2]],
])('loads connected private content with only accepted audiences: %j', async (relationship, audiences) => {
  api.getOtherUserProfile.mockResolvedValue({ data: { id: 'a', profileType: 2, ...relationship } })
  api.getConnectedProfileContent.mockResolvedValue({ data: [{ id: 'allowed', title: 'Allowed post' }], hasMore: false })
  mount('/profile?userId=a')
  await screen.findByText('Allowed post')
  expect(screen.queryByRole('region', { name: 'Private account' })).toBeNull()
  expect(api.getConnectedProfileContent).toHaveBeenCalledWith('a', 0, audiences)
  expect(api.getOtherUserPosts).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  await waitFor(() => expect(api.getConnectedProfileContent).toHaveBeenCalledWith('a', 0, audiences, 'feed'))
  expect(api.getConnectedProfileContent).toHaveBeenCalledWith('a', 0, audiences, 'flicks')
  expect(api.getOtherUserFeed).not.toHaveBeenCalled()
  expect(api.getOtherUserFlicks).not.toHaveBeenCalled()
})

it('locks the unaccepted audience filter and unlocks after relationship refresh', async () => {
  api.getOtherUserProfile.mockResolvedValue({ data: { id: 'a', profileType: 2, personalConnection: 'accepted' } })
  mount('/profile?userId=a')
  await waitFor(() => expect(api.getConnectedProfileContent).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('button', { name: 'Posts', exact: true }))
  fireEvent.click(screen.getByRole('tab', { name: 'Professional', exact: true }))
  expect(screen.getByRole('region', { name: 'Private account' })).toBeVisible()
  expect(api.getConnectedProfileContent.mock.calls.some(call => call[2].includes(1))).toBe(false)
  api.getOtherUserProfile.mockResolvedValue({ data: { id: 'a', profileType: 2, personalConnection: 'accepted', professionalConnection: 'accepted' } })
  fireEvent.click(screen.getByText('Relationship changed'))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Private account' })).toBeNull())
  await waitFor(() => expect(api.getConnectedProfileContent.mock.calls.some(call => call[2].includes(1))).toBe(true))
})

it('continues private media pagination when a raw page has no matching media', async () => {
  api.getOtherUserProfile.mockResolvedValue({ data: { id: 'a', profileType: 2, personalConnection: 'accepted' } })
  api.getConnectedProfileContent.mockImplementation(async (_id, page, _audiences, kind) => ({
    data: page === 1 && kind === 'feed' ? [{ id: 'image', mediaType: 'image', media: '/image.png' }] : [],
    hasMore: page === 0,
  }))
  mount('/profile?userId=a')
  await waitFor(() => expect(api.getConnectedProfileContent).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  await intersectPagination('feed media pagination')
  await screen.findByAltText('Feed media 1')
})

it('keeps combined private audiences chronological across pages', async () => {
  api.getOtherUserProfile.mockResolvedValue({ data: { id: 'a', profileType: 2, personalConnection: 'p', professionalConnection: 'w' } })
  api.getConnectedProfileContent.mockImplementation(async (_id, page) => ({
    data: page === 0 ? [
      { id: 'newest', title: 'Newest', createdAt: '2026-11-27' },
      { id: 'oldest', title: 'Oldest', createdAt: '2026-01-01' },
    ] : [{ id: 'middle', title: 'Middle', createdAt: '2026-06-01' }],
    hasMore: page === 0,
  }))
  mount('/profile?userId=a')
  await screen.findByText('Oldest')
  await intersectPagination('posts pagination')
  await screen.findByText('Middle')
  expect(screen.getAllByRole('article').map(article => article.firstChild.textContent)).toEqual(['Newest', 'Middle', 'Oldest'])
})


it('omits blank summary records when valid work education and places exist', async () => {
  useProfile.mockReturnValue({ profile: { ...own,
    workExperiences: [null, {}, { jobTitle: '  ' }, { jobTitle: 'Software Engineer' }],
    educations: [{}, { school: ' ', degree: 'Computer Science' }],
    places: [{ currentlyLiving: true }, { cityName: ' ', city: 'Bhopal', countryName: 'India' }],
  }, isLoading: false })
  mount()
  expect(screen.getByText('Software Engineer')).toBeVisible()
  expect(screen.getByText('Computer Science')).toBeVisible()
  expect(screen.getByText('Bhopal, India')).toBeVisible()
  expect(screen.queryByText(/No work|No education|No locations/)).not.toBeInTheDocument()
  expect(document.querySelectorAll('.profile-summary-item')).toHaveLength(5)
  await screen.findByText('No posts yet')
})

it('shows one empty message per summary section for blank-only records', async () => {
  useProfile.mockReturnValue({ profile: { ...own,
    workExperiences: [{}, { jobTitle: ' ' }], educations: [null, {}], places: [{}, { cityName: ' ' }],
  }, isLoading: false })
  mount()
  expect(screen.getAllByText('No work experience to show')).toHaveLength(1)
  expect(screen.getAllByText('No education to show')).toHaveLength(1)
  expect(screen.getAllByText('No locations to show')).toHaveLength(1)
  expect(document.querySelectorAll('.profile-summary-item')).toHaveLength(5)
  await screen.findByText('No posts yet')
})


it('shows current work status and the saved date range for past work', async () => {
  useProfile.mockReturnValue({ profile: { ...own, workExperiences: [
    { jobTitle: 'Current Engineer', currentlyWorking: true, startDate: '2024-01-01', endDate: '2025-01-01' },
    { jobTitle: 'Past Engineer', currentlyWorking: false, startDate: '2020-03-01', endDate: '2023-06-30' },
    { jobTitle: 'Undated role', startDate: 'invalid', endDate: null },
  ] }, isLoading: false })
  mount()
  expect(screen.getByText('Currently working')).toBeVisible()
  expect(screen.getByText('March 2020 – June 2023')).toBeVisible()
  expect(screen.getByText('Undated role')).toBeVisible()
  expect(screen.queryByText(/Invalid Date|January 2025/)).not.toBeInTheDocument()
  await screen.findByText('No posts yet')
})


it('shows current education status and saved years for completed education', async () => {
  useProfile.mockReturnValue({ profile: { ...own, educations: [
    { school: 'Current College', currentlyStudying: true, startYear: '2024', endYear: '2025' },
    { school: 'Past College', currentlyStudying: false, startYear: 2018, endYear: '2022' },
    { degree: 'Legacy Degree', startYear: 'invalid', endYear: null },
  ] }, isLoading: false })
  mount()
  expect(screen.getByText('Currently studying')).toBeVisible()
  expect(screen.getByText('2018 – 2022')).toBeVisible()
  expect(screen.getByText('Legacy Degree')).toBeVisible()
  expect(screen.queryByText(/invalid|2024 – 2025/)).not.toBeInTheDocument()
  await screen.findByText('No posts yet')
})

it('loads saved flicks only after selecting the own-profile collection and previews them', async () => {
  api.getSavedPosts.mockResolvedValue({ data: { data: [
    { id: 'saved', mediaType: 'flicks', media: 'https://example.test/saved.mp4' },
  ] } })
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  expect(await screen.findByRole('button', { name: 'Saved Flicks' })).toBeVisible()
  expect(api.getSavedPosts).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Saved Flicks' }))
  const region = await screen.findByRole('region', { name: 'Saved Flicks media' })
  const video = await within(region).findByLabelText('Preview Flick 1')
  expect(video).toHaveAttribute('src', 'https://example.test/saved.mp4')
  fireEvent.click(video)
  expect(screen.getByRole('dialog', { name: 'Flick preview' })).toBeVisible()
  expect(api.getSavedPosts).toHaveBeenCalledExactlyOnceWith(0, 10, expect.any(AbortSignal))
})
it('continues pagination past saved non-flick posts and deduplicates flicks', async () => {
  api.getSavedPosts.mockResolvedValueOnce({ data: [{ id: 'post', mediaType: 'image' }] })
    .mockResolvedValueOnce({ data: [{ id: 'f', mediaType: 'flicks', media: 'f.mp4' }] })
    .mockResolvedValueOnce({ data: [{ id: 'f', mediaType: 'flicks', media: 'f.mp4' }] })
    .mockResolvedValueOnce({ data: [] })
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  fireEvent.click(await screen.findByRole('button', { name: 'Saved Flicks' }))
  await intersectPagination('flicks pagination')
  await screen.findByLabelText('Preview Flick 1')
  const observer = await intersectPagination('flicks pagination')
  await waitFor(() => expect(paginationObservers.has(observer)).toBe(false))
  await intersectPagination('flicks pagination')
  await waitFor(() => expect(api.getSavedPosts).toHaveBeenCalledTimes(4))
  expect(screen.getAllByLabelText(/Preview Flick/)).toHaveLength(1)
  expect(api.getSavedPosts.mock.calls.map(call => call[0])).toEqual([0, 1, 2, 3])
})
it('never exposes or fetches saved flicks on another profile', async () => {
  mount('/profile?userId=other')
  await screen.findByRole('heading', { name: 'Profile A' })
  fireEvent.click(screen.getByRole('button', { name: 'Media', exact: true }))
  await waitFor(() => expect(api.getOtherUserFlicks).toHaveBeenCalled())
  expect(screen.queryByRole('button', { name: 'Saved Flicks' })).toBeNull()
  expect(api.getSavedPosts).not.toHaveBeenCalled()
})
