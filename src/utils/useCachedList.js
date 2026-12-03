import { useCallback, useContext, useEffect, useMemo } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useProfile } from '../context/ProfileContext'
import { SessionQuerySignal } from '../context/sessionQuerySignal'
import { entityId, mergeResults, readAuth } from './helper'

export function assertActiveSession(token) {
  if (token !== (readAuth()?.token || '')) throw new Error('Session changed')
}

const EMPTY = []

export function useCachedList(queryKey, readPage, {
  pageSize = 10, compare, staleTime = 30_000, enabled = true, refreshFirstPageOnMount = false,
} = {}) {
  const { authToken } = useProfile()
  const signal = useContext(SessionQuerySignal)
  const client = useQueryClient()
  const query = useInfiniteQuery({
    queryKey,
    enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      if (authToken) assertActiveSession(authToken)
      return readPage(pageParam, signal)
    },
    getNextPageParam: (result, _, page) =>
      (result.hasMore ?? result.data?.length >= pageSize) ? page + 1 : undefined,
    staleTime,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnMount: !refreshFirstPageOnMount,
    refetchOnReconnect: !refreshFirstPageOnMount,
  })
  useEffect(() => {
    if (!refreshFirstPageOnMount || !enabled) return
    const filters = { queryKey, exact: true }
    const state = client.getQueryState(queryKey)
    if (!state?.data) return
    if (state.fetchStatus !== 'idle') {
      if (!state.fetchMeta?.fetchMore) return
      void client.cancelQueries(filters)
    }
    // A Notifications GET marks items read. Reopening explicitly reads page zero once.
    if (state.data.pages.length > 1) {
      client.setQueryData(queryKey, {
        pages: state.data.pages.slice(0, 1),
        pageParams: state.data.pageParams.slice(0, 1),
      }, { updatedAt: state.dataUpdatedAt })
    }
    void client.refetchQueries(filters, { cancelRefetch: false })
  }, [client, enabled, queryKey, refreshFirstPageOnMount])
  const items = useMemo(() => {
    if (!query.data) return EMPTY
    const merged = mergeResults([], query.data.pages.flatMap(result => result.data || []))
    return compare ? merged.sort(compare) : merged
  }, [query.data, compare])

  const { data, isFetching, isError, isFetchNextPageError, hasNextPage, refetch, fetchNextPage } = query
  const loadMore = useCallback(() => {
    if (isFetching) return
    if (isError && !isFetchNextPageError) return refetch()
    if (hasNextPage && data) return fetchNextPage({ cancelRefetch: false })
  }, [data, isFetching, isError, isFetchNextPageError, hasNextPage, refetch, fetchNextPage])
  const reload = () => client.resetQueries({ queryKey, exact: true })
  const patch = (matches, changes) => {
    void client.cancelQueries({ queryKey, exact: true })
    const state = client.getQueryState(queryKey)
    if (!state?.data) return
    client.setQueryData(queryKey, {
      ...state.data,
      pages: state.data.pages.map(page => ({
        ...page,
        data: page.data?.map(row => matches(row) ? { ...row, ...changes } : row),
      })),
    }, { updatedAt: state.dataUpdatedAt })
  }
  const remove = id => {
    void client.cancelQueries({ queryKey, exact: true })
    client.setQueryData(queryKey, data => {
      if (!data) return data
      const first = data.pages[0]
      return { pages: [{ ...first, data: items.filter(row => entityId(row) !== id) }], pageParams: [0] }
    })
    void client.invalidateQueries({ queryKey, exact: true })
  }

  return {
    items,
    loading: query.isPending || query.isFetchingNextPage,
    refreshing: query.isFetching,
    error: query.isError,
    hasMore: query.hasNextPage,
    loadMore,
    reload,
    remove,
    patch,
  }
}
