import { expect, it } from 'vitest'
import { formatInboxTime, formatTime } from './chatModel'

it('labels inbox messages by local calendar day and dates older messages', () => {
  const now = new Date(2026, 0, 1, 0, 5)
  const yesterday = new Date(2025, 11, 31, 23, 55)
  const older = new Date(2025, 11, 29)
  expect(formatInboxTime(now.getTime(), now)).toBe(`Today, ${formatTime(now)}`)
  expect(formatInboxTime(yesterday.getTime(), now)).toBe(`Yesterday, ${formatTime(yesterday)}`)
  expect(formatInboxTime(older.getTime(), now)).toBe(
    older.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }),
  )
  expect(formatInboxTime(undefined, now)).toBe('')
})
