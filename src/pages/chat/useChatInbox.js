import { useCallback, useContext, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getChatRooms } from '../../action/action'
import { SessionQuerySignal } from '../../context/sessionQuerySignal'
import { readAuth } from '../../utils/helper'
import { useRefreshChatUnreadCount } from './useChatUnreadCount'

const inboxKey = ['chat-inbox']
const inboxFreshness = 15_000

export function useChatInbox() {
  const client = useQueryClient()
  const signal = useContext(SessionQuerySignal)
  const token = readAuth()?.token
  const refreshUnreadCount = useRefreshChatUnreadCount()
  const query = useQuery({
    queryKey: inboxKey,
    queryFn: async () => {
      if (token !== readAuth()?.token) throw new Error('Session changed')
      const { data } = await getChatRooms(signal)
      return { items: Array.isArray(data) ? data : [] }
    },
    staleTime: inboxFreshness,
    refetchOnWindowFocus: 'always',
    retry: false,
  })

  const refresh = useCallback(async () => {
    const filters = { queryKey: inboxKey, exact: true }
    // A live event can arrive while a preceding snapshot is still pending.
    await client.cancelQueries(filters)
    if (signal?.aborted || token !== readAuth()?.token) return
    void client.invalidateQueries(filters, { cancelRefetch: false })
    void refreshUnreadCount()
  }, [client, refreshUnreadCount, signal, token])

  useEffect(() => {
    const updatedAt = client.getQueryState(inboxKey)?.dataUpdatedAt
    const remaining = updatedAt + inboxFreshness - Date.now()
    if (!updatedAt || remaining <= 0) return
    // An inbox left between route visits may have missed socket events.
    const catchUp = window.setTimeout(() => {
      const state = client.getQueryState(inboxKey)
      if (state?.dataUpdatedAt === updatedAt && state.fetchStatus === 'idle') void refresh()
    }, remaining)
    return () => window.clearTimeout(catchUp)
  }, [client, refresh])

  function updateItem(id, fields) {
    void client.cancelQueries({ queryKey: inboxKey, exact: true })
    const state = client.getQueryState(inboxKey)
    if (!state?.data) return
    client.setQueryData(inboxKey, {
      ...state.data,
      items: state.data.items.map(item => item.id === id ? { ...item, ...fields } : item),
    }, { updatedAt: state.dataUpdatedAt })
  }

  return {
    items: query.data?.items || [],
    loading: query.isPending,
    error: query.isError,
    refresh,
    loadMore: () => query.refetch({ cancelRefetch: false }),
    updateItem,
  }
}
