import { useCallback, useEffect, useRef, useState } from 'react'
import { entityId, mergeResults } from './helper'

function responseItems(response) {
  return Array.isArray(response.data) ? response.data : []
}

async function readPages(loadPage, page, refresh, pageSize) {
  const numbers = refresh ? Array.from({ length: page + 1 }, (_, index) => index) : [page]
  const responses = await Promise.all(numbers.map((number) => loadPage(number)))
  const last = responses.at(-1)
  return {
    items: responses.flatMap(responseItems),
    hasMore: typeof last.hasMore === 'boolean' ? last.hasMore : responseItems(last).length >= pageSize,
  }
}

// Keep loadPage, getId and compareItems callbacks stable; changing them reloads the list.
export function usePagedList(loadPage, pageSize = 10, getId = entityId, compareItems) {
  const [state, setState] = useState({
    items: [],
    page: -1,
    loading: true,
    refreshing: false,
    error: '',
    hasMore: false,
  })
  const version = useRef(0)
  const pendingPatches = useRef(null)
  const load = useCallback(
    async (page, { reset, refresh, supersede }) => {
      if (pendingPatches.current && !supersede) return
      const replace = reset || refresh
      if (replace) version.current++
      const current = version.current
      const patches = new Map()
      pendingPatches.current = patches
      setState((s) => ({
        ...s,
        ...(reset ? { items: [], page: -1, hasMore: false } : {}),
        loading: true,
        refreshing: Boolean(refresh),
        error: '',
      }))
      try {
        const { items, hasMore } = await readPages(loadPage, page, refresh, pageSize)
        if (current !== version.current) return
        const next = items.map((item) => withPatch(item, patches.get(getId(item))))
        setState((s) => ({
          items: mergePagedItems(replace ? [] : s.items, next, getId, compareItems),
          page,
          loading: false,
          refreshing: false,
          error: '',
          hasMore,
        }))
      } catch {
        if (current === version.current)
          setState((s) => ({
            ...s,
            loading: false,
            refreshing: false,
            error: refresh && s.items.length ? '' : 'Unable to load this list. Please try again.',
          }))
      } finally {
        if (current === version.current) pendingPatches.current = null
      }
    },
    [loadPage, pageSize, getId, compareItems],
  )
  const reload = useCallback(() => load(0, { reset: true, supersede: true }), [load])
  const refresh = useCallback(
    ({ supersede = false } = {}) => load(Math.max(state.page, 0), { refresh: true, supersede }),
    [load, state.page],
  )
  useEffect(() => {
    let cancelled = false
    // StrictMode replays mount effects; only the surviving setup starts the read.
    queueMicrotask(() => {
      if (!cancelled) reload()
    })
    return () => {
      cancelled = true
      version.current++
      pendingPatches.current = null
    }
  }, [reload])
  const patchItem = useCallback((id, fields) => {
    // A page read started before the write may return an older copy of this row.
    const patches = pendingPatches.current
    if (patches) patches.set(id, { ...patches.get(id), ...fields })
    setState((current) => ({
      ...current,
      items: current.items.map((item) => withPatch(item, getId(item) === id ? fields : null)),
    }))
  }, [getId])
  return {
    ...state,
    reload,
    refresh,
    loadMore: () => load(state.page + 1, {}),
    patchItem,
  }
}

function withPatch(item, fields) {
  return fields ? { ...item, ...fields } : item
}

function mergePagedItems(previous, next, getId, compareItems) {
  const items = mergeResults(previous, next, getId)
  return compareItems ? items.sort(compareItems) : items
}
