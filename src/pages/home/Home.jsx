import { PostAttachmentPreview } from '../../components/modals/PostAttachmentPreview'
import { useEffect, useRef, useState } from 'react'
import { AskShareModal } from '../../components/modals/AskShareModal/AskShareModal'
import { createPost, uploadFile } from '../../action/action'
import { createPdfThumbnail } from '../../utils/pdfThumbnail'
import { toast } from 'react-toastify'
import { Header } from '../../layouts/Header'
import { FlicksSection } from './components/FlicksSection'
import { PostCard } from './components/PostCard'
import { ProfileCard } from './components/ProfileCard'
import { SidebarMenu } from './components/SidebarMenu'
import './Home.css'
import { useProfile } from '../../context/ProfileContext'
import { Link, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { flickFeedKey, homeFeedKey, patchFeedPost, refreshPublishedFeeds, removeFeedPost, useFeed, useFeedItems, usePostDetail } from '../../utils/feedQueries'
import { readAuth } from '../../utils/helper'

const POSTS_BEFORE_FLICKS = 5

const professionalIcon = '/assets/logo_icons/Professional.svg'
const profileTypeIcons = {
  Professional: professionalIcon,
  Personal: '/assets/logo_icons/personal.svg',
  Both: '/assets/logo_icons/personal-professional.webp',
}
const dropdownIcon = '/assets/logo_icons/postadddropdown.svg'

async function uploadComposerMedia(file, link) {
  if (link.trim()) {
    return { media: link.trim(), thumbnail: link.trim() }
  }
  if (!file) return {}

  const media = await uploadFile(file)
  const extension = file.name.split('.').pop().toLowerCase()
  if (file.type !== 'application/pdf' && extension !== 'pdf') return { media }

  const thumbnailBlob = await createPdfThumbnail(file)
  const thumbnail = await uploadFile(thumbnailBlob, 'png', 'image/png')
  return { media, thumbnail }
}

function composerMediaType(file, link, videoType) {
  if (link.trim()) return 'link'
  if (!file) return undefined
  if (file.type.startsWith('video/')) return videoType
  return file.type.startsWith('image/') ? 'image' : 'document'
}

const addOptions = [
  ['post_card_img.svg', 'Add a photo'],
  ['post_card_chat.svg', 'Create KNKT(n) Thread'],
  ['post_card_video.svg', 'Add flicks'],
  ['post_card_video.svg', 'Take a video'],
  ['post_card_video_link.svg', 'Add Video Link'],
  ['post_card_doc.svg', 'Add a document'],
]

function PostSkeleton() {
  return (
    <article className="feed-post feed-post-skeleton" aria-label="Loading post">
      <div className="post-skeleton-author">
        <span className="post-skeleton-avatar" />

        <div className="post-skeleton-author-copy">
          <span className="post-skeleton-line post-skeleton-name" />
          <span className="post-skeleton-line post-skeleton-meta" />
        </div>
      </div>

      <span className="post-skeleton-line post-skeleton-content" />
      <span className="post-skeleton-media" />

      <div className="post-skeleton-actions">
        <span className="post-skeleton-action" />
        <span className="post-skeleton-action" />
        <span className="post-skeleton-action" />
      </div>
    </article>
  )
}

function EmptyFeedState() {
  return (
    <div className="empty-feed-state">
      <img src="/assets/logo_icons/empty-posts.webp" alt="" />
      <h2>Explore and Connect</h2>
      <p>
        Looks like you've just joined KNKT. Connect with people
        <br />
        whose content you find intriguing.
      </p>
    </div>
  )
}

export function Home() {
  const [searchParams] = useSearchParams()
  const postId = searchParams.get('postId')
  const client = useQueryClient()
  const isDetail = postId !== null
  const feed = useFeed(homeFeedKey, { enabled: !isDetail })
  const detail = usePostDetail(postId)
  const preview = useFeed(flickFeedKey, { enabled: !isDetail })
  const items = useFeedItems(feed.data)
  const posts = isDetail ? (detail.data ? [detail.data] : []) : items
  const flicks = preview.data?.pages[0] || []
  const feedEndRef = useRef(null)
  const canLoadMore = !isDetail && feed.hasNextPage && !feed.isFetching && !feed.isFetchNextPageError
  const { fetchNextPage } = feed

  useEffect(() => {
    if (!canLoadMore) return
    const observer = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) void fetchNextPage({ cancelRefetch: false })
    }, { rootMargin: '280px' })
    observer.observe(feedEndRef.current)
    return () => observer.disconnect()
  }, [canLoadMore, fetchNextPage, feed.data])

  const retry = () => {
    if (isDetail) void detail.refetch()
    else if (feed.isFetchNextPageError) void fetchNextPage({ cancelRefetch: false })
    else void feed.refetch()
  }

  return (
    <main className="home-page">
      <Header />

      <div className="home-layout">
        <aside className="home-left-column">
          <ProfileCard />
          <SidebarMenu />
        </aside>

        <section className="home-feed" aria-label="Home feed">
          {postId === null ? <CreatePost /> : <Link to="/home">Back to feed</Link>}
          <div className="feed-posts">
            <FeedPosts
              loading={isDetail ? detail.isPending : feed.isPending}
              error={isDetail ? detail.isError : feed.isError}
              posts={posts}
              flicksSection={!isDetail && (flicks.length > 0 || preview.isError) && (
                <FlicksSection key="home-flicks" flicks={flicks} isLoading={preview.isPending}
                  onRetry={preview.isError ? () => void preview.refetch() : undefined} />
              )}
              onRetry={retry}
              onDeleted={id => removeFeedPost(client, id, isDetail ? null : homeFeedKey)}
              onPostChanged={(id, fields) => patchFeedPost(client, id, fields)}
            />
            <div ref={feedEndRef} className="feed-end-marker" aria-hidden="true" />
            {feed.isFetchingNextPage && !isDetail && <PostSkeleton />}
          </div>
        </section>
      </div>
    </main>
  )
}

function FeedPosts({ loading, error, posts, flicksSection, onRetry, onDeleted, onPostChanged }) {
  const cards = loading ? [] : posts.map((post, index) => (
    <PostCard key={post._id || post.id} post={post} onDeleted={onDeleted} onPostChanged={onPostChanged} deferMedia={index > 0} />
  ))
  if (flicksSection) cards.splice(POSTS_BEFORE_FLICKS, 0, flicksSection)

  return (
    <>
      {loading && <PostSkeleton />}
      {error && (
        <div role="alert">
          Unable to load this post or feed. It may no longer be available.{' '}
          <button onClick={onRetry}>Retry</button>
        </div>
      )}
      {!loading && !error && posts.length === 0 && !flicksSection && <EmptyFeedState />}
      {cards}
    </>
  )
}

export function CreatePost() {
  const { profile, isLoading, refreshProfile } = useProfile()
  const client = useQueryClient()
  const [profileType, setProfileType] = useState('Professional')
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false)
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false)
  const [isAskShareOpen, setIsAskShareOpen] = useState(false)
  const [isEditorFocused, setIsEditorFocused] = useState(false)
  const [postText, setPostText] = useState('')
  const [selectedFile, setSelectedFile] = useState(null)
  const [videoType, setVideoType] = useState('video')
  const [videoLink, setVideoLink] = useState('')
  const [isVideoLinkModalOpen, setIsVideoLinkModalOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const editorRef = useRef(null)
  const createPostRef = useRef(null)
  const photoInputRef = useRef(null)
  const videoInputRef = useRef(null)
  const flickInputRef = useRef(null)
  const documentInputRef = useRef(null)

  function selectAttachment(event, type = 'video') {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    event.currentTarget.value = ''
    setSelectedFile(file)
    setVideoType(type)
    setVideoLink('')
    setIsAddMenuOpen(false)
  }

  const handlePost = async (linkOverride = videoLink) => {
    if (isSubmitting) return
    const link = typeof linkOverride === 'string' ? linkOverride : ''
    setIsSubmitting(true)
    const token = readAuth()?.token
    try {
      const payload = {
        postType: profileType === 'Professional' ? 1 : profileType === 'Personal' ? 2 : 3,
        description: postText,
        mediaType: composerMediaType(selectedFile, link, videoType),
      }
      Object.assign(payload, await uploadComposerMedia(selectedFile, link))
      if (token !== readAuth()?.token) return
      await createPost(payload)
      if (token !== readAuth()?.token) return
      refreshPublishedFeeds(client, payload.mediaType)
      void refreshProfile?.()
      setPostText('')
      setSelectedFile(null)
      setVideoLink('')
      toast.success('Post created successfully.')
    } catch (error) {
      toast.error(error.message || 'Unable to create post.')
    } finally {
      setIsSubmitting(false)
    }
  }

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (createPostRef.current?.contains(event.target)) {
        return
      }

      setIsProfileMenuOpen(false)
      setIsAddMenuOpen(false)

      if (!postText.trim()) {
        setIsEditorFocused(false)
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)

    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [postText])

  function renderComposerUser() {
    return (
      <div className="feed-user-row">
        <img src={profile?.image || '/assets/logo_icons/profile_alt.avif'} alt="" />
        <div>
          <h2>
            {isLoading ? (
              <span className="profile-skeleton-line profile-skeleton-create-name" />
            ) : (
              profile?.fullName
            )}
          </h2>
          <ProfileTypeSelector
            value={profileType}
            isOpen={isProfileMenuOpen}
            onToggle={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
            onSelect={(type) => {
              setProfileType(type)
              setIsProfileMenuOpen(false)
            }}
          />
        </div>
      </div>
    )
  }

  function renderVideoLink() {
    return (
      <>
        {isVideoLinkModalOpen && (
          <div
            className="video-link-modal-backdrop"
            role="presentation"
            onClick={() => setIsVideoLinkModalOpen(false)}
          >
            <div
              className="video-link-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="video-link-title"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                className="video-link-modal-close"
                type="button"
                onClick={() => setIsVideoLinkModalOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
              <h2 id="video-link-title">Add Video Link</h2>
              <p>Paste a YouTube or video link to add it to your post.</p>
              <input
                autoFocus
                value={videoLink}
                onChange={(event) => setVideoLink(event.target.value)}
                placeholder="Enter video link"
              />
              <div className="video-link-modal-actions">
                <button type="button" onClick={() => setIsVideoLinkModalOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handlePost(videoLink)}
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
    <section ref={createPostRef} className="create-post">
      {renderComposerUser()}
      <div className="post-editor">
        <textarea
          ref={editorRef}
          placeholder={isEditorFocused ? '' : 'What new with you?'}
          aria-label="Post content"
          value={postText}
          onChange={(event) => setPostText(event.target.value)}
          onFocus={() => setIsEditorFocused(true)}
        />
        {!isEditorFocused && (
          <button
            className="post-editor-edit"
            type="button"
            aria-label="Edit post"
            onClick={() => {
              setIsEditorFocused(true)
              editorRef.current?.focus()
            }}
          >
            <img src="/assets/logo_icons/editPost.svg" alt="" />
          </button>
        )}
      </div>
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
      <div className="create-post-actions">
        <div className="home-add-wrapper">
          <button type="button" disabled={isSubmitting} onClick={() => setIsAddMenuOpen(!isAddMenuOpen)}>
            Add
            <img className="post-add-dropdown" src={dropdownIcon} alt="" />
          </button>
          {isAddMenuOpen && (
            <AddContentMenu
              showDocument={profileType !== 'Personal'}
              onCreateThread={() => {
                setIsAddMenuOpen(false)
                setIsAskShareOpen(true)
              }}
              onPhoto={() => photoInputRef.current?.click()}
              onVideo={() => videoInputRef.current?.click()}
              onFlick={() => flickInputRef.current?.click()}
              onDocument={() => {
                setIsAddMenuOpen(false)
                documentInputRef.current?.click()
              }}
              onVideoLink={() => {
                setIsVideoLinkModalOpen(true)
                setIsAddMenuOpen(false)
              }}
            />
          )}
        </div>
        <button
          className="post-button"
          type="button"
          onClick={() => handlePost()}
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
      {isAskShareOpen && <AskShareModal onClose={() => setIsAskShareOpen(false)} />}
      {renderVideoLink()}
    </section>
  )
}

function ProfileTypeSelector({ value, isOpen, onToggle, onSelect }) {
  return (
    <div className="home-profile-selector">
      <button type="button" onClick={onToggle}>
        <img src={profileTypeIcons[value]} alt="" />
        {value}
        <img className="post-add-dropdown" src={dropdownIcon} alt="" />
      </button>
      {isOpen && (
        <div className="home-profile-menu action-dropdown">
          {['Both', 'Personal', 'Professional'].map((type) => (
            <button type="button" key={type} onClick={() => onSelect(type)}>
              <img src={profileTypeIcons[type]} alt="" />
              {type}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function AddContentMenu({
  onCreateThread,
  onPhoto,
  onVideo,
  onFlick,
  onVideoLink,
  onDocument,
  showDocument,
}) {
  const actions = {
    'Create KNKT(n) Thread': onCreateThread,
    'Add a photo': onPhoto,
    'Take a video': onVideo,
    'Add flicks': onFlick,
    'Add Video Link': onVideoLink,
    'Add a document': onDocument,
  }
  return (
    <div className="home-add-menu action-dropdown action-dropdown-add">
      {addOptions
        .filter(([, label]) => label !== 'Add a document' || showDocument)
        .map(([icon, label]) => (
          <button type="button" key={label} onClick={actions[label]}>
            <img src={`/assets/logo_icons/${icon}`} alt="" />
            {label}
          </button>
        ))}
    </div>
  )
}
