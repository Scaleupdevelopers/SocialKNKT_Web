import io from 'socket.io-client-sails'
import { sendChatMessage } from '../../action/action'
import { readAuth } from '../../utils/helper'

// Translate the conversation hook's commands to the web backend's Sails contract.
export function createChatSocket(url, options) {
  const { roomId, ...socketOptions } = options
  const token = readAuth()?.token
  const socket = io(url, { ...socketOptions, query: {
    __sails_io_sdk_version: '1.2.1', __sails_io_sdk_platform: 'browser',
    __sails_io_sdk_language: 'javascript',
  } })
  const handlers = new Map()
  let active = true
  let ready = false
  let latestId
  const current = () => active && readAuth()?.token === token
  const deliver = (event, ...args) => { if (current()) handlers.get(event)?.(...args) }
  function request(method, path, data = {}) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Chat request timed out')), 10000)
      socket.emit(method, {
        method, url: '/api/v1/user/chat/' + path, data,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      }, response => {
        clearTimeout(timeout)
        if (response?.statusCode >= 200 && response.statusCode < 300 && response.body?.status === true) resolve(response.body)
        else reject(new Error(response?.body?.message || 'Unable to connect to chat'))
      })
    })
  }
  socket.on('connect', async () => {
    try {
      await request('post', 'inbox/subscription')
      if (roomId) await request('post', 'room/subscription', { roomId })
      if (!current() || !socket.connected) return
      ready = true
      deliver('connect')
    } catch { ready = false; deliver('connect_error') }
  })
  socket.on('disconnect', () => { ready = false; deliver('disconnect') })
  socket.on('connect_error', () => { ready = false; deliver('connect_error') })
  socket.on('chat:message', message => {
    if (message.roomId === roomId) latestId = message.id || message._id
    deliver('message', message)
  })
  socket.on('chat:read', receipt => deliver('read', receipt))
  socket.on('chat:inbox', () => deliver('inbox'))
  return {
    get connected() { return ready && socket.connected && current() },
    on(event, callback) { handlers.set(event, callback) },
    connect() {
      if (socket.connected && !ready) { socket.disconnect(); socket.connect() }
      else socket.connect()
    },
    emit(event, data) {
      if (!current()) return
      if (event === 'message') {
        sendChatMessage(roomId, data.message).then(response => deliver('message', response.data, data.attempt))
          .catch(() => deliver('send_error', data.attempt))
      } else if (event === 'read_room') {
        const messageId = data.messageId || latestId
        if (messageId && ready) {
          request('post', 'room/read', { roomId, messageId }).then(
            () => deliver('read_result', messageId, true),
            () => deliver('read_result', messageId, false),
          )
        }
      } else if (event === 'leave_room' && ready) {
        request('delete', 'room/subscription', { roomId }).catch(() => {})
      }
    },
    removeAllListeners() { handlers.clear() },
    disconnect() { active = false; ready = false; socket.removeAllListeners(); socket.disconnect() },
  }
}
