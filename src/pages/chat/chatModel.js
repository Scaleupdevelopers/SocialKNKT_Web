import { mergeResults } from '../../utils/helper'

export const itemId = (item) => String(item?.id || item?._id || '')
export const userName = (user) =>
  `${user?.fname || ''} ${user?.lname || ''}`.trim() || user?.username || 'Member'
export function mergeItems(current, incoming) {
  return mergeResults(current.filter(itemId), incoming.filter(itemId), itemId)
}
export function compareMessages(a, b) {
  const difference = Number(a.createdAt) - Number(b.createdAt)
  if (difference) return difference
  const left = itemId(a).toLowerCase()
  const right = itemId(b).toLowerCase()
  return left === right ? 0 : left < right ? -1 : 1
}

export const mergeMessages = (current, incoming) =>
  mergeItems(current, incoming).sort(compareMessages)
export function formatTime(value) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function formatInboxTime(value, now = new Date()) {
  const time = formatTime(value)
  if (!time) return ''
  const date = new Date(value)
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const day = date.toDateString()
  if (day === now.toDateString()) return `Today, ${time}`
  if (day === yesterday.toDateString()) return `Yesterday, ${time}`
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  })
}
