import { useCallback, useEffect, useRef, useState } from 'react'
import { createChatSocket } from './chatTransport'
import { getChatMessages } from '../../action/action'
import { readAuth } from '../../utils/helper'
import { compareMessages, itemId, mergeMessages } from './chatModel'

export const CHAT_MESSAGE_LIMIT = 1200

function confirmsSend(message, sent, userId) {
  const id = itemId(message)
  return Boolean(
    id &&
      !sent.observedIds.has(id) &&
      message.userId === userId &&
      message.message === sent.text &&
      Number(message.createdAt) >= sent.startedAt,
  )
}

const RECOVERY_LIMIT = 50

async function recoverHistory(roomId, checkpoint, isCurrent) {
  let cursor
  let recovered = []
  while (isCurrent()) {
    const { data: batch = [] } = await getChatMessages(roomId, 0, RECOVERY_LIMIT, cursor)
    if (!isCurrent()) return null
    recovered = recovered.concat(batch)
    const oldest = batch.at(-1)
    if (batch.length < RECOVERY_LIMIT || (checkpoint && compareMessages(oldest, checkpoint) <= 0)) {
      return recovered
    }
    const next = itemId(oldest)
    if (!next || next === cursor) throw new Error('History cursor did not advance')
    cursor = next
  }
  return null
}

export function useConversation(roomId, userId, blocked, onRoomsChanged) {
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [more, setMore] = useState(false)
  const [connected, setConnected] = useState(false)
  const [pending, setPending] = useState(null)
  const [uncertain, setUncertain] = useState(false)
  const channel = useRef(null)
  const checkpoint = useRef(undefined)
  const recoveryNeeded = useRef(false)
  const connectionEpoch = useRef(0)
  const latestVisible = useRef(null)
  const oldestLoaded = useRef(null)
  const useHistoryCursor = useRef(false)
  const lastReadConfirmed = useRef('')
  const readPending = useRef('')
  const version = useRef(0)
  const page = useRef(-1)
  const busy = useRef(false)
  const refreshQueued = useRef(false)
  const pendingRef = useRef(null)
  const nextAttempt = useRef(0)
  const observedIds = useRef(new Set())
  const timer = useRef(null)
  const roomsTimer = useRef(null)
  const roomsChanged = useRef(onRoomsChanged)
  useEffect(() => {
    roomsChanged.current = onRoomsChanged
  }, [onRoomsChanged])
  // Coalesce history/read/message activity on this socket into one room-list read.
  const notifyRooms = useCallback(() => {
    clearTimeout(roomsTimer.current)
    roomsTimer.current = setTimeout(() => roomsChanged.current?.(), 300)
  }, [])

  const reconcile = useCallback(
    (incoming, confirmedAttempt) => {
      const sent = pendingRef.current
      incoming.forEach((message) => observedIds.current.add(itemId(message)))
      if (!sent) return
      const found = confirmedAttempt === undefined
        ? incoming.some(message => confirmsSend(message, sent, userId))
        : confirmedAttempt === sent.attempt
      if (found) {
        clearTimeout(timer.current)
        pendingRef.current = null
        setPending(null)
        setUncertain(false)
      }
    },
    [userId],
  )
  const markRead = useCallback(() => {
    const messageId = itemId(latestVisible.current)
    if (!userId || !messageId || messageId === lastReadConfirmed.current ||
      messageId === readPending.current ||
      document.visibilityState !== 'visible' || !channel.current?.connected) return
    readPending.current = messageId
    channel.current.emit('read_room', { roomId, userId, messageId })
  }, [roomId, userId])

  useEffect(() => {
    latestVisible.current = messages.at(-1) || null
    if (connected) markRead()
  }, [messages, connected, markRead])

  const readPage = useCallback(
    async (next, current) => {
      const recovering = next === 0 && recoveryNeeded.current && checkpoint.current !== undefined
      const epoch = connectionEpoch.current
      const isCurrent = () => current === version.current && epoch === connectionEpoch.current
      const cursor = next > 0 && useHistoryCursor.current ? itemId(oldestLoaded.current) : null
      const incoming = recovering
        ? await recoverHistory(roomId, checkpoint.current, isCurrent)
        : (await (cursor ? getChatMessages(roomId, 0, 20, cursor) : getChatMessages(roomId, next))).data || []
      if (!incoming || current !== version.current || (recovering && !isCurrent())) return

      const sorted = mergeMessages([], incoming)
      const oldest = sorted[0]
      if (oldest && (!oldestLoaded.current || compareMessages(oldest, oldestLoaded.current) < 0)) {
        oldestLoaded.current = oldest
      }
      if (recovering) useHistoryCursor.current = true
      setMessages((items) => mergeMessages(items, incoming))
      if (!recovering) {
        page.current = next
        setMore(incoming.length >= 20)
      }
      if (next === 0 && isCurrent()) {
        checkpoint.current = sorted.at(-1) || checkpoint.current || null
        recoveryNeeded.current = false
      }
      reconcile(incoming)
      notifyRooms()
    },
    [roomId, reconcile, notifyRooms],
  )
  const load = useCallback(
    async function loadHistory(reset) {
      if (!roomId) return
      if (busy.current) {
        // Reconnect/manual refresh must run after the in-flight page, even if it fails.
        refreshQueued.current ||= Boolean(reset)
        return
      }
      refreshQueued.current = false
      const current = version.current
      const next = reset ? 0 : page.current + 1
      busy.current = true
      setLoading(true)
      setError(false)
      try {
        await readPage(next, current)
      } catch {
        if (current === version.current) setError(true)
      } finally {
        if (current === version.current) {
          busy.current = false
          if (refreshQueued.current) await loadHistory(true)
          else setLoading(false)
        }
      }
    },
    [roomId, readPage],
  )
  useEffect(() => {
    version.current++
    page.current = -1
    checkpoint.current = undefined
    recoveryNeeded.current = false
    latestVisible.current = null
    oldestLoaded.current = null
    useHistoryCursor.current = false
    lastReadConfirmed.current = ''
    readPending.current = ''
    busy.current = false
    refreshQueued.current = false
    pendingRef.current = null
    observedIds.current = new Set()
    setPending(null)
    setUncertain(false)
    setMessages([])
    setConnected(false)
    setLoading(true)
    const token = readAuth()?.token
    const url = import.meta.env.VITE_SOCKET_URL
    if (!url || !token || !roomId) {
      load(true)
      return () => {
        version.current++
        clearTimeout(roomsTimer.current)
      }
    }
    const socket = createChatSocket(url, {
      roomId,
      transports: ['websocket'],
      query: { token },
      autoConnect: false,
      reconnectionAttempts: 5,
    })
    channel.current = socket
    socket.on('connect', () => {
      setConnected(true)
      socket.emit('join_room', { roomId })
      load(true)
    })
    socket.on('send_error', attempt => {
      if (pendingRef.current?.attempt === attempt && pendingRef.current) setUncertain(true)
    })
    socket.on('read_result', (messageId, success) => {
      if (readPending.current !== messageId) return
      readPending.current = ''
      if (success) {
        lastReadConfirmed.current = messageId
        notifyRooms()
      }
    })
    socket.on('disconnect', () => {
      connectionEpoch.current++
      recoveryNeeded.current = true
      lastReadConfirmed.current = ''
      readPending.current = ''
      setConnected(false)
    })
    socket.on('connect_error', () => {
      setConnected(false)
      if (page.current < 0 && !busy.current) load(true)
    })
    socket.on('message', (message, confirmedAttempt) => {
      // If this server also delivers another room's event, refresh its preview too.
      if (message?.roomId) notifyRooms()
      if (message?.roomId !== roomId) return
      setMessages((items) => mergeMessages(items, [message]))
      reconcile([message], confirmedAttempt)
    })
    document.addEventListener('visibilitychange', markRead)
    socket.connect()
    return () => {
      version.current++
      clearTimeout(timer.current)
      clearTimeout(roomsTimer.current)
      document.removeEventListener('visibilitychange', markRead)
      socket.emit('leave_room', { roomId })
      socket.removeAllListeners()
      socket.disconnect()
      channel.current = null
    }
  }, [roomId, userId, load, reconcile, notifyRooms, markRead])

  function send(text) {
    const trimmed = text.trim()
    if (!trimmed || trimmed.length > CHAT_MESSAGE_LIMIT) return false
    if (blocked || pendingRef.current || !channel.current?.connected) return false
    const value = {
      attempt: ++nextAttempt.current,
      text: trimmed,
      startedAt: Date.now() - 1000,
      observedIds: new Set(observedIds.current),
    }
    pendingRef.current = value
    setPending(value)
    setUncertain(false)
    timer.current = setTimeout(() => setUncertain(true), 12000)
    channel.current.emit('message', {
      roomId,
      message: value.text,
      attempt: value.attempt,
    })
    return true
  }
  function restoreDraft() {
    const text = pendingRef.current?.text || ''
    clearTimeout(timer.current)
    pendingRef.current = null
    setPending(null)
    setUncertain(false)
    return text
  }
  return {
    messages,
    loading,
    error,
    more,
    connected,
    pending,
    uncertain,
    send,
    restoreDraft,
    loadMore: () => load(recoveryNeeded.current || page.current < 0),
    refresh: () => load(true),
  }
}
