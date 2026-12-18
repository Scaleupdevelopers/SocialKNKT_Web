import { useEffect, useRef } from 'react'
import { readAuth } from '../../utils/helper'
import { createChatSocket } from './chatTransport'

export function HeaderChatUpdates({ session, refresh }) {
  useInboxUpdates(session, { refresh, refreshOnConnect: true })
  return null
}

export function useInboxUpdates(session, { refresh, onRead, refreshOnConnect = false }) {
  const callbacks = useRef({ refresh, onRead })
  useEffect(() => { callbacks.current = { refresh, onRead } }, [refresh, onRead])

  useEffect(() => {
    const url = import.meta.env.VITE_SOCKET_URL
    if (!url || !session || !readAuth()?.token) return
    const socket = createChatSocket(url, {
      transports: ['websocket'],
      autoConnect: false,
      reconnectionAttempts: 5,
    })
    let timer
    let subscribed = false
    function refreshSoon() {
      if (timer !== undefined) return
      timer = setTimeout(() => {
        timer = undefined
        callbacks.current.refresh()
      }, 100)
    }
    socket.on('connect', () => {
      if (subscribed || refreshOnConnect) refreshSoon()
      subscribed = true
    })
    socket.on('inbox', refreshSoon)
    socket.on('read', (receipt) => {
      callbacks.current.onRead?.(receipt)
      refreshSoon()
    })
    socket.connect()
    return () => {
      clearTimeout(timer)
      socket.removeAllListeners()
      socket.disconnect()
    }
  }, [refreshOnConnect, session])
}
