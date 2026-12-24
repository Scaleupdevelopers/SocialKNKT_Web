import { PostImage } from '../components/common/PostImage'
import { connectionAcceptanceOptions } from './connectionAcceptanceOptions'
import { notificationDate, NotificationTime } from './NotificationTime'
import { answerHeaderConnection } from './answerHeaderConnection'
import { useNavigate } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { getNotifications, getPostComment } from '../action/action'
import { useCachedList } from '../utils/useCachedList'
import { AutoLoadMore, LoadingSkeleton, RequestState } from '../components/common/RequestState'
import { connectionsChanged, readAuth } from '../utils/helper'

export function notificationTarget(item) {
  if (item.connectionExists === false) return null
  if (item.type === 'connection') {
    const peerId = item.connectionUser?._id || item.connectionUser?.id
    return peerId ? '/profile?userId=' + encodeURIComponent(peerId) : null
  }
  return contentTarget(item)
}

function contentTarget(item) {
  if (item.parentThreadId) return '/knkt?threadId=' + encodeURIComponent(item.parentThreadId)
  if (item.parentPostId) return '/home?postId=' + encodeURIComponent(item.parentPostId)
  if (item.type === 'comment-like' || item.type?.endsWith('-reply')) return null
  if (item.entityId && item.type?.toLowerCase().includes('thread'))
    return '/knkt?threadId=' + encodeURIComponent(item.entityId)
  return item.entityId ? '/home?postId=' + encodeURIComponent(item.entityId) : null
}
function notificationSubject(item) {
  if (item.type === 'comment-like') return ' your comment.'
  if (item.parentThreadId || item.type?.toLowerCase().includes('thread')) return ' your thread.'
  return ' your post.'
}
function personName(person) {
  return [person?.fname, person?.lname].filter(Boolean).join(' ') || person?.username || 'Someone'
}

function notificationText(item) {
  const name = personName(item.connectionUser || item.user1)
  if (item.type === 'connection') {
    const kind = ['personal', 'professional'].includes(item.connectionType) ? item.connectionType + ' ' : ''
    return `${name} sent a ${kind}connection request.`
  }
  const actors = item.user2 ? `${name}, ${personName(item.user2)}` : name
  const people = item.more > 0 ? actors + ' and others' : actors
  if (item.type?.endsWith('-reply')) return people + ' replied to your comment.'
  const action = item.type === 'post' || item.type?.includes('like') ? 'liked' : 'commented on'
  return people + ' ' + action + notificationSubject(item)
}

const notificationDayFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' })

function notificationGroupLabel(day, today, yesterday) {
  if (day === today) return 'Today'
  if (day === yesterday) return 'Yesterday'
  return day === -Infinity ? 'Date unavailable' : notificationDayFormat.format(day)
}

function groupNotifications(items) {
  const current = new Date()
  const today = current.setHours(0, 0, 0, 0)
  const yesterday = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 1).getTime()
  const groups = new Map()
  for (const item of items) {
    const day = notificationDate(item)?.setHours(0, 0, 0, 0) ?? -Infinity
    if (!groups.has(day)) groups.set(day, [])
    groups.get(day).push(item)
  }
  return [...groups].sort(([left], [right]) => right - left).map(([day, rows]) => ({
    day,
    label: notificationGroupLabel(day, today, yesterday),
    rows,
  }))
}

const avatarFallback = '/assets/logo_icons/profile_alt.avif'
function NotificationAvatars({ person, secondary }) {
  return <span className={`notification-avatars${secondary ? ' is-grouped' : ''}`}>
    {secondary && <img src={secondary.image || avatarFallback} alt="" />}
    <img src={person?.image || avatarFallback} alt="" />
  </span>
}

function NotificationThumbnail({ item }) {
  const postImage = item.mediaType === 'image' ? item.media : ''
  const source = postImage?.startsWith('/private-post-image/') ? postImage : item.mediaThumbnail || postImage
  const [failedSource, setFailedSource] = useState('')
  if (!source || source === failedSource) return null
  return <PostImage className="notification-thumbnail" src={source} alt=""
    onError={() => setFailedSource(source)} />
}

function needsCommentLookup(item) {
  return item.type === 'comment-like' && !item.parentPostId && Boolean(item.entityId)
}

function commentTarget(comment) {
  if (!comment || comment.deletedAt || comment.isBlocked) return null
  if (typeof comment.postId !== 'string' || !/^[a-f\d]{24}$/i.test(comment.postId)) return null
  return '/home?postId=' + encodeURIComponent(comment.postId)
}

function NotificationRow({ item, onClose, status, onAnswered }) {
  const navigate = useNavigate()
  const [state, setState] = useState('idle')
  const busy = useRef(false)
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const target = notificationTarget(item)
  const lookup = needsCommentLookup(item)
  const unavailable =
    item.connectionExists === false || state === 'unavailable' || (!target && !lookup)
  const person = item.connectionUser || item.user1
  const connection = item.type === 'connection'

  async function open() {
    if (busy.current) return
    if (target) {
      navigate(target)
      onClose()
      return
    }
    busy.current = true
    setState('loading')
    const token = readAuth()?.token
    const isCurrent = () => active.current && token === readAuth()?.token
    try {
      const response = await getPostComment(item.entityId)
      if (!isCurrent()) return
      const resolved = commentTarget(response.data)
      if (!resolved) {
        setState('unavailable')
        return
      }
      navigate(resolved)
      onClose()
    } catch {
      if (isCurrent()) setState('error')
    } finally {
      busy.current = false
    }
  }

  return (
    <div className="notification-row">
      <div className="notification-row-main">
        <button
          type="button"
          className="notification-link"
          disabled={unavailable || state === 'loading'}
          onClick={open}
        >
          <NotificationAvatars person={person} secondary={connection ? null : item.user2} />
          <span className="notification-copy">
            {notificationText(item)}
            <NotificationTime item={item} />
            <NotificationFeedback state={state} unavailable={unavailable} />
          </span>
          {!connection && <NotificationThumbnail item={item} />}
        </button>
        {connection && !unavailable && item.entityId && status != null && (
          <NotificationConnectionActions item={item} status={status} onAnswered={onAnswered} />
        )}
      </div>
      {state === 'loading' && <LoadingSkeleton label="Opening notification…" count={1} />}
    </div>
  )
}

function NotificationConnectionActions({ item, status, onAnswered }) {
  const [expanded, setExpanded] = useState(false)
  const [pendingStatus, setPendingStatus] = useState(null)
  const pending = pendingStatus !== null
  const [error, setError] = useState(false)
  const busy = useRef(false)
  const options = connectionAcceptanceOptions(item.connectionType)

  async function answer(nextStatus) {
    if (busy.current) return
    busy.current = true
    setExpanded(false)
    setPendingStatus(nextStatus)
    setError(false)
    const token = readAuth()?.token
    try {
      const response = await answerHeaderConnection(item.entityId, nextStatus)
      if (token !== readAuth()?.token) return
      const record = Array.isArray(response.data) ? response.data[0] : response.data
      onAnswered(item.entityId, record?.status)
      connectionsChanged()
    } catch {
      setError(true)
    } finally {
      busy.current = false
      setPendingStatus(null)
    }
  }

  if (status !== 0) return <small className="notification-request-status">{status === 4 ? 'Declined' : 'Accepted'}</small>
  return (
    <div className="notification-request-controls" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
    }}>
      <div className="notification-request-buttons">
        <button type="button" className="accept-button" disabled={pending}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {pending && pendingStatus !== 4 ? 'Accepting…' : 'Accept'}
          {!pending && <img src="/assets/logo_icons/dropdownHeader.svg" alt="" />}
        </button>
        <button type="button" className="decline-button notification-decline"
          aria-label="Decline connection request" disabled={pending} onClick={() => answer(4)}>×</button>
      </div>
      {expanded && <div className="connection-type-menu request-accept-menu">
        {options.map(([label, value]) => (
          <button type="button" key={value} onClick={() => answer(value)}>{label}</button>
        ))}
      </div>}
      {error && <small role="alert">Unable to update request. Try again.</small>}
    </div>
  )
}

function NotificationFeedback({ state, unavailable }) {
  if (unavailable) return <small>Content is no longer available.</small>
  if (state === 'error')
    return <small role="alert">Unable to open notification. Select it to retry.</small>
  return null
}
const loadNotifications = async (page, signal) => {
  const token = readAuth()?.token
  const response = await getNotifications(page, signal)
  if (token === readAuth()?.token)
    window.dispatchEvent(new CustomEvent('notifications-read', { detail: { token } }))
  return response
}
const notificationsKey = ['notifications-panel']

export function NotificationsPanel({ onClose }) {
  const list = useCachedList(notificationsKey, loadNotifications, {
    staleTime: 15_000, refreshFirstPageOnMount: true,
  })
  const [answers, setAnswers] = useState({})
  function requestAnswered(id, status) {
    if (status >= 1 && status <= 4) {
      setAnswers((current) => ({ ...current, [id]: Number(status) }))
      list.patch(row => row.entityId === id, { connectionStatus: Number(status) })
    } else {
      list.reload()
    }
  }
  const groups = groupNotifications(list.items)
  return (
    <aside className="header-panel notifications-panel" aria-label="Notifications">
      <div className="panel-heading">
        <h2>Notification</h2>
      </div>
      <RequestState
        loading={list.loading && !list.items.length}
        error={list.error && !list.items.length ? 'Unable to load notifications.' : ''}
        retry={list.loadMore}
        empty={!list.items.length && 'No notifications yet.'}
      >
        <div className="notification-list">
          {groups.map(({ day, label, rows }) => (
            <section key={day} aria-label={label}>
              <h3 className="panel-section-title">{label}</h3>
              {rows.map((item) => <NotificationRow
                key={item._id || item.id}
                item={item}
                status={answers[item.entityId] ?? item.connectionStatus}
                onAnswered={requestAnswered}
                onClose={onClose}
              />)}
            </section>
          ))}
        </div>
      </RequestState>
      {list.error && list.items.length > 0 && (
        <p role="alert">Unable to load notifications. <button onClick={list.loadMore}>Try again</button></p>
      )}
      {list.loading && list.items.length > 0 && (
        <LoadingSkeleton label="Loading notifications…" count={2} />
      )}
      <AutoLoadMore
        hasMore={list.hasMore}
        loading={list.refreshing}
        error={list.error}
        onLoadMore={list.loadMore}
        label="Notifications pagination"
      />
    </aside>
  )
}
