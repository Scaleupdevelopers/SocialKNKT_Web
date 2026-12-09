import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'react-toastify'
import { Header } from '../../layouts/Header'
import { getOtherUserProfile, getProfileConnections, sendConnection } from '../../action/action'

import { connectionsChanged } from '../../utils/helper'
import { useProfile } from '../../context/ProfileContext'
import { usePagedList } from '../../utils/usePagedList'
import { ConnectionDropdown } from '../../components/modals/ConnectionManager'
import { AutoLoadMore, LoadingSkeleton } from '../../components/common/RequestState'
import './Connections.css'

const filters = [
  { value: null, label: 'All' },
  { value: 2, label: 'Personal' },
  { value: 1, label: 'Professional' },
]
const connectionUserId = (connection) => connection.userId
const REQUEST_STATUS_REFRESH_MS = 15_000
const EMPTY_CONNECTION_PROFILE = { data: null, relationshipKey: null }

function ConnectionRow({ connection, ownList, onChanged, request = {}, onSend }) {
  const navigate = useNavigate()
  const { userId } = connection
  const name =
    [connection.fname, connection.lname].filter(Boolean).join(' ') || connection.username

  return (
    <article className="connection-row">
      <button
        className="connection-profile-trigger"
        type="button"
        onClick={() => navigate('/profile?userId=' + encodeURIComponent(userId))}
      >
        <img
          className="connection-avatar"
          src={connection.image || '/assets/logo_icons/profile_alt.avif'}
          alt=""
        />
        <div className="connection-info">
          <div className="connection-name-line">
            <strong>{name}</strong>
            {connection.username && <span>@{connection.username}</span>}
          </div>
          <ConnectionDetails connection={connection} />
        </div>
      </button>
      {ownList && (
        <ConnectionActions connection={connection} name={name} request={request} onSend={onSend} onChanged={onChanged} />
      )}
    </article>
  )
}

function ConnectionActions({ connection, name, request, onSend, onChanged }) {
  const { userId, personalConnection, professionalConnection } = connection
  const addType = missingConnectionType(personalConnection, professionalConnection)
  const pending = request.status === 'pending'
  const requested = connection.isRequested ?? (request.status === 'sent')
  const disableAdd = pending || requested
  return (
    <div className="connection-row-actions">
      {(requested || addType) && (
        <button
          className="connection-add"
          type="button"
          disabled={disableAdd}
          onClick={() => onSend(userId, addType)}
        >
          {connectionActionLabel(pending, requested, addType)}
        </button>
      )}
      <ConnectionRowMenu
        userId={userId}
        name={name}
        disabled={pending}
        disableAdd={disableAdd || !addType}
        relationshipKey={`${personalConnection}:${professionalConnection}`}
        onSend={onSend}
        onChanged={onChanged}
      />
    </div>
  )
}

function ConnectionRowMenu({ userId, name, disabled, disableAdd, relationshipKey, onSend, onChanged }) {
  const [open, setOpen] = useState(false)
  const [loadedProfile, setProfile] = useState(EMPTY_CONNECTION_PROFILE)
  const [pending, setPending] = useState(false)
  const profile = pending || loadedProfile.relationshipKey === relationshipKey ? loadedProfile.data : null
  const showMenu = open && Boolean(profile)
  const loadingOptions = open && !showMenu
  const wrap = useRef(null)
  const trigger = useRef(null)
  const close = useCallback(() => {
    setOpen(false)
    trigger.current?.focus()
  }, [])
  function toggle() {
    if (loadingOptions) return
    if (showMenu) {
      close()
      return
    }
    setProfile(EMPTY_CONNECTION_PROFILE)
    setOpen(true)
  }
  useEffect(() => {
    if (!open || pending) return
    const request = new AbortController()
    setProfile(EMPTY_CONNECTION_PROFILE)
    getOtherUserProfile(userId, request.signal).then(({ data }) => {
      if (request.signal.aborted) return
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Invalid connection profile')
      }
      setProfile({ relationshipKey, data })
    }).catch(() => {
      if (request.signal.aborted) return
      close()
      toast.error('Unable to open connection options.')
    })
    return () => request.abort()
  }, [open, pending, userId, relationshipKey, close])
  useEffect(() => {
    if (!open || pending) return
    function outside(event) {
      if (!wrap.current?.contains(event.target)) setOpen(false)
    }
    function escape(event) {
      if (event.key === 'Escape' && !event.target.closest?.('[role="dialog"]')) close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open, pending, close])
  return (
    <div className="connection-row-menu" ref={wrap}>
      <button ref={trigger} className="connection-remove" type="button"
        disabled={disabled || pending} aria-label={'Manage connection with ' + name}
        aria-haspopup="menu" aria-expanded={open} aria-busy={loadingOptions} onClick={toggle}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
      </button>
      {loadingOptions && (
        <div className="connection-type-menu profile-connection-menu connection-menu-loading" role="status">
          <svg className="connection-menu-spinner" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4a8 8 0 1 1-8 8" />
          </svg>
          <span>Loading connection…</span>
        </div>
      )}
      {showMenu && (
        <ConnectionDropdown profile={profile} userId={userId} onClose={close}
          onPendingChange={setPending} onChanged={onChanged} disableAdd={disableAdd}
          onAdd={(type) => { onSend(userId, type); close() }} />
      )}
    </div>
  )
}

function connectionActionLabel(pending, requested, type) {
  if (pending) return 'Sending…'
  if (requested) return 'Requested'
  return 'Add ' + type[0].toUpperCase() + type.slice(1)
}

function useConnectionRequests() {
  const [items, setItems] = useState({})
  const locked = useRef(new Set())
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  async function send(userId, type) {
    if (locked.current.has(userId)) return
    locked.current.add(userId)
    setItems((current) => ({ ...current, [userId]: { status: 'pending' } }))
    try {
      await sendConnection(userId, type)
      if (!active.current) return
      setItems((current) => ({ ...current, [userId]: { status: 'sent' } }))
      connectionsChanged({ requestedUserId: userId })
    } catch (error) {
      if (!active.current) return
      toast.error(error?.message || 'Unable to send request. Please try again.')
      setItems((current) => ({
        ...current,
        [userId]: {
          status: 'error',
        },
      }))
    } finally {
      locked.current.delete(userId)
    }
  }
  function clear(userId) {
    locked.current.delete(userId)
    setItems((current) => ({ ...current, [userId]: {} }))
  }
  return { items, send, clear }
}

function missingConnectionType(personal, professional) {
  if (personal === false) return 'personal'
  if (professional === false) return 'professional'
  return null
}

function ConnectionDetails({ connection }) {
  const count = connection.totalNoOfConnections
  const details = [
    connection.jobTitle,
    Number.isFinite(count) ? `${count} Connections` : null,
  ].filter(Boolean)
  const location = [connection.cityName, connection.countryName].filter(Boolean).join(', ')
  return (
    <>
      {details.length > 0 && <p>{details.join(' • ')}</p>}
      {location && (
        <small className="connection-location">
          <img src="/assets/logo_icons/location.svg" alt="" />
          {location}
        </small>
      )}
    </>
  )
}

function ConnectionList({ userId, ownList, query, filter, requests, onSend, onChanged }) {
  const loadPage = useCallback(
    (page) => getProfileConnections(page, filter, query, 10, userId),
    [userId, filter, query],
  )
  const list = usePagedList(loadPage, 10, connectionUserId)
  const { patchItem, refresh } = list
  const hasPendingRequests = ownList && list.items.some((item) => item.isRequested === true)
  const showLoading = list.loading && (!list.refreshing || list.items.length === 0)

  useEffect(() => {
    const refreshVisibleList = () => {
      if (!document.hidden) void refresh()
    }
    const refreshAfterChange = (event) => {
      const id = event.detail?.requestedUserId
      if (id) patchItem(id, { isRequested: true })
      void refresh({ supersede: true })
    }
    window.addEventListener('focus', refreshVisibleList)
    if (ownList) window.addEventListener('connections-change', refreshAfterChange)
    const timer = hasPendingRequests
      ? window.setInterval(refreshVisibleList, REQUEST_STATUS_REFRESH_MS)
      : undefined
    return () => {
      window.removeEventListener('focus', refreshVisibleList)
      window.removeEventListener('connections-change', refreshAfterChange)
      window.clearInterval(timer)
    }
  }, [hasPendingRequests, ownList, patchItem, refresh])

  return (
    <>
      <section className="connections-list">
        {list.items.map((connection) => (
          <ConnectionRow
            key={connection.userId}
            connection={connection}
            ownList={ownList}
            request={requests[connection.userId]}
            onSend={onSend}
            onChanged={() => {
              onChanged(connection.userId)
            }}
          />
        ))}
        {showLoading && <LoadingSkeleton label="Loading connections…" />}
        {list.error && <p className="visually-hidden" role="status">Unable to load connections.</p>}
        {!list.loading && !list.error && !list.items.length && (
          <div className="connections-empty">
            <strong>No Connection</strong>
            <span>No connections match this search.</span>
          </div>
        )}
        <AutoLoadMore
          hasMore={list.hasMore}
          loading={list.loading}
          error={list.error}
          onLoadMore={list.loadMore}
          label="Connections pagination"
        />
      </section>

    </>
  )
}

export function Connections() {
  const { profile, authToken } = useProfile()
  return (
    <ConnectionsView
      key={authToken || profile?.id || profile?._id || 'anonymous'}
      profile={profile}
    />
  )
}

function ConnectionsView({ profile }) {
  const [params] = useSearchParams()
  const currentId = profile?.id || profile?._id
  const userId = params.get('userId') || currentId
  const ownList = !!currentId && String(userId) === String(currentId)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [filter, setFilter] = useState(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const requests = useConnectionRequests()
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(query.trim())
      if (query.trim()) setFilter(null)
    }, 300)
    return () => clearTimeout(timer)
  }, [query])

  return (
    <div className="connections-page">
      <Header />
      <main className="connections-content">
        <div className="connections-search">
          <img src="/assets/logo_icons/search.svg" alt="" />
          <input
            aria-label="Search connections"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setFilterOpen(false)
            }}
            placeholder="Search users"
          />
        </div>
        <div className="connections-heading">
          <h1>Connections</h1>
          {!query.trim() && (
            <div className="connections-filter-wrap">
              <button
                className="connections-filter-button"
                type="button"
                aria-label="Filter connections"
                aria-expanded={filterOpen}
                onClick={() => setFilterOpen(!filterOpen)}
              >
                <img src="/assets/logo_icons/solar_sort-linear.svg" alt="" />
              </button>
              {filterOpen && (
                <div className="connections-filter-menu action-dropdown">
                  {filters.map((option) => (
                    <button
                      key={option.label}
                      className={filter === option.value ? 'active' : ''}
                      type="button"
                      onClick={() => {
                        setFilter(option.value)
                        setFilterOpen(false)
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        {userId ? (
          <ConnectionList
            key={userId + ':' + debounced + ':' + filter}
            userId={userId}
            ownList={ownList}
            query={debounced}
            filter={filter}
            requests={requests.items}
            onSend={requests.send}
            onChanged={requests.clear}
          />
        ) : (
          <LoadingSkeleton label="Loading profile…" />
        )}
      </main>
    </div>
  )
}
