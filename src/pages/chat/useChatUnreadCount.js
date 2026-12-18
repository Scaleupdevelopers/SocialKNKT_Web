import { useCallback, useContext } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getChatCount } from '../../action/action'
import { useProfile } from '../../context/ProfileContext'
import { SessionQuerySignal } from '../../context/sessionQuerySignal'
import { readAuth } from '../../utils/helper'

const countKey = ['chat-unread-count']
const countFilter = { queryKey: countKey, exact: true }

export function useRefreshChatUnreadCount() {
  const client = useQueryClient()
  const signal = useContext(SessionQuerySignal)
  const token = readAuth()?.token
  return useCallback(async () => {
    if (!token || signal?.aborted || token !== readAuth()?.token) return
    await client.cancelQueries(countFilter)
    if (!signal?.aborted && token === readAuth()?.token) void client.invalidateQueries(countFilter)
  }, [client, signal, token])
}

export function useChatUnreadCount() {
  const { authToken } = useProfile()
  const signal = useContext(SessionQuerySignal)
  const { data } = useQuery({
    queryKey: countKey,
    enabled: Boolean(authToken),
    queryFn: async () => {
      if (authToken !== readAuth()?.token) throw new Error('Session changed')
      const { data: count } = await getChatCount(signal)
      return Number.isInteger(count) && count > 0 ? count : 0
    },
    staleTime: 15_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    retry: false,
  })
  return data
}
