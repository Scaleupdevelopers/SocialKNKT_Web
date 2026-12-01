import { connectionAcceptanceOptions } from './connectionAcceptanceOptions'
import { NotificationTime } from './NotificationTime'
import { answerHeaderConnection } from './answerHeaderConnection'
import { useRef, useState } from 'react'
import { getConnectionRequests } from '../action/action'
import { connectionsChanged, readAuth } from '../utils/helper'
import { usePagedList } from '../utils/usePagedList'
import { useProfile } from '../context/ProfileContext'
import { AutoLoadMore, LoadingSkeleton, RequestState } from '../components/common/RequestState'

function RequestRow({ request, onAnswered }) {
  const [expanded, setExpanded] = useState(false)
  const [pendingStatus, setPendingStatus] = useState(null)
  const pending = pendingStatus !== null
  const [error, setError] = useState('')
  const busy = useRef(false)
  const options = connectionAcceptanceOptions(request.connectionType)
  async function answer(status) {
    if (busy.current) return
    busy.current = true
    setExpanded(false)
    setPendingStatus(status)
    setError('')
    const token = readAuth()?.token
    try {
      await answerHeaderConnection(request._id || request.id, status)
      if (token !== readAuth()?.token) return
      onAnswered()
      connectionsChanged()
    } catch {
      setError('Unable to update request. Please try again.')
    } finally {
      busy.current = false
      setPendingStatus(null)
    }
  }
  const name = [request.fname, request.lname].filter(Boolean).join(' ') || request.username
  return (
    <div className="connection-request">
      <img src={request.image || '/assets/logo_icons/profile_alt.avif'} alt="" />
      <div className="connection-request-content" onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
      }}>
        <div className="connection-request-message">
          <p>{name} sent a {options.length === 1 ? request.connectionType + ' ' : ''}connection request</p>
          <NotificationTime item={request} />
        </div>
        <div className="connection-request-actions">
          <button
            className="accept-button"
            disabled={pending}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {pending && pendingStatus !== 4 ? 'Accepting…' : 'Accept'}
            {!pending && <img src="/assets/logo_icons/dropdownHeader.svg" alt="" />}
          </button>
          <button className="decline-button" disabled={pending} onClick={() => answer(4)}>
            {pendingStatus === 4 ? 'Declining…' : 'Decline'}
          </button>
          {expanded && (
            <div className="connection-type-menu request-accept-menu">
              {options.map(([label, status]) => (
                <button
                  key={status}
                  type="button"
                  disabled={pending}
                  onClick={() => answer(status)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  )
}

export function ConnectionRequestsPanel({ onClose, onOpenNotifications }) {
  const list = usePagedList(getConnectionRequests)
  const { refreshProfile } = useProfile()
  const [menuOpen, setMenuOpen] = useState(false)
  function answered() {
    list.reload()
    refreshProfile()
  }
  return (
    <aside className="header-panel connections-panel" aria-label="Connection requests">
      <div className="panel-heading">
        <h2>Connection Requests</h2>
        <div className="notification-menu" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false)
        }}>
          <button type="button" aria-label="Connection request options" aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}>···</button>
          {menuOpen && <div className="connection-type-menu notification-options">
            {onOpenNotifications && <button type="button" onClick={onOpenNotifications}>Notifications</button>}
            <button type="button" onClick={onClose}>Close connection requests</button>
          </div>}
        </div>
      </div>
      <RequestState
        loading={list.loading && !list.items.length}
        error={list.error}
        retry={list.loadMore}
        empty={!list.items.length && 'No pending requests.'}
      >
        {list.items.map((item) => (
          <RequestRow
            key={item._id || item.id}
            request={item}
            onAnswered={() => answered(item._id || item.id)}
          />
        ))}
      </RequestState>
      {list.loading && list.items.length > 0 && (
        <LoadingSkeleton label="Loading requests…" count={2} />
      )}
      <AutoLoadMore
        hasMore={list.hasMore}
        loading={list.loading}
        error={list.error}
        onLoadMore={list.loadMore}
        label="Connection requests pagination"
      />
    </aside>
  )
}
