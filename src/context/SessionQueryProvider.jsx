import { latestQuestionsKey } from '../utils/knktQueries'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { SessionQuerySignal } from './sessionQuerySignal'

export function SessionQueryProvider({ children }) {
  const [{ client, controller }] = useState(() => ({
    client: new QueryClient(),
    controller: new AbortController(),
  }))
  const lifecycle = useRef({ generation: 0 })

  useEffect(() => {
    const resetFeedAccess = (event) => {
      if (event.type === 'feed-access-change') void client.resetQueries({ queryKey: latestQuestionsKey })
      void client.resetQueries({ queryKey: ['feed'] })
      void client.resetQueries({ queryKey: ['post-detail'] })
      void client.resetQueries({ queryKey: ['profile-access'] })
      void client.resetQueries({ queryKey: ['profile-content'] })
      void client.resetQueries({ queryKey: ['search'] })
      void client.resetQueries({ queryKey: ['knkt-threads'] })
      void client.resetQueries({ queryKey: ['knkt-thread'] })
      void client.resetQueries({ queryKey: ['notifications-panel'] })
      void client.resetQueries({ queryKey: ['connection-requests-panel'] })
      void client.resetQueries({ queryKey: ['chat-inbox'] })
    }
    window.addEventListener('connections-change', resetFeedAccess)
    window.addEventListener('feed-access-change', resetFeedAccess)
    const lifetime = lifecycle.current
    const generation = ++lifetime.generation
    return () => {
      window.removeEventListener('connections-change', resetFeedAccess)
      window.removeEventListener('feed-access-change', resetFeedAccess)
      queueMicrotask(() => {
        // StrictMode replays effects without ending the authenticated session.
        if (lifetime.generation !== generation) return
        controller.abort()
        client.clear()
      })
    }
  }, [client, controller])

  return (
    <QueryClientProvider client={client}>
      <SessionQuerySignal.Provider value={controller.signal}>
        {children}
      </SessionQuerySignal.Provider>
    </QueryClientProvider>
  )
}
