import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'react-toastify'
import { ProfileBlockConfirmation } from '../../components/modals/ProfileBlockConfirmation'
import { ReportPostModal } from '../../components/modals/ReportPostModal/ReportPostModal'
import '../settings/Settings.css'
import { Header } from '../../layouts/Header'
import { AutoLoadMore, LoadingSkeleton } from '../../components/common/RequestState'
import { useProfile } from '../../context/ProfileContext'
import { blockUser, createChatRoom, getChatRooms, reportUser, searchChatUsers } from '../../action/action'
import { compareMessages, formatInboxTime, formatTime, itemId, userName } from './chatModel'
import { useChatInbox } from './useChatInbox'
import { useChatList } from './useChatList'
import { useChatFavorites } from './useChatFavorites'
import { useInboxUpdates } from './useInboxUpdates'
import { CHAT_MESSAGE_LIMIT, useConversation } from './useConversation'
import { ChatMessageBody, ChatPhotoAttachment } from './ChatPhoto'
import { isChatPhoto } from './chatPhotoUrl.js'
import { usePhotoDraft } from './usePhotoDraft'
import './Chat.css'

const loadEmojiPicker = () => import('./ChatEmojiPicker')
const ChatEmojiPicker = lazy(loadEmojiPicker)

function useDismissOnOutsidePress(open, setOpen) {
  const boundary = useRef(null)
  useEffect(() => {
    if (!open) return
    function dismiss(event) {
      if (!event.composedPath().includes(boundary.current)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss, true)
    return () => document.removeEventListener('pointerdown', dismiss, true)
  }, [open, setOpen])
  return boundary
}

function Avatar({ user }) {
  return (
    <img
      className="chat-avatar"
      src={user?.image || '/assets/logo_icons/profile_alt.avif'}
      alt=""
    />
  )
}
function ListFeedback({ list, empty }) {
  return (
    <>
      {list.loading && !list.items.length && <p className="chat-loading" role="status" aria-label="Loading…">Loading…</p>}
      {list.error && (
        <p role="alert">
          Unable to load. <button onClick={list.loadMore}>Retry</button>
        </p>
      )}
      {empty && !list.loading && !list.error && !list.items.length && (
        <p className="chat-empty">{empty}</p>
      )}
      <AutoLoadMore
        hasMore={list.more}
        loading={list.loading}
        error={list.error}
        onLoadMore={list.loadMore}
        label="Chat list pagination"
      />
    </>
  )
}

function NewConversation({ onSelect, query, existingUsers }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const mounted = useRef(true)
  const lock = useRef(false)
  const users = useChatList((page) => searchChatUsers(query.trim(), page), query)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  async function start(user) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(false)
    try {
      let id = user.roomId
      if (!id) id = itemId((await createChatRoom(itemId(user))).data)
      if (mounted.current) onSelect({ id, user: { ...user, id: itemId(user) } })
    } catch {
      // Creation can race with another tab. Recover an existing room without creating twice.
      try {
        const response = await getChatRooms()
        const room = response.data.find((r) => itemId(r.user) === itemId(user))
        if (!room) throw new Error('No room')
        if (mounted.current) onSelect(room)
      } catch {
        if (mounted.current) setError(true)
      }
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <section className="chat-new" aria-label="New conversation">
      {users.items
        .filter((user) => !existingUsers.includes(itemId(user)))
        .map((user) => (
          <button
            className="chat-room"
            key={itemId(user)}
            disabled={busy}
            onClick={() => start(user)}
          >
            <Avatar user={user} />
            <span>
              {userName(user)}
              <small>@{user.username}</small>
            </span>
          </button>
        ))}
      {error && (
        <p role="alert">Could not start this conversation. Select the person to retry.</p>
      )}
      <ListFeedback
        list={users}
        empty={existingUsers.length ? null : 'No connections found.'}
      />
    </section>
  )
}

function Conversation({ room, userId, onBack, onRoomsChanged, favorite, onFavorite, liveReceipt, draft, setDraft }) {
  const [blockedHere, setBlockedHere] = useState(false)
  const blockedBy = room.blockedBy || (blockedHere ? userId : null)
  const chat = useConversation(room.id, userId, Boolean(blockedBy), onRoomsChanged)
  const attachment = usePhotoDraft(chat, blockedBy)
  const [peerRead, setPeerRead] = useState(null)
  const liveRead = liveReceipt?.roomId === room.id && liveReceipt.readerUserId === itemId(room.user)
    ? chat.messages.find((message) => itemId(message) === liveReceipt.lastReadMessageId)
    : null
  useEffect(() => {
    const saved = room.peerLastReadMessageId && room.peerLastReadMessageCreatedAt != null
      ? { id: room.peerLastReadMessageId, createdAt: room.peerLastReadMessageCreatedAt }
      : null
    setPeerRead((previous) => [saved, liveRead].reduce((latest, position) =>
      position && (!latest || compareMessages(position, latest) > 0) ? position : latest, previous))
  }, [room.peerLastReadMessageId, room.peerLastReadMessageCreatedAt, liveRead])
  const [messageQuery, setMessageQuery] = useState('')
  const end = useRef(null)
  const optionsTrigger = useRef(null)
  const lastId = itemId(chat.messages.at(-1))
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [lastId, attachment.sending, chat.pending])
  function submit(event) {
    event.preventDefault()
    if (attachment.photo) attachment.send()
    else if (chat.send(draft)) setDraft('')
  }
  return (
    <section
      className="chat-conversation"
      aria-label={`Conversation with ${userName(room.user)}`}
    >
      <ConversationHeader
        user={room.user}
        favorite={favorite}
        onFavorite={onFavorite}
        canBlock={!blockedBy}
        onBlocked={() => {
          setBlockedHere(true)
          onRoomsChanged()
        }}
        onBack={onBack}
        menuTrigger={optionsTrigger}
        query={messageQuery}
        setQuery={setMessageQuery}
      />
      <ConversationHistory uploading={attachment.sending && attachment.photo} chat={chat} userId={userId} peerRead={peerRead} end={end} query={messageQuery} />
      <ConversationComposer
        room={{ ...room, blockedBy }}
        userId={userId}
        chat={chat}
        draft={draft}
        setDraft={setDraft}
        attachment={attachment}
        submit={submit}
      />
    </section>
  )
}

function ConversationHeader({
  user,
  favorite,
  onFavorite,
  canBlock,
  onBlocked,
  onBack,
  query,
  setQuery,
  menuTrigger,
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuBoundary = useDismissOnOutsidePress(menuOpen, setMenuOpen)
  const [searchOpen, setSearchOpen] = useState(false)
  const [moderation, setModeration] = useState(null)
  function openModeration(action) {
    setMenuOpen(false)
    setModeration(action)
  }
  function closeModeration() {
    setModeration(null)
    menuTrigger.current?.focus()
  }
  return (
    <>
      <div className="chat-title chat-conversation-title">
        <button className="chat-back" aria-label="Back to conversations" onClick={onBack}>
          Back
        </button>
        <div className="chat-identity">
          <Avatar user={user} />
          <div className="chat-identity-text">
            <strong>@{user.username || userName(user)}</strong>
            <span>{userName(user)}</span>
          </div>
        </div>
        <div className="chat-header-actions">
          <button type="button" className="chat-favorite" aria-label="Favorite chat"
            aria-pressed={favorite} disabled={!onFavorite} onClick={onFavorite}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
              <path d="M12 2 15 8.5 22 9.4 16.9 14.4 18.1 21.5 12 18.1 5.9 21.5 7.1 14.4 2 9.4 9 8.5Z"
                stroke="currentColor"
                strokeWidth="2" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            className="chat-icon-button"
            aria-label="Search messages"
            aria-expanded={searchOpen}
            onClick={() => {
              setSearchOpen(!searchOpen)
              setQuery('')
            }}
          >
            <img src="/assets/logo_icons/chat-search.svg" alt="" />
          </button>
          <div
            ref={menuBoundary}
            className="chat-menu-wrap"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setMenuOpen(false)
                menuTrigger.current?.focus()
              }
            }}
          >
            <button
              ref={menuTrigger}
              className="chat-icon-button"
              aria-label="Conversation options"
              aria-expanded={menuOpen}
              aria-haspopup="true"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <img src="/assets/logo_icons/chat-more.svg" alt="" />
            </button>
            {menuOpen && (
              <div className="profile-more-menu chat-options action-dropdown">
                <button type="button" onClick={() => openModeration('report')}>
                  <img src="/assets/logo_icons/report.svg" alt="" />
                  Report
                </button>
                {canBlock && (
                  <button className="action-dropdown-danger" type="button" onClick={() => openModeration('block')}>
                    <span className="profile-block-icon" aria-hidden="true" />
                    Block
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      {moderation === 'report' && createPortal(
        <ReportPostModal
          postId={itemId(user)}
          contentLabel="User"
          reportAction={reportUser}
          onClose={closeModeration}
        />, document.body,
      )}
      {moderation === 'block' && createPortal(
        <ChatBlockDialog user={user} onClose={closeModeration} onBlocked={onBlocked} />,
        document.body,
      )}
      {searchOpen && (
        <div className="chat-message-search">
          <input
            autoFocus
            aria-label="Search loaded messages"
            placeholder="Search loaded messages"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
    </>
  )
}

function ChatBlockDialog({ user, onClose, onBlocked }) {
  const lock = useRef(false)
  const [isBlocking, setIsBlocking] = useState(false)
  const [blockError, setBlockError] = useState('')
  function close() {
    if (!lock.current) onClose()
  }
  async function confirm() {
    if (lock.current) return
    lock.current = true
    setIsBlocking(true)
    setBlockError('')
    try {
      await blockUser(itemId(user), true)
    } catch {
      lock.current = false
      setIsBlocking(false)
      setBlockError('Unable to block this user. Please try again.')
      return
    }
    toast.success('User blocked successfully.')
    onBlocked()
    onClose()
  }
  return <ProfileBlockConfirmation profile={{ fullName: userName(user) }} actions={{
    closeBlockConfirmation: close, handleBlockUser: confirm, isBlocking, blockError,
  }} />
}

function ConversationEmptyState({ chat, searching, hasMatches, uploading }) {
  if (chat.loading || chat.error || hasMatches) return null
  if (searching) return <p className="chat-empty" role="status">No matching messages.</p>
  if (uploading || chat.pending) return null
  return <p className="chat-empty">Start your conversation.</p>
}

function ConversationHistory({ uploading, chat, userId, peerRead, end, query }) {
  const history = useRef(null)
  const scrollAnchor = useRef(null)
  const searchTerm = query.toLowerCase()
  const matchingMessages = searchTerm
    ? chat.messages.filter((message) => String(message.message).toLowerCase().includes(searchTerm))
    : chat.messages
  function loadOlder() {
    if (chat.loading || scrollAnchor.current !== null) return
    const element = history.current
    scrollAnchor.current = element.scrollHeight - element.scrollTop
    chat.loadMore()
  }
  useLayoutEffect(() => {
    if (chat.loading || scrollAnchor.current === null) return
    history.current.scrollTop = history.current.scrollHeight - scrollAnchor.current
    scrollAnchor.current = null
  }, [chat.messages, chat.loading, chat.error])
  return (
    <div ref={history} className="chat-history" aria-label="Messages">
      <AutoLoadMore
        hasMore={chat.more && !query}
        loading={chat.loading}
        error={chat.error}
        onLoadMore={loadOlder}
        label="Older messages pagination"
      />
      {chat.loading && !chat.messages.length && <LoadingSkeleton label="Loading messages…" variant="chat-history" count={5} />}
      {chat.error && (
        <p role="alert">
          Unable to load messages. <button onClick={loadOlder}>Retry</button>
        </p>
      )}
      <ConversationEmptyState chat={chat} searching={Boolean(searchTerm)}
        hasMatches={matchingMessages.length > 0} uploading={uploading} />
      {matchingMessages.map((message) => (
        <article
          className={`chat-message ${message.userId === userId ? 'chat-mine' : ''}`}
          key={itemId(message)}
        >
          <ChatMessageBody text={message.message} />
          <time>
            {formatTime(message.createdAt)}
            {userId && message.userId === userId && (
              <span className="chat-message-receipt">
                {peerRead && compareMessages(message, peerRead) <= 0 ? 'Read' : 'Sent'}
              </span>
            )}
          </time>
        </article>
      ))}
      {uploading && (
        <article className="chat-message chat-mine">
          <img className="chat-photo" src={uploading.preview} alt="Outgoing photo" />
          <small role="status">Sending…</small>
        </article>
      )}
      {chat.pending && (
        <article className="chat-message chat-mine">
          <ChatMessageBody text={chat.pending.text} />
          <small role="status">{chat.uncertain ? 'Delivery unconfirmed' : 'Sending…'}</small>
        </article>
      )}
      <div ref={end} />
    </div>
  )
}

function ConversationComposer({ room, userId, chat, draft, setDraft, submit, attachment }) {
  const [emojiOpen, setEmojiOpen] = useState(false)
  const emojiBoundary = useDismissOnOutsidePress(emojiOpen, setEmojiOpen)
  useEffect(() => {
    void loadEmojiPicker().catch(() => {})
  }, [])
  const [emojiError, setEmojiError] = useState('')
  const emojiTrigger = useRef(null)
  const inputRef = useRef(null)
  const busy = attachment.sending || Boolean(chat.pending)
  function restoreDraft() {
    const text = chat.restoreDraft()
    if (isChatPhoto(text)) attachment.restore(text)
    else setDraft(text)
  }
  return room.blockedBy ? (
    <div className="chat-blocked">
      <strong>
        {room.blockedBy === userId
          ? 'You Blocked this User'
          : `${userName(room.user)} Blocked You`}
      </strong>
      <p>
        {room.blockedBy === userId
          ? 'You cannot chat with this user. Unblock them in Settings to resume the conversation.'
          : 'You cannot chat with this user.'}
      </p>
    </div>
  ) : (
    <>
      {chat.uncertain && (
        <div className="chat-notice" role="alert">
          Delivery could not be confirmed. Check messages before sending again; resending may
          duplicate your message.
          <button disabled={chat.loading} onClick={chat.refresh}>
            Check delivery
          </button>
          <button onClick={restoreDraft}>Restore draft</button>
        </div>
      )}
      {attachment.error && <p className="chat-notice" role="alert">{attachment.error}</p>}
      <form className="chat-composer" onSubmit={submit}>
        {attachment.photo && !attachment.sending && (
          <div className="chat-photo-draft">
            <div className="chat-photo-thumbnail">
              <img src={attachment.photo.preview} alt="Selected photo" />
              <button type="button" aria-label="Remove selected photo" onClick={() => {
                attachment.remove()
                inputRef.current?.focus()
              }}>×</button>
            </div>
            {draft.trim() && <small>Photo sends first. Your text stays in the draft.</small>}
          </div>
        )}
        <div className="chat-composer-tools" ref={emojiBoundary}>
          <button
            type="button"
            className="chat-icon-button"
            ref={emojiTrigger}
            aria-label="Choose emoji"
            aria-expanded={emojiOpen}
            disabled={busy}
            onClick={() => {
              setEmojiError('')
              setEmojiOpen(!emojiOpen)
            }}
          >
            <img src="/assets/logo_icons/chat-emoji.svg" alt="" />
          </button>
          <ChatPhotoAttachment disabled={busy || !chat.connected} onSelect={file => {
            setEmojiOpen(false)
            attachment.select(file)
          }} />
          {emojiOpen && !busy && (
            <div className="chat-emoji-menu" aria-label="Emojis" onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setEmojiOpen(false)
                emojiTrigger.current?.focus()
              }
            }}>
              <Suspense fallback={<div className="chat-emoji-placeholder" aria-hidden="true" />}>
                <ChatEmojiPicker onSelect={(emoji) => {
                  if (!emoji || draft.length + emoji.length > CHAT_MESSAGE_LIMIT) {
                    setEmojiError('Message is too long to add this emoji.')
                    return
                  }
                  setDraft(draft + emoji)
                  setEmojiOpen(false)
                  inputRef.current?.focus()
                }} />
              </Suspense>
              {emojiError && <p role="alert">{emojiError}</p>}
            </div>
          )}
        </div>
        <input
          ref={inputRef}
          aria-label="Message"
          placeholder="Message"
          maxLength={CHAT_MESSAGE_LIMIT}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={busy}
        />
        <button
          className="chat-send"
          type="submit"
          aria-label="Send message"
          disabled={(!draft.trim() && !attachment.photo) || !chat.connected || busy}
        >
          <img src="/assets/logo_icons/chat-send.svg" alt="" />
        </button>
      </form>
    </>
  )
}

export function Chat() {
  const { profile, authToken } = useProfile()
  const userId = itemId(profile)
  const session = authToken ?? userId
  return <ChatInbox key={session} session={session} userId={userId} />
}

function ChatInbox({ session, userId }) {
  const rooms = useChatInbox()
  const [liveReceipt, setLiveReceipt] = useState(null)
  useInboxUpdates(session, { refresh: rooms.refresh, onRead: setLiveReceipt })
  const [selected, setSelected] = useState(null)
  const [drafts, setDrafts] = useState(() => new Map())
  const [query, setQuery] = useState('')
  const room = rooms.items.find((r) => r.id === selected?.id) || selected
  const { isFavorite, toggleFavorite } = useChatFavorites(rooms)

  function updateDraft(roomId, text) {
    setDrafts((previous) => {
      const next = new Map(previous)
      if (text) next.set(roomId, text)
      else next.delete(roomId)
      return next
    })
  }

  const shown = rooms.items.filter((r) =>
    `${userName(r.user)} ${r.user?.username}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  ).sort((a, b) => Number(isFavorite(b)) - Number(isFavorite(a)))

  return (
    <div className="chat-page">
      <Header />
      <main className={`chat-shell ${room ? 'chat-selected' : ''}`}>
        <aside className="chat-sidebar">
          <div className="chat-title">
            <h1>All Messages</h1>
          </div>
          <div className="chat-search">
            <img src="/assets/logo_icons/chat-search-field.svg" alt="" />
            <input
              aria-label="Search chat"
              placeholder="Search chat"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="chat-rooms">
            {shown.map((r) => (
              <button
                className={`chat-room ${room?.id === r.id ? 'active' : ''}`}
                key={r.id}
                aria-pressed={room?.id === r.id}
                onClick={() => setSelected(r)}
              >
                <Avatar user={r.user} />
                <span className="chat-room-copy">
                  <span className="chat-room-heading">
                    <strong>{userName(r.user)}</strong>
                    <time>{formatInboxTime(r.lastMessageTime)}</time>
                  </span>
                  <span className="chat-room-preview">
                    <small className="chat-room-message">{isChatPhoto(r.lastMessage) ? 'Photo' : r.lastMessage || 'Start a conversation'}</small>
                    {r.lastMessage && (r.unread ?? (r.readBy !== userId)) && room?.id !== r.id && (
                      <small className="chat-unread">Unread</small>
                    )}
                  </span>
                </span>
              </button>
            ))}
            {query.trim() ? (
              <NewConversation
                query={query}
                existingUsers={shown.map((r) => itemId(r.user))}
                onSelect={(next) => {
                  setSelected(next)
                  setQuery('')
                  rooms.refresh()
                }}
              />
            ) : (
              <ListFeedback
                list={rooms}
                empty="No messages yet. Search for a connection to start a conversation."
              />
            )}
          </div>
        </aside>
        {room ? (
          <Conversation
            key={room.id}
            room={room}
            draft={drafts.get(room.id) ?? ''}
            setDraft={(text) => updateDraft(room.id, text)}
            userId={userId}
            favorite={isFavorite(room)}
            liveReceipt={liveReceipt}
            onFavorite={userId ? () => toggleFavorite(room) : undefined}
            onRoomsChanged={rooms.refresh}
            onBack={() => {
              setSelected(null)
              rooms.refresh()
            }}
          />
        ) : (
          <section className="chat-placeholder">
            <h2>Your messages</h2>
            <p>Select a conversation or start a new message.</p>
          </section>
        )}
      </main>
    </div>
  )
}
