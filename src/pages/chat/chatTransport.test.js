import { beforeEach, expect, it, vi } from 'vitest'
import { createChatSocket } from './chatTransport'
import io from 'socket.io-client-sails'
import { sendChatMessage } from '../../action/action'
vi.mock('socket.io-client-sails', () => ({ default: vi.fn() }))
vi.mock('../../action/action', () => ({ sendChatMessage: vi.fn() }))
let handlers, raw
beforeEach(() => {
  vi.clearAllMocks()
  localStorage.setItem('socialknkt_auth', JSON.stringify({ token: 'test' }))
  handlers = {}
  raw = { connected: true, on: vi.fn((event, cb) => { handlers[event] = cb }),
    emit: vi.fn((method, data, ack) => ack({ statusCode: 200, body: { status: true } })),
    connect: vi.fn(), disconnect: vi.fn(), removeAllListeners: vi.fn() }
  io.mockReturnValue(raw)
})
it('authenticates subscriptions before readiness and uses the web message/read events', async () => {
  const chat = createChatSocket('https://chat.test', { roomId: 'room', autoConnect: false })
  const ready = vi.fn(), message = vi.fn(), inbox = vi.fn()
  chat.on('connect', ready); chat.on('message', message); chat.on('inbox', inbox)
  expect(chat.connected).toBe(false)
  await handlers.connect()
  expect(ready).toHaveBeenCalledOnce()
  expect(raw.emit.mock.calls.map(call => call[1].url)).toEqual([
    '/api/v1/user/chat/inbox/subscription', '/api/v1/user/chat/room/subscription',
  ])
  expect(raw.emit.mock.calls[0][1].headers.Authorization).toBe('Bearer test')
  const saved = { id: 'message', roomId: 'room', message: 'hello' }
  sendChatMessage.mockResolvedValue({ data: saved })
  chat.emit('message', { message: 'hello', attempt: 1 })
  await vi.waitFor(() => expect(message).toHaveBeenCalledWith(saved, 1))
  expect(sendChatMessage).toHaveBeenCalledExactlyOnceWith('room', 'hello')
  handlers['chat:message'](saved)
  chat.emit('read_room', {})
  expect(raw.emit).toHaveBeenLastCalledWith('post', expect.objectContaining({
    url: '/api/v1/user/chat/room/read', data: { roomId: 'room', messageId: 'message' },
  }), expect.any(Function))
  handlers['chat:inbox']({ roomId: 'room' }); expect(inbox).toHaveBeenCalledOnce()
  chat.emit('leave_room', {})
  expect(raw.emit).toHaveBeenLastCalledWith('delete', expect.objectContaining({ url: '/api/v1/user/chat/room/subscription' }), expect.any(Function))
  chat.disconnect()
  expect(chat.connected).toBe(false)
})
it('does not become ready when subscription authorization fails', async () => {
  raw.emit.mockImplementation((method, data, ack) => ack({ statusCode: 403, body: { status: false } }))
  const chat = createChatSocket('https://chat.test', { roomId: 'room' })
  const error = vi.fn(); chat.on('connect_error', error)
  await handlers.connect()
  expect(chat.connected).toBe(false); expect(error).toHaveBeenCalledOnce()
})
it('ignores send completion after logout or disposal', async () => {
  let finish
  sendChatMessage.mockReturnValue(new Promise(resolve => { finish = resolve }))
  const chat = createChatSocket('https://chat.test', { roomId: 'room' })
  const message = vi.fn(); chat.on('message', message)
  await handlers.connect(); chat.emit('message', { message: 'hello', attempt: 1 })
  chat.disconnect(); finish({ data: { id: 'message' } })
  await Promise.resolve(); expect(message).not.toHaveBeenCalled()
})

it('receives inbox updates without subscribing to a conversation', async () => {
  const chat = createChatSocket('https://chat.test', { autoConnect: false })
  const inbox = vi.fn()
  const read = vi.fn()
  chat.on('inbox', inbox)
  chat.on('read', read)
  await handlers.connect()
  expect(chat.connected).toBe(true)
  expect(raw.emit.mock.calls.map(([, request]) => request.url)).toEqual([
    '/api/v1/user/chat/inbox/subscription',
  ])
  handlers['chat:inbox']({ roomId: 'room' })
  expect(inbox).toHaveBeenCalledOnce()
  const receipt = { roomId: 'room', readerUserId: 'peer', lastReadMessageId: 'message' }
  handlers['chat:read'](receipt)
  expect(read).toHaveBeenCalledExactlyOnceWith(receipt)
  chat.disconnect()
})
