import { useCallback, useState, useSyncExternalStore } from 'react'
import { toast } from 'react-toastify'
import { readAuth } from './helper'

const queues = new Map()
const listeners = new Map()
const sessionToken = () => readAuth()?.token
const getCount = (count, from, to) => Math.max(0, Number(count || 0) + Number(to) - Number(from))

function publish(key, settled) {
  for (const listener of listeners.get(key) || []) listener(settled)
}

async function saveLikeQueue(key, queue, token) {
  let last
  let failed = false
  while (queue.requests.length && token === sessionToken()) {
    last = queue.requests.shift()
    try {
      await last.save(last.liked)
      queue.confirmed = last.liked
    } catch {
      failed = true
      // Later taps assume this write succeeded. A redundant unlike can change the server count.
      break
    }
  }

  queues.delete(key)
  if (token !== sessionToken()) {
    publish(key)
    return
  }
  publish(key, queue.confirmed)
  last?.commit?.(queue.confirmed)
  if (failed) toast.error('Unable to update like. Please try again.')
}

export function useQueuedLike({ resource, id, parentId, liked, count, save, onSettled }) {
  const token = sessionToken()
  const key = JSON.stringify([token, resource, parentId == null ? null : String(parentId), String(id)])
  const [settled, setSettled] = useState(null)
  const settledIsCurrent = settled?.key === key && settled.sourceLiked === liked
  if (settled && !settledIsCurrent) setSettled(null)

  const subscribe = useCallback((notify) => {
    const subscribers = listeners.get(key) || new Set()
    listeners.set(key, subscribers)
    const listener = (result) => {
      if (result !== undefined) setSettled(result === liked ? null : { key, sourceLiked: liked, liked: result })
      notify()
    }
    subscribers.add(listener)
    return () => {
      subscribers.delete(listener)
      if (!subscribers.size) listeners.delete(key)
    }
  }, [key, liked])
  const snapshot = useCallback(() => queues.get(key)?.desired, [key])
  const queued = useSyncExternalStore(subscribe, snapshot)
  const isLiked = queued ?? (settledIsCurrent ? settled.liked : liked)

  function toggleLike() {
    if (!id || token !== sessionToken()) return
    const pending = queues.get(key)
    const queue = pending || { confirmed: isLiked, desired: isLiked, requests: [] }
    queue.desired = !queue.desired
    queue.requests.push({
      liked: queue.desired,
      save,
      commit: onSettled,
    })
    queues.set(key, queue)
    publish(key)
    if (!pending) void saveLikeQueue(key, queue, token)
  }

  return { isLiked, likeCount: getCount(count, liked, isLiked), toggleLike }
}
