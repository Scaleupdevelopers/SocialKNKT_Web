import React from 'react'
import {
  act,
  cleanup,
  fireEvent,
  render as renderTest,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Chat } from './Chat'
import { CHAT_MESSAGE_LIMIT, useConversation } from './useConversation'
import { usePhotoDraft } from './usePhotoDraft'
import { useChatList } from './useChatList'
import { mergeMessages } from './chatModel'
import * as api from '../../action/action'
import { useProfile } from '../../context/ProfileContext'
import { createChatSocket as io } from './chatTransport'
import { SessionQueryProvider } from '../../context/SessionQueryProvider'
import { useChatUnreadCount, useRefreshChatUnreadCount } from './useChatUnreadCount'
import { useInboxUpdates } from './useInboxUpdates'

function render(children) {
  const wrap = element => <SessionQueryProvider>{element}</SessionQueryProvider>
  const result = renderTest(wrap(children))
  return { ...result, rerender: element => result.rerender(wrap(element)) }
}


vi.mock('../../action/action', () => ({
  getChatRooms: vi.fn(),
  getChatCount: vi.fn(),
  setChatFavorite: vi.fn(),
  getChatMessages: vi.fn(),
  searchChatUsers: vi.fn(),
  createChatRoom: vi.fn(),
  blockUser: vi.fn(),
  reportUser: vi.fn(),
  reportPost: vi.fn(),
  uploadFile: vi.fn(),
}))
vi.mock('../../layouts/Header', () => ({ Header: () => <header>Header</header> }))
vi.mock('../../context/ProfileContext', () => ({
  useProfile: vi.fn(),
}))
vi.mock('./chatTransport', () => ({ createChatSocket: vi.fn() }))
vi.mock('./ChatEmojiPicker', () => ({
  default: ({ onSelect }) => <button type="button" onClick={() => onSelect('😊')}>😊</button>,
}))
let sockets
let inboxSockets
let intersections
beforeEach(() => {
  vi.resetAllMocks()
  useProfile.mockReturnValue({ profile: { id: 'me' } })
  sockets = []
  inboxSockets = []
  intersections = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback) {
        this.callback = callback
        intersections.push(this)
      }
      observe(target) {
        this.target = target
      }
      disconnect() {}
    },
  )
  vi.stubEnv('VITE_SOCKET_URL', 'https://socket.example.test')
  localStorage.setItem('socialknkt_auth', JSON.stringify({ token: 'test-only' }))
  io.mockImplementation((_url, { roomId }) => {
    const handlers = {}
    const socket = {
      connected: true,
      handlers,
      on: vi.fn((name, cb) => {
        handlers[name] = cb
      }),
      emit: vi.fn(),
      connect: vi.fn(() => handlers.connect?.()),
      disconnect: vi.fn(),
      removeAllListeners: vi.fn(),
    }
    if (roomId) sockets.push(socket)
    else inboxSockets.push(socket)
    return socket
  })
  api.getChatRooms.mockResolvedValue({
    data: [
      {
        id: 'a',
        user: { id: 'other', fname: 'Alice', username: 'alice' },
        lastMessage: 'Hello',
      },
    ],
  })
  api.getChatCount.mockResolvedValue({ data: 0 })
  api.getChatMessages.mockResolvedValue({ data: [] })
  api.searchChatUsers.mockResolvedValue({ data: [] })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  localStorage.clear()
})

describe('chat flow', () => {
  it('restores each conversation draft and clears only the sent draft', async () => {
    api.getChatRooms.mockResolvedValue({ data: [
      { id: 'a', user: { id: 'alice', fname: 'Alice', username: 'alice' } },
      { id: 'b', user: { id: 'bob', fname: 'Bob', username: 'bob' } },
    ] })
    const { rerender } = render(<Chat />)
    async function openRoom(name) {
      fireEvent.click(await screen.findByRole('button', { name }))
      return screen.findByLabelText('Message', { exact: true })
    }

    let message = await openRoom(/Alice/)
    fireEvent.change(message, { target: { value: '  Alice draft  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Back to conversations' }))

    message = await openRoom(/Bob/)
    expect(message).toHaveValue('')
    fireEvent.change(message, { target: { value: 'Bob draft' } })
    message = await openRoom(/Alice/)
    expect(message).toHaveValue('  Alice draft  ')
    const socket = sockets.at(-1)
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(socket.emit).toHaveBeenCalledWith('message', {
      roomId: 'a', message: 'Alice draft', attempt: expect.any(Number),
    })
    const [, { attempt }] = socket.emit.mock.calls.find(([name]) => name === 'message')
    act(() => socket.handlers.message({
      id: 'sent-draft', roomId: 'a', userId: 'me', message: 'Alice draft', createdAt: Date.now(),
    }, attempt))
    expect(message).toHaveValue('')
    expect(await screen.findByText('Alice draft', { exact: true })).toBeVisible()
    message = await openRoom(/Bob/)
    expect(message).toHaveValue('Bob draft')
    expect(await openRoom(/Alice/)).toHaveValue('')

    useProfile.mockReturnValue({ profile: { id: 'another-account' }, authToken: 'different-session' })
    rerender(<Chat />)
    expect(await openRoom(/Bob/)).toHaveValue('')
  })

  it('loads older messages at the top, retries the same page and preserves scroll position', async () => {
    const messages = Array.from({ length: 20 }, (_, index) => ({
      id: `message-${index}`,
      message: `Message ${index}`,
      userId: 'other',
      createdAt: index + 1,
    }))
    let failOlder
    let olderCalls = 0
    api.getChatMessages.mockImplementation((room, page) => {
      if (page === 0) return Promise.resolve({ data: messages })
      olderCalls++
      if (olderCalls === 1)
        return new Promise((resolve, reject) => {
          failOlder = reject
        })
      return Promise.resolve({
        data: [{ id: 'oldest', message: 'Older message', userId: 'other', createdAt: -1 }],
      })
    })
    render(<Chat />)
    fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
    await screen.findByText('Message 0')
    await waitFor(() =>
      expect(screen.queryByRole('status', { name: 'Loading messages…' })).toBeNull(),
    )
    const history = screen.getByLabelText('Messages')
    Object.defineProperty(history, 'scrollHeight', {
      configurable: true,
      get: () => (history.querySelectorAll('article').length > 20 ? 1400 : 1000),
    })
    history.scrollTop = 120
    const observer = intersections.findLast(
      (entry) => entry.target?.dataset.paginationSentinel === 'Older messages pagination',
    )
    expect(history.firstElementChild).toBe(observer.target)
    expect(screen.queryByRole('button', { name: /Load older|Load more/i })).toBeNull()
    act(() => {
      observer.callback([{ isIntersecting: true }])
      observer.callback([{ isIntersecting: true }])
    })
    expect(olderCalls).toBe(1)
    expect(screen.queryByRole('status', { name: 'Loading messages…' })).toBeNull()
    await act(async () => failOlder(new Error('offline')))
    act(() => observer.callback([{ isIntersecting: true }]))
    expect(olderCalls).toBe(1)
    expect(history.scrollTop).toBe(120)
    fireEvent.click(screen.getByRole('button', { name: 'Retry', exact: true }))
    await screen.findByText('Older message')
    expect(history.scrollTop).toBe(520)
    expect(api.getChatMessages.mock.calls.filter((call) => call[1] > 0)).toEqual([
      ['a', 1],
      ['a', 1],
    ])
    expect(history.querySelector('[data-pagination-sentinel]')).toBeNull()
  })

  it('automatically pages new-chat search results at the bottom', async () => {
    api.searchChatUsers
      .mockResolvedValueOnce({
        data: Array.from({ length: 20 }, (_, index) => ({
          id: String(index),
          fname: `Person ${index}`,
        })),
      })
      .mockResolvedValueOnce({ data: [{ id: 'last', fname: 'Final person' }] })
    render(<Chat />)
    fireEvent.change(screen.getByLabelText('Search chat'), { target: { value: 'Bob' } })
    await screen.findByRole('button', { name: /^Person 0/ })
    const observer = intersections.findLast(
      (entry) => entry.target?.dataset.paginationSentinel === 'Chat list pagination',
    )
    act(() => observer.callback([{ isIntersecting: true }]))
    await screen.findByRole('button', { name: /^Final person/ })
    expect(api.searchChatUsers).toHaveBeenLastCalledWith('Bob', 1)
    expect(screen.queryByRole('button', { name: /Load more/i })).toBeNull()
  })
  it('shows plain inbox loading and shimmer for initial history', async () => {
    let finishRooms
    let finishHistory
    api.getChatRooms.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRooms = resolve
        }),
    )
    api.getChatMessages.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishHistory = resolve
        }),
    )
    render(<Chat />)
    expect(screen.getByRole('status', { name: 'Loading…' })).toHaveClass(
      'chat-loading',
    )
    await waitFor(() => expect(finishRooms).toBeTypeOf('function'))
    await act(async () =>
      finishRooms({ data: [{ id: 'a', user: { id: 'other', fname: 'Alice' } }] }),
    )
    fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
    expect(screen.getByRole('status', { name: 'Loading messages…' })).toHaveClass(
      'loading-skeleton-chat-history',
    )
    expect(screen.getByRole('status', { name: 'Loading messages…' })
      .querySelectorAll('.loading-skeleton-item')).toHaveLength(5)
    await act(async () => finishHistory({ data: [] }))
    expect(screen.queryByRole('status', { name: 'Loading messages…' })).not.toBeInTheDocument()
    expect(screen.getByText('Start your conversation.')).toBeVisible()
  })

  it('renders rooms, opens history and sends only once through the chat transport', async () => {
    render(<Chat />)
    fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
    await screen.findByText('Start your conversation.')
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hi Alice' } })
    fireEvent.click(screen.getByLabelText('Send message'))
    expect(sockets[0].emit).toHaveBeenCalledWith('message', {
      roomId: 'a',
      message: 'Hi Alice',
      attempt: 1,
    })
    expect(screen.getByLabelText('Send message').disabled).toBe(true)
    const message = {
      _id: 'm1',
      roomId: 'a',
      message: 'Hi Alice',
      userId: 'me',
      createdAt: Date.now(),
    }
    act(() => {
      sockets[0].handlers.message(message)
      sockets[0].handlers.message(message)
    })
    expect(screen.getAllByText('Hi Alice')).toHaveLength(1)
    expect(screen.queryByText('Sending…')).toBeNull()
  })
  it('blocks sending and explains both block directions', async () => {
    api.getChatRooms.mockResolvedValue({
      data: [{ id: 'a', user: { id: 'other', fname: 'Alice' }, blockedBy: 'me' }],
    })
    render(<Chat />)
    fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
    expect(screen.getByText('You Blocked this User')).toBeTruthy()
    expect(screen.getByText('You cannot chat with this user. Unblock them in Settings to resume the conversation.')).toBeVisible()
    expect(screen.queryByLabelText('Send message')).toBeNull()
  })
  it('opens an existing searched room without creating a duplicate', async () => {
    api.searchChatUsers.mockResolvedValue({
      data: [{ _id: 'other', fname: 'Alice', roomId: 'a' }],
    })
    render(<Chat />)
    fireEvent.change(screen.getByLabelText('Search chat'), { target: { value: 'Bob' } })
    fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
    await screen.findByText('Start your conversation.')
    expect(api.createChatRoom).not.toHaveBeenCalled()
  })
})

describe('conversation consistency', () => {
  it.each(['resolve', 'reject'])(
    'queues one reconnect refresh while history is busy and the old request will %s',
    async (outcome) => {
      let finish, fail
      api.getChatMessages
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              finish = resolve
              fail = reject
            }),
        )
        .mockResolvedValue({
          data: [
            {
              id: 'missed',
              roomId: 'a',
              userId: 'other',
              message: 'Received while offline',
              createdAt: 1719495490679,
            },
          ],
        })
      const { result } = renderHook(() => useConversation('a', 'me', false))
      act(() => {
        sockets[0].handlers.disconnect()
        sockets[0].handlers.connect()
        sockets[0].handlers.connect()
      })
      expect(api.getChatMessages).toHaveBeenCalledTimes(1)
      await act(async () => {
        if (outcome === 'resolve') finish({ data: [] })
        else fail(new Error('offline'))
      })
      await waitFor(() => expect(result.current.messages.map((m) => m.id)).toEqual(['missed']))
      expect(api.getChatMessages.mock.calls).toEqual([
        ['a', 0],
        ['a', 0],
      ])
      expect(result.current.error).toBe(false)
      expect(result.current.loading).toBe(false)
    },
  )
  it('does not drain a queued reconnect refresh after unmount', async () => {
    let finish
    api.getChatMessages.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const { unmount } = renderHook(() => useConversation('a', 'me', false))
    act(() => sockets[0].handlers.connect())
    unmount()
    await act(async () => finish({ data: [] }))
    expect(api.getChatMessages).toHaveBeenCalledTimes(1)
  })
  it('updates the parent room preview and read state without opening another socket', async () => {
    const room = {
      id: 'a',
      user: { id: 'other', fname: 'Alice', username: 'alice' },
      lastMessage: 'Hello',
      readBy: null,
    }
    api.getChatRooms.mockResolvedValue({ data: [room] })
    render(<Chat />)
    fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
    await screen.findByText('Start your conversation.')
    api.getChatRooms.mockResolvedValue({
      data: [
        {
          ...room,
          lastMessage: 'Updated preview',
          lastMessageTime: 1719495490679,
          readBy: 'me',
        },
      ],
    })
    act(() =>
      sockets[0].handlers.message({
        _id: '667d6b42bc80fd586daf7cc2',
        roomId: 'a',
        userId: 'other',
        message: 'Updated preview',
        createdAt: 1719495490679,
      }),
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Alice/ }).textContent).toContain(
        'Updated preview',
      ),
    )
    expect(sockets[0].emit).toHaveBeenCalledWith('read_room', { roomId: 'a', userId: 'me', messageId: '667d6b42bc80fd586daf7cc2' })
    expect(sockets).toHaveLength(1)
    expect(sockets[0].on.mock.calls.map(([event]) => event)).not.toContain('read_room')
  })
  it('coalesces activity, uses the latest callback, and cancels room refresh on unmount', async () => {
    vi.useFakeTimers()
    const first = vi.fn(),
      latest = vi.fn()
    const { rerender, unmount } = renderHook(
      ({ onChanged }) => useConversation('a', 'me', false, onChanged),
      { initialProps: { onChanged: first } },
    )
    await act(async () => {})
    rerender({ onChanged: latest })
    act(() => {
      sockets[0].handlers.message({
        _id: 'm1',
        roomId: 'a',
        userId: 'other',
        message: 'hello',
        createdAt: 1719495490679,
      })
      sockets[0].handlers.message({
        _id: 'm2',
        roomId: 'another',
        userId: 'other',
        message: 'other room',
        createdAt: 1719495490680,
      })
      vi.advanceTimersByTime(300)
    })
    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledTimes(1)
    expect(io).toHaveBeenCalledTimes(1)
    act(() =>
      sockets[0].handlers.message({
        _id: 'm3',
        roomId: 'a',
        userId: 'other',
        message: 'bye',
        createdAt: 1719495490681,
      }),
    )
    unmount()
    act(() => vi.advanceTimersByTime(300))
    expect(latest).toHaveBeenCalledTimes(1)
  })
  it('discards old-room HTTP responses and leaves the old socket', async () => {
    let resolveOld
    api.getChatMessages.mockImplementation((room) =>
      room === 'a'
        ? new Promise((resolve) => {
            resolveOld = resolve
          })
        : Promise.resolve({
            data: [{ id: 'new', roomId: 'b', message: 'new room', createdAt: 2 }],
          }),
    )
    const { result, rerender, unmount } = renderHook(
      ({ room }) => useConversation(room, 'me', false),
      { initialProps: { room: 'a' } },
    )
    rerender({ room: 'b' })
    await waitFor(() => expect(result.current.messages).toHaveLength(1))
    await act(async () =>
      resolveOld({ data: [{ id: 'old', roomId: 'a', message: 'old room' }] }),
    )
    expect(result.current.messages[0].id).toBe('new')
    expect(sockets[0].emit).toHaveBeenCalledWith('leave_room', { roomId: 'a' })
    unmount()
    expect(sockets[1].disconnect).toHaveBeenCalled()
  })
  it('retries a failed history page without skipping it', async () => {
    let failPage = true
    api.getChatMessages.mockImplementation(async (_room, page) => {
      if (page === 0)
        return { data: Array.from({ length: 20 }, (_, i) => ({ id: String(i), createdAt: i })) }
      if (failPage) {
        failPage = false
        throw new Error('failed')
      }
      return { data: [{ id: 'older', createdAt: -1 }] }
    })
    const { result } = renderHook(() => useConversation('a', 'me', false))
    await waitFor(() => expect(result.current.more).toBe(true))
    await act(async () => result.current.loadMore())
    expect(result.current.error).toBe(true)
    await act(async () => result.current.loadMore())
    expect(api.getChatMessages.mock.calls.map((c) => c[1])).toEqual([0, 1, 1])
    expect(result.current.messages[0].id).toBe('older')
  })
  it('never automatically resends after an uncertain delivery', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useConversation('a', 'me', false))
    await act(async () => {})
    act(() => result.current.send('hello'))
    act(() => vi.advanceTimersByTime(12000))
    expect(result.current.uncertain).toBe(true)
    act(() => result.current.send('hello'))
    expect(sockets[0].emit.mock.calls.filter(([event]) => event === 'message')).toHaveLength(1)
  })
  it('merges REST id and socket _id without duplicate messages', () => {
    expect(
      mergeMessages(
        [{ id: '1', createdAt: 2 }],
        [
          { _id: '1', createdAt: 2 },
          { id: '2', createdAt: 1 },
        ],
      ),
    ).toHaveLength(2)
  })
  it('cancels stale search results when the query changes', async () => {
    let finishOld
    const fetch = vi.fn((q) =>
      q === 'old'
        ? new Promise((r) => {
            finishOld = r
          })
        : Promise.resolve({ data: [{ id: 'new' }] }),
    )
    const { result, rerender } = renderHook(({ q }) => useChatList(() => fetch(q), q), {
      initialProps: { q: 'old' },
    })
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('old'))
    rerender({ q: 'new' })
    await waitFor(() => expect(result.current.items[0]?.id).toBe('new'))
    await act(async () => finishOld({ data: [{ id: 'old' }] }))
    expect(result.current.items[0].id).toBe('new')
  })
})

it('uses the design header icons, hides delete in options and searches loaded messages', async () => {
  api.getChatMessages.mockResolvedValue({
    data: [
      { id: 'm1', userId: 'other', message: 'First message' },
      { id: 'm2', userId: 'other', message: 'Second message' },
    ],
  })
  render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
  await screen.findByText('First message')
  expect(screen.queryByRole('button', { name: 'Delete chat' })).not.toBeInTheDocument()
  const search = screen.getByRole('button', { name: 'Search messages' })
  expect(search.querySelector('img')).toHaveAttribute(
    'src',
    '/assets/logo_icons/chat-search.svg',
  )
  fireEvent.click(search)
  fireEvent.change(screen.getByLabelText('Search loaded messages'), {
    target: { value: 'Second' },
  })
  expect(screen.queryByText('First message')).not.toBeInTheDocument()
  expect(screen.getByText('Second message')).toBeInTheDocument()
  const searchField = screen.getByLabelText('Search loaded messages')
  fireEvent.change(searchField, { target: { value: 'qa-no-chat-message-16' } })
  expect(screen.getByText('No matching messages.')).toHaveAttribute('role', 'status')
  expect(screen.queryByText('Second message')).not.toBeInTheDocument()
  fireEvent.change(searchField, { target: { value: '' } })
  expect(screen.queryByText('No matching messages.')).not.toBeInTheDocument()
  expect(screen.getByText('First message')).toBeInTheDocument()
  expect(screen.getByText('Second message')).toBeInTheDocument()
  fireEvent.click(search)
  expect(screen.getByText('First message')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Conversation options' }))
  expect(screen.queryByRole('button', { name: 'Delete chat' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Refresh messages' })).not.toBeInTheDocument()
})

it('adds an emoji to the draft without sending', async () => {
  render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hello ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Choose emoji' }))
  fireEvent.click(await screen.findByRole('button', { name: '😊' }))
  expect(screen.getByLabelText('Message')).toHaveValue('Hello 😊')
  expect(screen.getByLabelText('Message')).toHaveFocus()
  expect(screen.getByRole('button', { name: 'Attach photo' })).toBeEnabled()
  expect(sockets[0].emit.mock.calls.some(([event]) => event === 'message')).toBe(false)
})

it('does not auto-page history while searching loaded messages and restores menu focus', async () => {
  api.getChatMessages.mockResolvedValue({
    data: Array.from({ length: 20 }, (_, i) => ({
      id: `m${i}`,
      userId: 'other',
      message: `Message ${i}`,
    })),
  })
  render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
  await screen.findByText('Message 0')
  fireEvent.click(screen.getByRole('button', { name: 'Search messages' }))
  fireEvent.change(screen.getByLabelText('Search loaded messages'), {
    target: { value: 'Missing' },
  })
  expect(
    document.querySelector('[data-pagination-sentinel="Older messages pagination"]'),
  ).toBeNull()
  const before = api.getChatMessages.mock.calls.length
  await act(async () => {})
  expect(api.getChatMessages).toHaveBeenCalledTimes(before)
  const options = screen.getByRole('button', { name: 'Conversation options' })
  fireEvent.click(options)
  fireEvent.keyDown(options, { key: 'Escape' })
  expect(options).toHaveAttribute('aria-expanded', 'false')
  expect(options).toHaveFocus()
})

it('keeps matching existing conversations searchable without duplicate connection results', async () => {
  api.searchChatUsers.mockResolvedValue({
    data: [{ id: 'other', fname: 'Alice', username: 'alice' }],
  })
  render(<Chat />)
  await screen.findByRole('button', { name: /Alice/ })
  fireEvent.change(screen.getByLabelText('Search chat'), { target: { value: 'Alice' } })
  await waitFor(() => expect(api.searchChatUsers).toHaveBeenCalledWith('Alice', 0))
  await act(async () => {})
  expect(screen.getAllByRole('button', { name: /Alice/ })).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: /Alice/ }))
  expect(api.createChatRoom).not.toHaveBeenCalled()
})

describe('pending message confirmation', () => {
  it.each(['history', 'socket'])(
    'excludes IDs observed through %s before sending',
    async (source) => {
      vi.useFakeTimers()
      const old = {
        id: 'old',
        roomId: 'a',
        userId: 'me',
        message: 'hello',
        createdAt: Date.now(),
      }
      if (source === 'history') api.getChatMessages.mockResolvedValue({ data: [old] })
      const { result } = renderHook(() => useConversation('a', 'me', false))
      await act(async () => {})
      if (source === 'socket') act(() => sockets[0].handlers.message(old))
      act(() => expect(result.current.send('hello')).toBe(true))
      api.getChatMessages.mockResolvedValue({ data: [old] })
      await act(async () => result.current.refresh())
      expect(result.current.pending?.text).toBe('hello')
      act(() => vi.advanceTimersByTime(12000))
      expect(result.current.uncertain).toBe(true)

      const confirmed = { ...old, id: 'new', createdAt: Date.now() }
      api.getChatMessages.mockResolvedValue({ data: [old, confirmed] })
      await act(async () => result.current.refresh())
      expect(result.current.pending).toBeNull()
      expect(result.current.uncertain).toBe(false)
      const { id, ...socketMessage } = confirmed
      act(() => sockets[0].handlers.message({ ...socketMessage, _id: id }))
      expect(result.current.messages).toHaveLength(2)
      expect(
        result.current.messages.filter((message) => (message.id || message._id) === 'new'),
      ).toHaveLength(1)
    },
  )

  it('rejects more than 1200 trimmed characters and accepts the trimmed boundary', async () => {
    const { result } = renderHook(() => useConversation('a', 'me', false))
    await act(async () => {})
    expect(CHAT_MESSAGE_LIMIT).toBe(1200)
    act(() => expect(result.current.send('x'.repeat(CHAT_MESSAGE_LIMIT + 1))).toBe(false))
    expect(result.current.pending).toBeNull()
    expect(sockets[0].emit.mock.calls.filter(([event]) => event === 'message')).toHaveLength(0)
    act(() => expect(result.current.send(`  ${'x'.repeat(1200)}  `)).toBe(true))
    expect(sockets[0].emit).toHaveBeenCalledWith('message', {
      roomId: 'a',
      message: 'x'.repeat(1200),
      attempt: 1,
    })
  })

  it('settles a confirmed request despite clock skew and ignores stale send failures', async () => {
    const { result } = renderHook(() => useConversation('a', 'me', false))
    await act(async () => {})
    act(() => result.current.send('first'))
    const handlers = sockets[0].handlers
    const saved = { id: 'one', roomId: 'a', userId: 'me', message: 'first', createdAt: Date.now() - 60000 }
    act(() => handlers.message(saved, 1))
    expect(result.current.pending).toBeNull()
    act(() => result.current.send('second'))
    act(() => handlers.send_error(1))
    expect(result.current.uncertain).toBe(false)
    expect(result.current.pending.text).toBe('second')
    act(() => handlers.send_error(2))
    expect(result.current.uncertain).toBe(true)
  })

  it('cancels the uncertainty timeout when emit synchronously echoes the message', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useConversation('a', 'me', false))
    await act(async () => {})
    sockets[0].emit.mockImplementation((event, payload) => {
      if (event !== 'message') return
      sockets[0].handlers.message({
        _id: 'echo',
        roomId: 'a',
        userId: 'me',
        message: payload.message,
        createdAt: Date.now(),
      })
    })
    act(() => expect(result.current.send('hello')).toBe(true))
    expect(result.current.pending).toBeNull()
    act(() => vi.advanceTimersByTime(12000))
    expect(result.current.uncertain).toBe(false)
    expect(result.current.messages).toHaveLength(1)
  })
})

it('updates the inbox for a new message without opening a conversation', async () => {
  render(<Chat />)
  await screen.findByText('Hello')
  api.getChatRooms.mockResolvedValue({ data: [{
    id: 'a', user: { id: 'other', fname: 'Alice' },
    lastMessage: 'A new message', unread: true,
  }] })
  act(() => inboxSockets[0].handlers.inbox())
  expect(await screen.findByText('A new message')).toBeVisible()
  expect(screen.getByText('Unread')).toBeVisible()
  expect(sockets).toHaveLength(0)
})

it('updates the header unread count on an inbox event without fetching rooms', async () => {
  useProfile.mockReturnValue({ authToken: 'test-only' })
  const { result } = renderHook(() => {
    const count = useChatUnreadCount()
    const refresh = useRefreshChatUnreadCount()
    useInboxUpdates('test-only', { refresh, refreshOnConnect: true })
    return count
  }, { wrapper: SessionQueryProvider })

  await waitFor(() => expect(api.getChatCount).toHaveBeenCalledTimes(2))
  expect(result.current).toBe(0)
  api.getChatCount.mockResolvedValue({ data: 1 })
  act(() => inboxSockets[0].handlers.inbox())
  await waitFor(() => expect(result.current).toBe(1))
  expect(api.getChatRooms).not.toHaveBeenCalled()

  api.getChatCount.mockResolvedValue({ data: 0 })
  act(() => inboxSockets[0].handlers.inbox())
  await waitFor(() => expect(result.current).toBe(0))
})

it('restores a warm inbox and supersedes an old snapshot after reconnect and a live message', async () => {
  const { rerender } = render(<Chat />)
  await screen.findByText('Hello')
  rerender(<div />)
  rerender(<Chat />)
  expect(screen.getByText('Hello')).toBeVisible()
  expect(api.getChatRooms).toHaveBeenCalledTimes(1)
  let finishOld
  api.getChatRooms.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
  const socket = inboxSockets.at(-1)
  act(() => socket.handlers.connect())
  await waitFor(() => expect(finishOld).toBeTypeOf('function'))
  expect(screen.getByText('Hello')).toBeVisible()

  api.getChatRooms.mockResolvedValueOnce({ data: [{
    id: 'a', user: { id: 'other', fname: 'Alice' }, lastMessage: 'Live preview', unread: true,
  }] })
  act(() => socket.handlers.inbox())
  await screen.findByText('Live preview')
  await act(async () => finishOld({ data: [{
    id: 'a', user: { id: 'other', fname: 'Alice' }, lastMessage: 'Obsolete preview',
  }] }))
  expect(screen.getByText('Live preview')).toBeVisible()
  expect(screen.queryByText('Obsolete preview')).not.toBeInTheDocument()
  expect(api.getChatRooms).toHaveBeenCalledTimes(3)
})

it('reports and blocks the selected chat participant through confirmation dialogs', async () => {
  api.reportUser.mockResolvedValue({})
  api.blockUser.mockResolvedValue({})
  render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
  const menu = screen.getByRole('button', { name: 'Conversation options' })
  fireEvent.click(menu)
  fireEvent.click(screen.getByRole('button', { name: 'Report', exact: true }))
  const report = screen.getByRole('dialog', { name: 'Report User' })
  expect(api.reportUser).not.toHaveBeenCalled()
  expect(screen.queryByRole('textbox', { name: 'Report description' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Report', exact: true })).toBeDisabled()
  fireEvent.click(screen.getByRole('radio', { name: 'Other', exact: true }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Report description' }), {
    target: { value: 'Unwanted messages' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Report', exact: true }))
  await waitFor(() => expect(report).not.toBeInTheDocument())
  expect(api.reportUser).toHaveBeenCalledExactlyOnceWith('other', 'Unwanted messages')

  fireEvent.click(menu)
  fireEvent.click(screen.getByRole('button', { name: 'Block', exact: true }))
  expect(screen.getByRole('dialog', { name: 'Block Alice' })).toBeVisible()
  expect(api.blockUser).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Block', exact: true }))
  expect(await screen.findByText('You Blocked this User')).toBeVisible()
  expect(api.blockUser).toHaveBeenCalledExactlyOnceWith('other', true)
  expect(screen.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument()
})

describe('room list focus refresh', () => {
  it('loads once despite startup focus and refreshes once on return to the tab', async () => {
    vi.useFakeTimers()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const fetchRooms = vi.fn().mockResolvedValue({ data: [{ id: 'a' }] })
    const { result, unmount } = renderHook(() => useChatList(fetchRooms, 'session', false))
    try {
      act(() => window.dispatchEvent(new Event('focus')))
      await act(async () => vi.advanceTimersByTime(250))
      await act(async () => {
        window.dispatchEvent(new Event('focus'))
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(fetchRooms).toHaveBeenCalledTimes(1)

      visibility.mockReturnValue('hidden')
      act(() => document.dispatchEvent(new Event('visibilitychange')))
      expect(fetchRooms).toHaveBeenCalledTimes(1)

      fetchRooms.mockResolvedValueOnce({ data: [{ id: 'updated' }] })
      visibility.mockReturnValue('visible')
      await act(async () => document.dispatchEvent(new Event('visibilitychange')))
      act(() => window.dispatchEvent(new Event('focus')))
      expect(fetchRooms).toHaveBeenCalledTimes(2)
      expect(result.current.items).toEqual([{ id: 'updated' }])
      unmount()
    } finally {
      visibility.mockRestore()
    }
  })

  it('does not refresh paginated search on focus or visibility changes', async () => {
    vi.useFakeTimers()
    const fetchSearch = vi.fn().mockResolvedValue({ data: [{ id: 'match' }] })
    renderHook(() => useChatList(fetchSearch, 'query', true))
    await act(async () => vi.advanceTimersByTime(250))
    expect(fetchSearch).toHaveBeenCalledTimes(1)
    act(() => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(fetchSearch).toHaveBeenCalledTimes(1)
  })
})

describe('photo attachments', () => {
  const url = 'https://socialknkt-dev-buck.s3-accelerate.amazonaws.com/0123456789abcdef0123456789abcdef.jpg'
  async function selectPhoto() {
    render(<Chat />)
    fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
    const file = new File(['photo'], 'picture.jpg', { type: 'image/jpeg' })
    fireEvent.change(screen.getByLabelText('Choose photo file'), { target: { files: [file] } })
    return file
  }
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:selected')
    URL.revokeObjectURL = vi.fn()
  })

  it('previews locally and retries a failed upload, sending only the durable URL once', async () => {
    api.uploadFile.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(url)
    const file = await selectPhoto()
    expect(screen.getByAltText('Selected photo')).toBeVisible()
    expect(api.uploadFile).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await screen.findByAltText('Shared photo')
    expect(api.uploadFile).toHaveBeenCalledWith(file, 'jpg')
    expect(sockets[0].emit.mock.calls.filter(([name]) => name === 'message')).toEqual([
      ['message', expect.objectContaining({ message: url, roomId: 'a' })],
    ])
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:selected')
  })

  it('uses the composer arrow, shows sending during upload and delivery, and preserves the text draft', async () => {
    let finishUpload
    api.uploadFile.mockReturnValue(new Promise(resolve => { finishUpload = resolve }))
    render(<Chat />)
    fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'My draft' } })
    const file = new File(['photo'], 'chat.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('Choose photo file'), { target: { files: [file] } })
    const arrow = screen.getByRole('button', { name: 'Send message' })
    expect(screen.getByLabelText('Message')).toHaveValue('My draft')
    expect(screen.getByLabelText('Message')).toBeEnabled()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Updated draft' } })
    expect(arrow.closest('form')).toContainElement(screen.getByAltText('Selected photo'))
    expect(screen.queryByRole('button', { name: 'Send photo' })).toBeNull()
    fireEvent.click(arrow)
    fireEvent.click(arrow)
    expect(screen.getByLabelText('Messages')).toContainElement(screen.getByAltText('Outgoing photo'))
    expect(screen.getByText('Sending…')).toBeVisible()
    expect(api.uploadFile).toHaveBeenCalledTimes(1)
    await act(async () => finishUpload(url))
    expect(screen.getByText('Sending…')).toBeVisible()
    const saved = { id: 'photo-id', userId: 'me', roomId: 'a', message: url, createdAt: Date.now() }
    act(() => { sockets[0].handlers.message(saved); sockets[0].handlers.message(saved) })
    expect(screen.getAllByAltText('Shared photo')).toHaveLength(1)
    expect(screen.queryByText('Sending…')).toBeNull()
    expect(screen.getByLabelText('Message')).toHaveValue('Updated draft')
  })

  it('discards a selection without uploading and never sends after leaving a room mid-upload', async () => {
    let finish
    api.uploadFile.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const file = await selectPhoto()
    const field = screen.getByLabelText('Message')
    fireEvent.change(field, { target: { value: 'Keep this draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove selected photo' }))
    expect(screen.queryByAltText('Selected photo')).toBeNull()
    expect(field).toHaveValue('Keep this draft')
    expect(field).toHaveFocus()
    expect(api.uploadFile).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Choose photo file'), { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to conversations' }))
    await act(async () => finish(url))
    expect(sockets[0].emit.mock.calls.some(([name]) => name === 'message')).toBe(false)
  })

  it('retries with a fresh upload after the signer returns an unsupported location', async () => {
    api.uploadFile.mockResolvedValueOnce('https://example.org/image.jpg').mockResolvedValueOnce(url)
    await selectPhoto()
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('upload location')
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await screen.findByAltText('Shared photo')
    expect(api.uploadFile).toHaveBeenCalledTimes(2)
  })

  it('stops the pending indicator on block and ignores an old upload during a later send', async () => {
    const chat = { connected: true, pending: null, send: vi.fn(() => true) }
    const { result, rerender } = renderHook(blocked => usePhotoDraft(chat, blocked), { initialProps: false })
    const uploads = []
    api.uploadFile.mockImplementation(() => new Promise(resolve => uploads.push(resolve)))
    act(() => result.current.select(new File(['photo'], 'chat.png', { type: 'image/png' })))
    act(() => { void result.current.send() })
    rerender(true)
    expect(result.current.sending).toBe(false)
    rerender(false)
    act(() => { void result.current.send() })
    await act(async () => uploads[0](url))
    expect(result.current.sending).toBe(true)
    expect(chat.send).not.toHaveBeenCalled()
    await act(async () => uploads[1](url))
    expect(chat.send).toHaveBeenCalledExactlyOnceWith(url)
  })

  it('renders a photo from history and leaves external image URLs as plain text', async () => {
    const external = 'https://example.com/external.jpg'
    api.getChatMessages.mockResolvedValue({ data: [
      { id: '1', userId: 'other', message: url }, { id: '2', userId: 'me', message: external },
    ] })
    render(<Chat />)
    fireEvent.click(await screen.findByRole('button', { name: /Alice/ }))
    expect(await screen.findByAltText('Shared photo')).toHaveAttribute('src', url)
    expect(screen.getByText(external)).toBeVisible()
    expect(screen.getAllByRole('link', { name: 'Open shared photo' })).toHaveLength(1)
  })
})


it('saves favorites to the backend and restores the saved state after remount', async () => {
  const alice = { id: 'a', user: { id: 'other', fname: 'Alice' } }
  const bob = { id: 'b', user: { id: 'second', fname: 'Bob' } }
  api.getChatRooms.mockResolvedValue({ data: [alice, bob] })
  api.setChatFavorite.mockImplementation(async (roomId, isFavorite) => {
    api.getChatRooms.mockResolvedValue({ data: [alice, { ...bob, isFavorite }] })
    return { data: { roomId, isFavorite } }
  })
  const first = render(<Chat />)
  const star = () => screen.getByRole('button', { name: 'Favorite chat' })
  const firstRoom = () => document.querySelector('.chat-rooms .chat-room')
  fireEvent.click(await screen.findByRole('button', { name: /^Bob/ }))
  fireEvent.click(star())
  await waitFor(() => expect(firstRoom()).toHaveTextContent('Bob'))
  expect(api.setChatFavorite).toHaveBeenCalledWith('b', true)
  first.unmount()
  render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /^Bob/ }))
  expect(star()).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(star())
  await waitFor(() => expect(firstRoom()).toHaveTextContent('Alice'))
  expect(api.setChatFavorite).toHaveBeenLastCalledWith('b', false)
})

it('shows the new star immediately and rolls it back when saving fails', async () => {
  let rejectFavorite
  api.setChatFavorite.mockReturnValue(new Promise((_resolve, reject) => { rejectFavorite = reject }))
  render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /^Alice/ }))
  const star = screen.getByRole('button', { name: 'Favorite chat' })
  fireEvent.click(star)
  expect(star).toHaveAttribute('aria-pressed', 'true')
  await act(async () => rejectFavorite(new Error('Offline')))
  expect(star).toHaveAttribute('aria-pressed', 'false')
  expect(star).toBeEnabled()
})

it('updates outgoing receipts using the peer position and ignores older receipt data', async () => {
  const room = { id: 'a', user: { id: 'other', fname: 'Alice' } }
  const first = { id: 'aa', userId: 'me', roomId: 'a', createdAt: 100, message: 'First outgoing' }
  const second = { ...first, id: 'bb', message: 'Second outgoing' }
  api.getChatMessages.mockResolvedValue({ data: [second, first] })
  api.getChatRooms.mockResolvedValue({ data: [room] })
  render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /^Alice/ }))
  expect(await screen.findAllByText('Sent')).toHaveLength(2)
  // Keep the room response stale to ensure the socket event itself updates the message.
  act(() => inboxSockets[0].handlers.read({
    roomId: 'a', readerUserId: 'other', lastReadMessageId: 'aa',
  }))
  expect(screen.getByText('Read')).toBeVisible()
  expect(screen.getAllByText('Sent')).toHaveLength(1)
  api.getChatRooms.mockResolvedValue({ data: [room] })
  const calls = api.getChatRooms.mock.calls.length
  act(() => inboxSockets[0].handlers.read({ roomId: 'a', readerUserId: 'other', lastReadMessageId: 'older' }))
  await waitFor(() => expect(api.getChatRooms.mock.calls.length).toBeGreaterThan(calls))
  expect(screen.getByText('Read')).toBeVisible()
})


it('keeps an early chat selection open when the signed-in profile finishes loading', async () => {
  useProfile.mockReturnValue({ profile: null, authToken: 'session-a' })
  const { rerender } = render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /^Alice/ }))
  expect(screen.getByRole('region', { name: 'Conversation with Alice' })).toBeVisible()

  useProfile.mockReturnValue({ profile: { id: 'me' }, authToken: 'session-a' })
  rerender(<Chat />)
  expect(screen.getByRole('region', { name: 'Conversation with Alice' })).toBeVisible()

  useProfile.mockReturnValue({ profile: null, authToken: 'session-b' })
  rerender(<Chat />)
  expect(screen.queryByRole('region', { name: 'Conversation with Alice' })).not.toBeInTheDocument()
})


it('recovers a multi-page disconnect gap without committing an interrupted checkpoint', async () => {
  const message = (index) => ({
    id: String(index), roomId: 'a', userId: 'other', createdAt: index, message: String(index),
  })
  api.getChatMessages.mockResolvedValue({ data: [message(1)] })
  const { result } = renderHook(() => useConversation('a', 'me', false))
  await waitFor(() => expect(result.current.loading).toBe(false))
  let finishInterrupted
  api.getChatMessages.mockImplementation(async (_roomId, _page, _limit, cursor) => {
    if (cursor === '77' && !finishInterrupted) {
      return new Promise(resolve => { finishInterrupted = resolve })
    }
    const newest = cursor ? Number(cursor) - 1 : 126
    return { data: Array.from({ length: Math.min(newest, 50) }, (_, offset) => message(newest - offset)) }
  })
  act(() => { sockets[0].handlers.disconnect(); sockets[0].handlers.connect() })
  await waitFor(() => expect(finishInterrupted).toBeTypeOf('function'))
  expect(result.current.messages).toHaveLength(1)
  act(() => { sockets[0].handlers.disconnect(); sockets[0].handlers.connect() })
  await act(async () => finishInterrupted({ data: [message(76)] }))
  await waitFor(() => expect(result.current.messages).toHaveLength(126))
  expect(result.current.messages.map(({ createdAt }) => createdAt)).toEqual(
    Array.from({ length: 126 }, (_, index) => index + 1),
  )
  expect(api.getChatMessages.mock.calls.filter(([, , limit, cursor]) => limit === 50 && !cursor)).toHaveLength(2)
})

it('shows a favorite confirmed while the inbox was closed without reloading rooms', async () => {
  let finish
  api.setChatFavorite.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { rerender } = render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /^Alice/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Favorite chat' }))
  rerender(<div />)
  await act(async () => finish({ data: { isFavorite: true } }))
  rerender(<Chat />)
  fireEvent.click(screen.getByRole('button', { name: /^Alice/ }))
  expect(screen.getByRole('button', { name: 'Favorite chat' })).toHaveAttribute('aria-pressed', 'true')
  expect(api.getChatRooms).toHaveBeenCalledTimes(1)
})

it('finishes a queued unfavorite after leaving the inbox in the same session', async () => {
  let finish
  api.setChatFavorite
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ data: { isFavorite: false } })
  const { unmount } = render(<Chat />)
  fireEvent.click(await screen.findByRole('button', { name: /^Alice/ }))
  const star = screen.getByRole('button', { name: 'Favorite chat' })
  fireEvent.click(star)
  fireEvent.click(star)
  unmount()
  await act(async () => finish({ data: { isFavorite: true } }))
  expect(api.setChatFavorite.mock.calls).toEqual([['a', true], ['a', false]])
})

it('retries a failed read on visibility change and stops after acknowledgement', async () => {
  api.getChatMessages.mockResolvedValue({
    data: [{ id: 'peer-message', roomId: 'a', userId: 'other', createdAt: 1 }],
  })
  renderHook(() => useConversation('a', 'me', false))
  await waitFor(() => expect(sockets[0].emit).toHaveBeenCalledWith(
    'read_room', { roomId: 'a', userId: 'me', messageId: 'peer-message' },
  ))
  act(() => {
    sockets[0].handlers.read_result('peer-message', false)
    document.dispatchEvent(new Event('visibilitychange'))
    sockets[0].handlers.read_result('peer-message', true)
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(sockets[0].emit.mock.calls.filter(([event]) => event === 'read_room')).toHaveLength(2)
})

it('retries a failed reconnect from the newest history page', async () => {
  const saved = { id: 'saved', roomId: 'a', userId: 'other', createdAt: 1 }
  api.getChatMessages.mockResolvedValue({ data: [saved] })
  const { result } = renderHook(() => useConversation('a', 'me', false))
  await waitFor(() => expect(result.current.messages).toHaveLength(1))
  api.getChatMessages.mockRejectedValueOnce(new Error('Network failure'))
  act(() => { sockets[0].handlers.disconnect(); sockets[0].handlers.connect() })
  await waitFor(() => expect(result.current.error).toBe(true))
  await act(async () => result.current.loadMore())
  expect(api.getChatMessages).toHaveBeenLastCalledWith('a', 0, 50, undefined)
  expect(result.current.error).toBe(false)
})

it('keeps one favorite queue when leaving and returning during a pending save', async () => {
  let finish
  api.setChatFavorite.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { rerender } = render(<Chat />)
  const open = async () => fireEvent.click(await screen.findByRole('button', { name: /^Alice/ }))
  const star = () => screen.getByRole('button', { name: 'Favorite chat' })
  await open()
  fireEvent.click(star())
  fireEvent.click(star())
  rerender(<div />)
  rerender(<Chat />)
  await open()
  expect(star()).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(star())
  expect(star()).toHaveAttribute('aria-pressed', 'true')
  api.getChatRooms.mockResolvedValue({ data: [
    { id: 'a', user: { id: 'other', fname: 'Alice' }, isFavorite: true },
  ] })
  await act(async () => finish({ data: { isFavorite: true } }))
  expect(api.setChatFavorite.mock.calls).toEqual([['a', true]])
  await waitFor(() => expect(star()).toHaveAttribute('aria-pressed', 'true'))
})
