import { answerConnection } from '../action/action'
import { readAuth } from '../utils/helper'

const pendingRequests = new Map()

export async function answerHeaderConnection(id, status) {
  const token = readAuth()?.token
  const pending = pendingRequests.get(token) || new Set()
  if (pending.has(id)) throw new Error('Connection request is already being updated.')
  pending.add(id)
  pendingRequests.set(token, pending)
  try {
    return await answerConnection(id, status)
  } finally {
    pending.delete(id)
    if (!pending.size) pendingRequests.delete(token)
  }
}
