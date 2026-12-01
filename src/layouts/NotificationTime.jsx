export function notificationDate(item) {
  const value = item.createdAt ?? item.updatedAt
  if (value == null) return null
  const date = new Date(typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function NotificationTime({ item }) {
  const date = notificationDate(item)
  if (!date) return null
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000))
  const label = minutes < 1 ? 'Now' : minutes < 60 ? `${minutes}m`
    : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`
  return <time className="notification-time" dateTime={date.toISOString()} title={date.toLocaleString()}>{label}</time>
}
