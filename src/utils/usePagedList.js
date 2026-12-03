import { useCallback, useEffect, useRef, useState } from 'react'
import { entityId, mergeResults } from './helper'

function responseItems(response) {
  return Array.isArray(response.data) ? response.data : []
}

// Keep loadPage, getId and compareItems callbacks stable; changing them reloads the list.
export function usePagedList(loadPage, pageSize = 10, getId = entityId, compareItems) {
  const [state, setState] = useState({
    items: [],
    page: -1,
    loading: true,
    error: '',
    hasMore: false,
  })
  const version = useRef(0)
  const pendingPatches = useRef(null)
  const load = useCallback(
    async (page, reset = false) => {
      if (pendingPatches.current && !reset) return
      if (reset) version.current++
      const current = version.current
      const patches = new Map()
      pendingPatches.current = patches
      setState((s) => ({
        ...s,
        ...(reset ? { items: [], page: -1, hasMore: false } : {}),
        loading: true,
        error: '',
      }))
      try {
        const response = await loadPage(page)
        if (current !== version.current) return
        const next = responseItems(response).map((item) => withPatch(item, patches.get(getId(item))))
        setState((s) => ({
          items: mergePagedItems(reset ? [] : s.items, next, getId, compareItems),
          page,
          loading: false,
          error: '',
          hasMore:
            typeof response.hasMore === 'boolean' ? response.hasMore : next.length >= pageSize,
        }))
      } catch {
        if (current === version.current)
          setState((s) => ({
            ...s,
            loading: false,
            error: 'Unable to load this list. Please try again.',
          }))
      } finally {
        if (current === version.current) pendingPatches.current = null
      }
    },
    [loadPage, pageSize, getId, compareItems],
  )
  const reload = useCallback(() => load(0, true), [load])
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
  return {
    ...state,
    reload,
    loadMore: () => load(state.page + 1),
    patchItem: (id, fields) => {
      // A page read started before the write may return an older copy of this row.
      const patches = pendingPatches.current
      if (patches) patches.set(id, { ...patches.get(id), ...fields })
      setState((current) => ({
        ...current,
        items: current.items.map((item) => withPatch(item, getId(item) === id ? fields : null)),
      }))
    },
  }
}

function withPatch(item, fields) {
  return fields ? { ...item, ...fields } : item
}

function mergePagedItems(previous, next, getId, compareItems) {
  const items = mergeResults(previous, next, getId)
  return compareItems ? items.sort(compareItems) : items
}
