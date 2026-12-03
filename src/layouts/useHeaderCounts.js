import { useContext, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getConnectionCount, getNotificationCount } from '../action/action'
import { useProfile } from '../context/ProfileContext'
import { SessionQuerySignal } from '../context/sessionQuerySignal'
import { readAuth } from '../utils/helper'

const freshnessMs = 15_000
const countKey = ['header-counts']
const notificationKey = [...countKey, 'notifications']
const connectionsKey = [...countKey, 'connections']

function useCount(key, getCount, authToken, signal) {
  return useQuery({
    queryKey: key,
    queryFn: async () => {
      if (authToken !== readAuth()?.token) throw new Error('User session changed')
      const response = await getCount(signal)
      return Number(response.data) || 0
    },
    enabled: Boolean(authToken),
    staleTime: freshnessMs,
    retry: false,
  }).data
}

export function useHeaderCounts() {
  const { authToken } = useProfile()
  const client = useQueryClient()
  const signal = useContext(SessionQuerySignal)
  const connections = useCount(connectionsKey, getConnectionCount, authToken, signal)
  const notifications = useCount(notificationKey, getNotificationCount, authToken, signal)

  useEffect(() => {
    if (!authToken) return

    const refresh = () => {
      void client.refetchQueries({
        queryKey: countKey,
        type: 'active',
        predicate: query => query.isStaleByTime(freshnessMs),
      }, { cancelRefetch: false })
    }
    const connectionsChanged = async () => {
      await client.cancelQueries({ queryKey: countKey })
      if (authToken === readAuth()?.token) void client.invalidateQueries({ queryKey: countKey })
    }
    const notificationsRead = (event) => {
      if (event.detail?.token !== authToken || authToken !== readAuth()?.token) return
      // Ignore count responses that started before the notifications were read.
      void client.cancelQueries({ queryKey: notificationKey, exact: true })
      client.setQueryData(notificationKey, 0)
    }

    window.addEventListener('focus', refresh)
    window.addEventListener('connections-change', connectionsChanged)
    window.addEventListener('notifications-read', notificationsRead)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('connections-change', connectionsChanged)
      window.removeEventListener('notifications-read', notificationsRead)
    }
  }, [authToken, client])

  return { connections, notifications }
}
