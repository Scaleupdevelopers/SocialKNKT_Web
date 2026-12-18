import { useContext, useMemo } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { getFlicks, getPost, getPosts, getSavedPosts } from '../action/action'
import { SessionQuerySignal } from '../context/sessionQuerySignal'
import { useProfile } from '../context/ProfileContext'
import { mergeResults, readAuth } from './helper'

const PAGE_SIZE = 10
const FRESH_MS = 30_000
export const homeFeedKey = ['feed', 'home', PAGE_SIZE]
export const flickFeedKey = ['feed', 'flicks', PAGE_SIZE]
export const savedFlicksKey = ['feed', 'saved-flicks', PAGE_SIZE]
export const postDetailKey = id => ['post-detail', id == null ? null : String(id)]

const feedKeys = [homeFeedKey, flickFeedKey, savedFlicksKey]
const loaders = { home: getPosts, flicks: getFlicks, 'saved-flicks': getSavedPosts }
const singlePage = query => (query.state.data?.pages.length ?? 0) <= 1
const revalidateHome = query => singlePage(query) || query.state.status === 'error'

function assertSession(token) {
  if (token !== readAuth()?.token) throw new Error('User session changed')
}

export function useFeed(key, { enabled = true, retry = false } = {}) {
  const { authToken } = useProfile()
  // Use the session signal so a route change can keep a shared request in flight.
  const signal = useContext(SessionQuerySignal)
  const revalidate = key === homeFeedKey ? revalidateHome : singlePage
  return useInfiniteQuery({
    enabled,
    queryKey: key,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      assertSession(authToken)
      const response = await loaders[key[1]](pageParam, key[2], signal)
      const rows = response.data
      return Array.isArray(rows) ? rows : (key === savedFlicksKey && Array.isArray(rows?.data) ? rows.data : [])
    },
    getNextPageParam: (rows, _pages, page) => {
      const hasMore = key === savedFlicksKey ? rows.length > 0 : rows.length >= key[2]
      return hasMore ? page + 1 : undefined
    },
    staleTime: FRESH_MS,
    retry,
    // Healthy deep feeds revalidate on navigation to avoid long refreshes on focus.
    refetchOnWindowFocus: revalidate,
    refetchOnReconnect: revalidate,
  })
}

export function useFeedItems(data, saved = false) {
  return useMemo(() => {
    const rows = data?.pages.flat() || []
    return mergeResults([], saved ? rows.filter(item => item.mediaType === 'flicks') : rows)
  }, [data, saved])
}

export function usePostDetail(id) {
  const { authToken } = useProfile()
  const signal = useContext(SessionQuerySignal)
  return useQuery({
    queryKey: postDetailKey(id),
    queryFn: async () => {
      assertSession(authToken)
      return (await getPost(id, signal)).data
    },
    enabled: id !== null,
    staleTime: FRESH_MS,
    retry: false,
  })
}

const isPost = (post, id) => post && String(post._id || post.id) === String(id)

function updateDiscoveryPost(client, id, update) {
  for (const prefix of ['profile-content', 'search']) {
    for (const [key, data] of client.getQueriesData({ queryKey: [prefix] })) {
      if (!data?.pages.some(page => page.data?.some(post => isPost(post, id)))) continue
      const state = client.getQueryState(key)
      void client.cancelQueries({ queryKey: key, exact: true })
      client.setQueryData(key, {
        ...data,
        pages: data.pages.map(page => ({
          ...page,
          data: page.data?.flatMap(post => isPost(post, id) ? update(post) ?? [] : post),
        })),
      }, { updatedAt: state.dataUpdatedAt })
      void client.invalidateQueries({ queryKey: key, exact: true, refetchType: 'none' })
    }
  }
}

export function removeFeedPost(client, id, sourceKey) {
  updateDiscoveryPost(client, id, () => null)
  for (const key of feedKeys) {
    const rows = client.getQueryData(key)?.pages.flat()
    const filters = { queryKey: key, exact: true }
    if (!rows || (key !== sourceKey && !rows.some(post => isPost(post, id)))) {
      if (client.isFetching(filters)) {
        void client.cancelQueries(filters)
        void client.invalidateQueries(filters)
      }
      continue
    }
    void client.cancelQueries(filters)
    const remaining = rows.filter(post => !isPost(post, id))
    // Offset pagination shifts after deletion. Rebuild the list from offset zero.
    client.setQueryData(key, { pages: [remaining], pageParams: [0] })
    void client.invalidateQueries({ ...filters, refetchType: key === sourceKey ? 'active' : 'none' })
  }
  const detailKey = postDetailKey(id)
  void client.cancelQueries({ queryKey: detailKey, exact: true })
  client.setQueryData(detailKey, null)
}

export function patchFeedPost(client, id, changes) {
  if (!id) return
  const applyChanges = post => ({ ...post, ...(typeof changes === 'function' ? changes(post) : changes) })
  updateDiscoveryPost(client, id, applyChanges)
  for (const key of feedKeys) {
    const data = client.getQueryData(key)
    if (!data?.pages.some(page => page.some(post => isPost(post, id)))) continue
    const filters = { queryKey: key, exact: true }
    void client.cancelQueries(filters)
    const { dataUpdatedAt, isInvalidated } = client.getQueryState(key)
    client.setQueryData(key, {
      ...data,
      pages: data.pages.map(page => page.map(post => isPost(post, id) ? applyChanges(post) : post)),
    }, { updatedAt: dataUpdatedAt })
    if (isInvalidated) void client.invalidateQueries({ ...filters, refetchType: 'none' })
  }
  const detailKey = postDetailKey(id)
  const detail = client.getQueryData(detailKey)
  if (detail) {
    void client.cancelQueries({ queryKey: detailKey, exact: true })
    client.setQueryData(detailKey, applyChanges(detail), {
      updatedAt: client.getQueryState(detailKey).dataUpdatedAt,
    })
  }
}

export function syncFlickSave(client, id, isSaved) {
  patchFeedPost(client, id, { isSaved })
  const feed = { queryKey: flickFeedKey, exact: true }
  if (client.isFetching(feed)) {
    void client.cancelQueries(feed)
    void client.invalidateQueries(feed)
  }

  const saved = { queryKey: savedFlicksKey, exact: true }
  void client.cancelQueries(saved)
  if (!isSaved) {
    const rows = client.getQueryData(savedFlicksKey)?.pages.flat()
    if (rows?.some(post => isPost(post, id))) {
      // Removing a bookmark shifts the saved list's offsets. Keep the remaining rows until page zero reloads.
      client.setQueryData(savedFlicksKey, { pages: [rows.filter(post => !isPost(post, id))], pageParams: [0] })
    }
  }
  void client.invalidateQueries(saved)
}

export function refreshPublishedFeeds(client, mediaType) {
  const profile = { queryKey: ['profile-content'], predicate: query => query.queryKey[2] === true }
  void client.cancelQueries(profile)
  void client.invalidateQueries(profile)
  const keys = mediaType === 'flicks' ? [homeFeedKey, flickFeedKey] : [homeFeedKey]
  for (const key of keys) {
    void client.cancelQueries({ queryKey: key, exact: true })
    void client.invalidateQueries({ queryKey: key, exact: true })
  }
}

export function changeCommentCount(delta, totalCount) {
  return post => ({ commentCount: totalCount ?? Math.max(0, Number(post.commentCount ?? post.comments ?? 0) + delta) })
}

export function changePostLike(isLiked) {
  return post => {
    const previous = Boolean(post.isLiked ?? post.liked ?? post.likeStatus)
    const count = Number(post.likeCount ?? post.likes ?? 0)
    return { isLiked, likeCount: Math.max(0, count + Number(isLiked) - Number(previous)) }
  }
}
