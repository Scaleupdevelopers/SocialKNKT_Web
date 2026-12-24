import { PostAttachmentPreview } from '../components/modals/PostAttachmentPreview'
import { PostComposerDialog, PostComposerUser, PostComposerEditor } from '../components/modals/PostComposerContent'
import { hasComposerContent, publishComposerPost } from '../components/modals/publishComposerPost'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AskShareModal } from '../components/modals/AskShareModal/AskShareModal'
import { AUTH_STORAGE_KEY } from '../utils/helper'
import { useQueryClient } from '@tanstack/react-query'
import { refreshPublishedFeeds } from '../utils/feedQueries'
import './Header.css'
import { useProfile } from '../context/ProfileContext'
import { toast } from 'react-toastify'
import { ConnectionRequestsPanel } from './ConnectionRequestsPanel'
import { NotificationsPanel } from './NotificationsPanel'
import { useHeaderCounts } from './useHeaderCounts'
import { useChatUnreadCount, useRefreshChatUnreadCount } from '../pages/chat/useChatUnreadCount'

const HeaderChatUpdates = lazy(() =>
  import('../pages/chat/useInboxUpdates').then(({ HeaderChatUpdates }) => ({ default: HeaderChatUpdates })),
)

const navigationItems = [
  {
    label: 'Home',
    path: '/home',
    icon: '/assets/logo_icons/home.svg',
  },
  {
    label: 'KNKT(n)',
    path: '/knkt',
    icon: '/assets/logo_icons/network.svg',
  },
  {
    label: 'Flicks',
    path: '/flicks',
    icon: '/assets/logo_icons/flick.svg',
  },
  {
    label: 'KNKTfund',
    path: '/knktfund',
    icon: '/assets/logo_icons/knktfund.svg',
  },
  {
    label: 'Profile',
    path: '/profile',
    icon: '/assets/logo_icons/profile_icon.svg',
  },
]

export function Header({ onQuestionCreated }) {
  const { profile, isLoading, authToken } = useProfile()
  const navigate = useNavigate()
  const location = useLocation()
  const [openPanel, setOpenPanel] = useState(null)
  const [isPostModalOpen, setIsPostModalOpen] = useState(false)
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false)
  const counts = useHeaderCounts()
  const chatUnreadCount = useChatUnreadCount()
  const refreshUnreadCount = useRefreshChatUnreadCount()
  // Chat already subscribes for inbox previews and read receipts.
  const listenForChatUpdates = authToken && import.meta.env.VITE_SOCKET_URL && !/^\/chat\/?$/.test(location.pathname)
  const headerRef = useRef(null)
  useEffect(() => {
    const close = (event) => {
      if (
        event.key === 'Escape' ||
        (event.type === 'pointerdown' && !headerRef.current?.contains(event.target))
      ) {
        setOpenPanel(null)
        setIsAccountMenuOpen(false)
      }
    }
    document.addEventListener('keydown', close)
    document.addEventListener('pointerdown', close)
    return () => {
      document.removeEventListener('keydown', close)
      document.removeEventListener('pointerdown', close)
    }
  }, [])

  const logout = () => {
    localStorage.removeItem(AUTH_STORAGE_KEY)
    window.dispatchEvent(new Event('auth-change'))
    setIsAccountMenuOpen(false)
    window.location.replace('/')
  }

  const isActive = (path) => {
    const currentPath = location.pathname.replace(/\/+$/, '')
    return currentPath === path || currentPath.startsWith(path + '/') ||
      (path === '/profile' && currentPath === '/edit-profile')
  }

  function renderAccountMenu() {
    return (
      <div className="account-menu">
        <div className="account-menu-profile">
          <img src={profile?.image || '/assets/logo_icons/profile_alt.avif'} alt="" />
          <div>
            {isLoading ? (
              <>
                <span className="header-profile-skeleton header-profile-skeleton-name" />
                <span className="header-profile-skeleton header-profile-skeleton-username" />
              </>
            ) : (
              <>
                <strong>{profile?.fullName}</strong>
                <span>{profile?.displayUsername}</span>
              </>
            )}
          </div>
        </div>
        <button
          className="account-view-profile"
          type="button"
          onClick={() => navigate('/profile')}
        >
          View Profile
        </button>
        <a href="/privacy" target="_blank" rel="noreferrer">
          Privacy Policy
        </a>
        <a href="/terms" target="_blank" rel="noreferrer">
          Terms of Service
        </a>
        <button className="account-logout" type="button" onClick={logout}>
          <img src="/assets/logo_icons/logoutIcon.svg" alt="" />
          <span>Log out</span>
        </button>
      </div>
    )
  }

  return (
    <header className={headerClass(location.pathname)} ref={headerRef}>
      {listenForChatUpdates && (
        <Suspense fallback={null}>
          <HeaderChatUpdates session={authToken} refresh={refreshUnreadCount} />
        </Suspense>
      )}
      <button
        className="site-header-logo"
        type="button"
        aria-label="Go to home"
        onClick={() => navigate('/home')}
      >
        <img src="/assets/logo_icons/app_logo.png" alt="SocialKNKT" />
      </button>

      <button
        className="header-new-post"
        type="button"
        onClick={() => setIsPostModalOpen(true)}
      >
        <img src="/assets/logo_icons/addpost.svg" alt="" />
        <span>New Post</span>
      </button>

      <nav className="header-navigation" aria-label="Primary navigation">
        {navigationItems.map((item) => (
          <button
            className={`header-nav-item ${item.combined ? 'header-nav-item-combined' : ''} ${isActive(item.path) ? 'is-active' : ''}`}
            type="button"
            key={item.label}
            aria-current={isActive(item.path) ? 'page' : undefined}
            onClick={() => navigate(item.path)}
          >
            <img src={item.icon} alt="" />
            {!item.combined && <span>{item.label}</span>}
          </button>
        ))}
      </nav>

      <div className="header-actions">
        <HeaderSearchControl />

        <span className="header-divider" aria-hidden="true" />

        <HeaderAction
          label="Messages"
          description={chatUnreadCount ? `${chatUnreadCount} unread ${chatUnreadCount === 1 ? 'conversation' : 'conversations'}` : undefined}
          current={isActive('/chat')}
          count={chatUnreadCount || undefined}
          icon="/assets/logo_icons/Chat.svg"
          onClick={() => navigate('/chat')}
        />
        <HeaderAction
          label="Connections"
          expanded={openPanel === 'connections'}
          icon="/assets/logo_icons/connection.svg"
          count={counts.connections || undefined}
          onClick={() => setOpenPanel(openPanel === 'connections' ? null : 'connections')}
        />
        <HeaderAction
          label="Notifications"
          expanded={openPanel === 'notifications'}
          icon="/assets/logo_icons/notification.svg"
          count={counts.notifications || undefined}
          onClick={() => setOpenPanel(openPanel === 'notifications' ? null : 'notifications')}
        />

        <button
          className="header-account"
          type="button"
          aria-label="Open account menu"
          onClick={() => setIsAccountMenuOpen(!isAccountMenuOpen)}
        >
          <span className="header-account-avatar">
            <img src={profile?.image || '/assets/logo_icons/profile_alt.avif'} alt="" />
          </span>
          <img
            className="header-account-chevron"
            src="/assets/logo_icons/dropdownHeader.svg"
            alt=""
          />
        </button>

        {isAccountMenuOpen && renderAccountMenu()}

        {openPanel === 'notifications' && (
          <NotificationsPanel
            key={authToken}
            onClose={() => setOpenPanel(null)}
          />
        )}
        {openPanel === 'connections' && (
          <ConnectionRequestsPanel key={authToken} />
        )}
      </div>

      {isPostModalOpen && (
        <PostComposerModal
          onClose={() => setIsPostModalOpen(false)}
          onQuestionCreated={onQuestionCreated}
        />
      )}
    </header>
  )
}

function HeaderAction({ label, description, icon, count, current, expanded, onClick }) {
  return (
    <button className="header-action" type="button" aria-label={label} aria-description={description}
      aria-current={current ? 'page' : undefined} aria-expanded={expanded} onClick={onClick}>
      <span className="header-action-icon">
        <img src={icon} alt="" />
        {count && <span className="header-badge">{count}</span>}
      </span>
    </button>
  )
}

function PostComposerModal({ onClose, onQuestionCreated }) {
  const { profile, isLoading, refreshProfile } = useProfile()
  const client = useQueryClient()
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false)
  const [profileType, setProfileType] = useState('Professional')
  const [postText, setPostText] = useState('')
  const [isAskShareOpen, setIsAskShareOpen] = useState(false)
  const [selectedFile, setSelectedFile] = useState(null)
  const [videoType, setVideoType] = useState('video')
  const [videoLink, setVideoLink] = useState('')
  const [isVideoLinkModalOpen, setIsVideoLinkModalOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const photoInputRef = useRef(null)
  const videoInputRef = useRef(null)
  const flickInputRef = useRef(null)
  const documentInputRef = useRef(null)
  const modalRef = useRef(null)

  const addOptions = [
    ['post_card_img.svg', 'Add a photo'],
    ['post_card_chat.svg', 'Create KNKT(n) Thread'],
    ['post_card_video.svg', 'Add flicks'],
    ['post_card_video.svg', 'Take a video'],
    ['post_card_video_link.svg', 'Add Video Link'],
    ['post_card_doc.svg', 'Add a document'],
  ]

  function selectAttachment(event, type = 'video') {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    event.currentTarget.value = ''
    setSelectedFile(file)
    setVideoType(type)
    setVideoLink('')
    setIsAddMenuOpen(false)
  }

  const handleAddOption = (label) => {
    setIsAddMenuOpen(false)
    if (label === 'Add a photo') photoInputRef.current?.click()
    if (label === 'Take a video') videoInputRef.current?.click()
    if (label === 'Add flicks') flickInputRef.current?.click()
    if (label === 'Add a document') documentInputRef.current?.click()
  }

  const handleSubmit = async (link = '') => {
    if (isSubmitting) return
    if (!hasComposerContent(postText, selectedFile, link)) {
      toast.error('Add text or an attachment before posting.')
      return
    }
    setIsSubmitting(true)
    try {
      const payload = await publishComposerPost({
        profileType, description: postText, file: selectedFile, link, videoType,
      })
      if (!payload) return
      refreshPublishedFeeds(client, payload.mediaType)
      void refreshProfile?.()
      onClose()
      toast.success('Post created successfully.')
    } catch (error) {
      toast.error(error.message || 'Unable to create post.')
    } finally {
      setIsSubmitting(false)
    }
  }

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (!modalRef.current?.contains(event.target)) {
        return
      }

      if (event.target.closest('.post-profile-selector, .post-modal-add, .post-add-menu')) {
        return
      }

      setIsAddMenuOpen(false)

    }

    document.addEventListener('mousedown', handleOutsideClick)

    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [postText])

  function renderVideoLink() {
    return (
      <>
        {isVideoLinkModalOpen && (
          <div
            className="header-video-link-backdrop"
            role="presentation"
            onClick={() => setIsVideoLinkModalOpen(false)}
          >
            <div
              className="header-video-link-modal"
              role="dialog"
              aria-modal="true"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                className="header-video-link-close"
                type="button"
                onClick={() => setIsVideoLinkModalOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
              <h2>Add Video Link</h2>
              <p>Paste a YouTube or video link to add it to your post.</p>
              <input
                autoFocus
                value={videoLink}
                onChange={(event) => setVideoLink(event.target.value)}
                placeholder="Enter video link"
              />
              <div className="header-video-link-actions">
                <button type="button" onClick={() => setIsVideoLinkModalOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSubmit(videoLink)}
                  disabled={!videoLink.trim() || isSubmitting}
                >
                  {isSubmitting ? 'Posting...' : 'Add Link'}
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }

  return (
    <>
      {!isAskShareOpen && !isVideoLinkModalOpen && <PostComposerDialog onClose={onClose}>
        <div ref={modalRef}>
          <PostComposerUser profile={profile} isLoading={isLoading} value={profileType} onChange={setProfileType} />
          <PostComposerEditor value={postText} onChange={setPostText} />

        <input
          ref={photoInputRef}
          type="file"
          aria-label="Choose photo"
          accept="image/*"
          hidden
          onChange={selectAttachment}
        />
        <input
          ref={videoInputRef}
          aria-label="Choose video"
          type="file"
          accept="video/*"
          hidden
          onChange={selectAttachment}
        />
        <input
          ref={flickInputRef}
          aria-label="Choose flick"
          type="file"
          accept="video/*"
          hidden
          onChange={(event) => selectAttachment(event, 'flicks')}
        />
        <input
          ref={documentInputRef}
          type="file"
          accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
          hidden
          onChange={selectAttachment}
        />

        <div className="post-modal-actions">
          <button
            className="post-modal-add"
            type="button"
            disabled={isSubmitting}
            onClick={() => setIsAddMenuOpen(!isAddMenuOpen)}
          >
            Add
            <img src="/assets/logo_icons/postadddropdown.svg" alt="" />
          </button>

          {isAddMenuOpen && (
            <div className="post-add-menu action-dropdown action-dropdown-add">
              {addOptions
                .filter(
                  ([, label]) => label !== 'Add a document' || profileType !== 'Personal',
                )
                .map(([icon, label]) => (
                  <button
                    type="button"
                    key={label}
                    onClick={() => {
                      if (label === 'Create KNKT(n) Thread') {
                        setIsAddMenuOpen(false)
                        setIsAskShareOpen(true)
                      } else if (
                        label === 'Add a photo' ||
                        label === 'Take a video' ||
                        label === 'Add flicks' ||
                        label === 'Add a document'
                      ) {
                        handleAddOption(label)
                      } else if (label === 'Add Video Link') {
                        setIsVideoLinkModalOpen(true)
                        setIsAddMenuOpen(false)
                      }
                    }}
                  >
                    <img src={`/assets/logo_icons/${icon}`} alt="" />
                    {label}
                  </button>
                ))}
            </div>
          )}

          <button
            className="post-modal-submit"
            type="button"
            onClick={() => handleSubmit()}
            disabled={isSubmitting}
            aria-busy={isSubmitting}
          >
            {!isSubmitting && <img src="/assets/logo_icons/Send.svg" alt="" />}
            {isSubmitting ? 'Posting...' : 'Post'}
          </button>
        </div>
        {selectedFile && (
          <PostAttachmentPreview file={selectedFile} onRemove={() => setSelectedFile(null)} isSubmitting={isSubmitting} />
        )}
        </div>
      </PostComposerDialog>}
      {isAskShareOpen && (
        <AskShareModal
          onClose={() => setIsAskShareOpen(false)}
          onCreated={() => {
            onQuestionCreated?.()
            onClose()
          }}
        />
      )}
      {renderVideoLink()}
    </>
  )
}

function HeaderSearch({ search, focusAfterClear }) {
  const navigate = useNavigate()
  const params = new URLSearchParams(search)
  const [value, setValue] = useState(params.get('q') || '')
  const inputRef = useRef(null)
  useEffect(() => {
    if (!focusAfterClear.current) return
    focusAfterClear.current = false
    inputRef.current?.focus()
  }, [focusAfterClear])

  function submit(event) {
    event.preventDefault()
    const type = params.get('type') || 'all'
    navigate('/search?' + new URLSearchParams({ q: value.trim(), type }))
  }

  function clear() {
    setValue('')
    if (!params.has('q')) {
      inputRef.current?.focus()
      return
    }

    params.delete('q')
    // Updating the URL remounts the input, so restore focus on the new field.
    focusAfterClear.current = true
    navigate({ search: params.toString() }, { replace: true })
  }

  return (
    <form className="header-search-form" role="search" onSubmit={submit}>
      <button type="submit" aria-label="Submit search">
        <img src="/assets/logo_icons/search.svg" alt="" />
      </button>
      <input
        ref={inputRef}
        type="search"
        aria-label="Search people, posts and media"
        placeholder="Search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        maxLength={200}
      />
      {value && (
        <button
          type="button"
          className="header-search-clear"
          aria-label="Clear search"
          onClick={clear}
        >
          <span aria-hidden="true" />
        </button>
      )}
    </form>
  )
}

function headerClass(pathname) {
  return pathname.replace(/\/+$/, '') === '/search'
    ? 'site-header site-header-searching'
    : 'site-header'
}

function HeaderSearchControl() {
  const location = useLocation()
  const navigate = useNavigate()
  const focusAfterClear = useRef(false)
  if (location.pathname.replace(/\/+$/, '') === '/search')
    return <HeaderSearch key={location.search} search={location.search} focusAfterClear={focusAfterClear} />
  return (
    <button
      className="header-search"
      type="button"
      aria-label="Search"
      onClick={() => navigate('/search')}
    >
      <img src="/assets/logo_icons/search.svg" alt="" />
    </button>
  )
}
