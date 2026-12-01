import { useEffect, useRef, useState } from 'react'
import { toast } from 'react-toastify'
import { setChatFavorite } from '../../action/action'
import { readAuth } from '../../utils/helper'

const jobsBySession = new Map()
const listenersBySession = new Map()

function notify(token, result) {
  listenersBySession.get(token)?.forEach(listener => listener(result))
}

async function saveFavorite(token, id, job, jobs) {
  while (readAuth()?.token === token) {
    const value = job.value
    let failed = false
    try {
      const { data } = await setChatFavorite(id, value)
      job.confirmed = data.isFavorite
    } catch {
      failed = true
    }
    if (readAuth()?.token !== token) break
    if (job.value !== value) continue
    jobs.delete(id)
    notify(token, { id, confirmed: job.confirmed, failed })
    break
  }
  jobs.delete(id)
  if (!jobs.size) jobsBySession.delete(token)
}

export function useChatFavorites({ updateItem, refresh }) {
  const token = readAuth()?.token
  const [, redraw] = useState(0)
  const callbacks = useRef({ updateItem, refresh })
  useEffect(() => { callbacks.current = { updateItem, refresh } }, [updateItem, refresh])
  useEffect(() => {
    if (!token) return
    const listeners = listenersBySession.get(token) || new Set()
    function update(result) {
      if (result) {
        callbacks.current.updateItem(result.id, { isFavorite: result.confirmed })
        callbacks.current.refresh()
        if (result.failed) toast.error('Unable to update favorite. Please try again.')
      }
      redraw(value => value + 1)
    }
    listeners.add(update)
    listenersBySession.set(token, listeners)
    return () => {
      listeners.delete(update)
      if (!listeners.size) listenersBySession.delete(token)
    }
  }, [token])

  function isFavorite(room) {
    return jobsBySession.get(token)?.get(room.id)?.value ?? Boolean(room.isFavorite)
  }

  function toggleFavorite(room) {
    if (!token) return
    const jobs = jobsBySession.get(token) || new Map()
    const queued = jobs.get(room.id)
    const value = !isFavorite(room)
    if (queued) {
      queued.value = value
      notify(token)
      return
    }
    const job = { value, confirmed: Boolean(room.isFavorite) }
    jobs.set(room.id, job)
    jobsBySession.set(token, jobs)
    notify(token)
    void saveFavorite(token, room.id, job, jobs)
  }

  return { isFavorite, toggleFavorite }
}
