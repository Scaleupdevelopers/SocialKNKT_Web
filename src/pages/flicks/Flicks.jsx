import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  recordPostShare,
  recordPostViews,
  deletePost,
  savePost,
  updatePostLike,
} from '../../action/action'
import { postLink, readAuth } from '../../utils/helper'
import { toast } from 'react-toastify'
import { useQueryClient } from '@tanstack/react-query'
import { changeCommentCount, flickFeedKey, patchFeedPost, removeFeedPost, savedFlicksKey, useFeed, useFeedItems } from '../../utils/feedQueries'

import { ReportPostModal } from '../../components/modals/ReportPostModal/ReportPostModal'
import { useProfile } from '../../context/ProfileContext'

import { Header } from '../../layouts/Header'
import { AutoLoadMore, LoadingSkeleton } from '../../components/common/RequestState'
import './Flicks.css'
import { CommentsModal } from '../../components/modals/CommentsModal/CommentsModal'

const FLICK_VIEW_THRESHOLD = 0.7

export function Flicks() {
  const [params] = useSearchParams()
  const saved = params.get('saved') === 'true'
  return <FlickFeed key={String(saved)} saved={saved} />
}

function FlickFeed({ saved }) {
  const client = useQueryClient()
  const key = saved ? savedFlicksKey : flickFeedKey
  const feed = useFeed(key)
  const flicks = useFeedItems(feed.data, saved)
  const [savingFlickIds, setSavingFlickIds] = useState(() => new Set())
  const feedRef = useRef(null)
  const viewed = useRef(new Set())

  function loadMore() {
    if (feed.isFetching) return
    if (feed.isError && !feed.isFetchNextPageError) void feed.refetch()
    else if (feed.hasNextPage) void feed.fetchNextPage({ cancelRefetch: false })
  }

  async function toggleSavedFlick(flick, flickId) {
    const postId = flick._id || flick.id
    if (!postId || saved || flick.isSaved || savingFlickIds.has(flickId)) return
    const token = readAuth()?.token
    setSavingFlickIds(current => new Set(current).add(flickId))
    try {
      await savePost(postId)
      if (token !== readAuth()?.token) return
      patchFeedPost(client, postId, { isSaved: true })
      void client.cancelQueries({ queryKey: savedFlicksKey, exact: true })
      void client.invalidateQueries({ queryKey: savedFlicksKey, exact: true })
      void client.invalidateQueries({ queryKey: ['profile-content', 'saved-flicks'] })
    } catch {
      toast.error('Unable to save flick. Please try again.')
    } finally {
      setSavingFlickIds(current => {
        const ids = new Set(current)
        ids.delete(flickId)
        return ids
      })
    }
  }

  useEffect(() => {
    const videos = feedRef.current?.querySelectorAll('video')

    if (!videos?.length) {
      return undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visibleIds = []
        entries.forEach((entry) => {
          const video = entry.target

          if (entry.intersectionRatio >= FLICK_VIEW_THRESHOLD) {
            video.play().catch(() => {})
            const id = video.dataset.postId
            if (id && !viewed.current.has(id)) {
              viewed.current.add(id)
              visibleIds.push(id)
            }
          } else {
            video.pause()
          }
        })
        if (visibleIds.length) {
          recordPostViews(visibleIds).catch(() => {
            visibleIds.forEach((id) => viewed.current.delete(id))
          })
        }
      },
      { root: feedRef.current, threshold: FLICK_VIEW_THRESHOLD },
    )

    videos.forEach((video) => observer.observe(video))

    return () => observer.disconnect()
  }, [flicks])

  return (
    <main className="flicks-page">
      <Header />
      <section
        ref={feedRef}
        className="flicks-feed"
        aria-label={saved ? 'Saved Flicks' : 'Flicks feed'}
      >
        <FlickFeedStart
          isLoading={feed.isPending}
          loadError={feed.isError}
          count={flicks.length}
          saved={saved}
        />

        {!feed.isPending &&
          flicks.map((flick, index) => {
            const flickId = flick._id || flick.id || flick.media || index
            const isSaved = saved || flick.isSaved || savingFlickIds.has(flickId)

            return (
              <FlickCard
                key={flickId}
                flick={flick}
                isSaved={isSaved}
                onToggleSaved={() => toggleSavedFlick(flick, flickId)}
                onDeleted={() => removeFeedPost(client, flick._id || flick.id, key)}
                onPostChanged={(id, fields) => patchFeedPost(client, id, fields)}
              />
            )
          })}
        <FlickFeedFeedback
          isLoading={feed.isPending}
          loadingMore={feed.isFetchingNextPage}
          loadError={feed.isError}
          hasMore={feed.hasNextPage && !feed.isFetching}
          onLoad={loadMore}
        />
      </section>
    </main>
  )
}

function FlickFeedFeedback({ isLoading, loadingMore, loadError, hasMore, onLoad }) {
  return (
    <>
      {loadError && (
        <p role="alert">
          Unable to load flicks. <button onClick={onLoad}>Retry</button>
        </p>
      )}
      {!isLoading && loadingMore && (
        <div className="flicks-pagination-feedback">
          <LoadingSkeleton label="Loading more flicks…" variant="media" count={1} />
        </div>
      )}
      <AutoLoadMore
        hasMore={hasMore}
        loading={isLoading || loadingMore}
        error={loadError}
        onLoadMore={onLoad}
        label="Flicks pagination"
      />
    </>
  )
}

function FlickFeedStart({ isLoading, loadError, count, saved }) {
  if (isLoading) {
    return (
      <article className="flick-feed-card flick-feed-skeleton" aria-label="Loading flick">
        <div className="flick-skeleton-details">
          <span className="flick-skeleton-avatar" />
          <span className="flick-skeleton-line flick-skeleton-name" />
          <span className="flick-skeleton-line flick-skeleton-description" />
        </div>
      </article>
    )
  }
  if (loadError || count > 0) return null
  return (
    <div className="flicks-empty-state" role="status">
      <h2>{saved ? 'No saved flicks yet' : 'No flicks available yet'}</h2>
      <p>{saved
        ? 'Save flicks you love and find them here.'
        : 'Check back soon for new moments from your connections.'}</p>
    </div>
  )
}

function FlickCard({ flick, isSaved, onToggleSaved, onDeleted, onPostChanged }) {
  const { profile } = useProfile()
  const videoRef = useRef(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isMuted, setIsMuted] = useState(true)
  const [isCommentsOpen, setIsCommentsOpen] = useState(false)
  const [isShareOpen, setIsShareOpen] = useState(false)
  const [isOptionsOpen, setIsOptionsOpen] = useState(false)
  const [isReportOpen, setIsReportOpen] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const initial = initialFlickState(flick)
  const commentCount = initial.commentCount
  const deleting = useRef(false)
  const syncingLike = useRef(false)
  const desiredLike = useRef(initial.isLiked)
  const confirmedLike = useRef(initial.isLiked)
  const isOwnFlick = ownsFlick(profile, flick)
  const [isLiked, setIsLiked] = useState(initial.isLiked)
  const likeCount = Math.max(0, initial.likeCount + Number(isLiked) - Number(initial.isLiked))

  useEffect(() => {
    if (syncingLike.current) return
    desiredLike.current = initial.isLiked
    confirmedLike.current = initial.isLiked
    setIsLiked(initial.isLiked)
  }, [initial.isLiked])

  const handleLike = async () => {
    const postId = flick._id || flick.id
    if (!postId) return
    const token = readAuth()?.token
    desiredLike.current = !desiredLike.current
    setIsLiked(desiredLike.current)
    if (syncingLike.current) return

    syncingLike.current = true
    try {
      // Apply the latest tap after the current request settles.
      while (desiredLike.current !== confirmedLike.current) {
        const nextLike = desiredLike.current
        if (token !== readAuth()?.token) return
        await updatePostLike(postId, nextLike)
        confirmedLike.current = nextLike
      }
    } catch {
      desiredLike.current = confirmedLike.current
      setIsLiked(confirmedLike.current)
      toast.error('Unable to update like. Please try again.')
    } finally {
      syncingLike.current = false
      if (token === readAuth()?.token && confirmedLike.current !== initial.isLiked) {
        onPostChanged(postId, {
          isLiked: confirmedLike.current,
          likeCount: Math.max(0, initial.likeCount + Number(confirmedLike.current) - Number(initial.isLiked)),
        })
      }
    }
  }

  const togglePlayback = () => {
    const video = videoRef.current
    if (!video) return

    if (video.paused) {
      video.play().catch(() => {})
    } else {
      video.pause()
    }
  }

  const shareUrl = postLink(flick._id || flick.id)
  const shareText = flickShareText(flick, shareUrl)
  const shared = useRef(initial.isShared)
  const recordShare = () => {
    if (shared.current) return
    shared.current = true
    recordPostShare(flick._id || flick.id).catch(() => {
      shared.current = false
    })
  }

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Social Knkt Flick', text: shareText, url: shareUrl })
      } else {
        await navigator.clipboard.writeText(shareUrl)
        setIsShareOpen(false)
      }
      recordShare()
    } catch (error) {
      if (error.name !== 'AbortError') toast.error('Unable to share flick. Try Copy Link.')
    }
  }

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      recordShare()
      setIsShareOpen(false)
      toast.success('Link copied.')
    } catch {
      toast.error('Unable to copy link. Check clipboard permissions and retry.')
    }
  }

  const handleDelete = async () => {
    const postId = flick._id || flick.id
    if (!postId || deleting.current) return
    deleting.current = true
    setIsDeleting(true)
    const token = readAuth()?.token
    try {
      await deletePost(postId)
      if (token !== readAuth()?.token) return
      setIsDeleteOpen(false)
      setIsOptionsOpen(false)
      onDeleted()
    } catch {
      toast.error('Unable to delete flick. Please try again.')
    } finally {
      deleting.current = false
      setIsDeleting(false)
    }
  }

  const toggleMute = () => {
    const video = videoRef.current
    if (!video) return

    video.muted = !video.muted
    setIsMuted(video.muted)
  }

  const playback = { videoRef, isPlaying, isMuted, togglePlayback, toggleMute, setIsPlaying }
  const actions = {
    isLiked,
    likeCount,
    commentCount,
    handleLike,
    isSaved,
    onToggleSaved,
    isOptionsOpen,
    isOwnFlick,
    setIsOptionsOpen,
    setIsCommentsOpen,
    setIsShareOpen,
    setIsDeleteOpen,
    setIsReportOpen,
  }
  const dialogs = {
    isShareOpen,
    setIsShareOpen,
    handleShare,
    copyShareLink,
    isReportOpen,
    setIsReportOpen,
    isDeleteOpen,
    setIsDeleteOpen,
    isDeleting,
    handleDelete,
    isCommentsOpen,
    setIsCommentsOpen,
    onCommentCountChange: change => onPostChanged(flick._id || flick.id, changeCommentCount(change)),
  }
  return (
    <article className="flick-feed-card">
      <FlickVideo flick={flick} {...playback} />
      <FlickDetails flick={flick} />
      <FlickActions {...actions} />
      <FlickDialogs flick={flick} {...dialogs} />
    </article>
  )
}

function entityId(entity) {
  return entity?._id || entity?.id
}

function viewerId(profile, authData) {
  return (
    entityId(profile) || profile?.userId || entityId(authData?.user) || entityId(authData?.data)
  )
}

function ownerId(flick) {
  return (
    flick.userId ||
    entityId(flick.user) ||
    flick.ownerId ||
    entityId(flick.owner) ||
    entityId(flick.createdBy)
  )
}

function ownsFlick(profile, flick) {
  const currentUserId = viewerId(profile, readAuth())
  const flickOwnerId = ownerId(flick)
  return Boolean(
    currentUserId && flickOwnerId && String(flickOwnerId) === String(currentUserId),
  )
}

function initialFlickState(flick) {
  return {
    commentCount: Number(flick.commentCount || 0),
    isLiked: Boolean(flick.isLiked ?? flick.liked ?? flick.likeStatus),
    likeCount: Number(flick.likeCount ?? flick.likes ?? 0),
    isShared: Boolean(flick.isShared || flick.isshared),
  }
}

function flickShareText(flick, shareUrl) {
  return `📢 Social Knkt Flick\n${flick.description || ''}\n${shareUrl}`
}

function FlickVideo({
  flick,
  videoRef,
  isPlaying,
  isMuted,
  togglePlayback,
  toggleMute,
  setIsPlaying,
}) {
  return (
    <>
      <video
        ref={videoRef}
        data-post-id={entityId(flick)}
        src={flick.media}
        poster={flick.thumbnail}
        muted={isMuted}
        playsInline
        preload="metadata"
        onClick={togglePlayback}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />
      <div className="flick-video-controls" aria-label="Video controls">
        <button
          type="button"
          aria-label={isPlaying ? 'Pause flick' : 'Play flick'}
          onClick={togglePlayback}
        >
          {isPlaying ? (
            <img src="/assets/logo_icons/play_icon.svg" alt="" />
          ) : (
            <span aria-hidden="true">▶</span>
          )}
        </button>
        <button
          className={isMuted ? 'is-muted' : ''}
          type="button"
          aria-label={isMuted ? 'Unmute flick' : 'Mute flick'}
          aria-pressed={isMuted}
          onClick={toggleMute}
        >
          <img src="/assets/logo_icons/sound_icon.svg" alt="" />
        </button>
      </div>
    </>
  )
}

function FlickDetails({ flick }) {
  return (
    <div className="flick-feed-details">
      <div className="flick-feed-user">
        <img
          src={flick.userImage || flick.image || '/assets/logo_icons/profile_alt.avif'}
          alt=""
        />
        <strong>{flick.username || flick.userName || 'your.name'}</strong>
      </div>
      <p>{flick.description || ''}</p>
    </div>
  )
}

function FlickActions(actions) {
  return (
    <div className="flick-feed-actions">
      <FlickLikeButton
        isLiked={actions.isLiked}
        count={actions.likeCount}
        onClick={actions.handleLike}
      />
      <button
        type="button"
        aria-label="Comments"
        onClick={() => actions.setIsCommentsOpen(true)}
      >
        <img src="/assets/logo_icons/comment.svg" alt="" />
        <span>{actions.commentCount}</span>
      </button>
      <button
        type="button"
        aria-label="Share flick"
        onClick={() => actions.setIsShareOpen(true)}
      >
        <img src="/assets/logo_icons/share_icon.svg" alt="" />
      </button>
      <FlickSaveButton
        isSaved={actions.isSaved}
        onClick={actions.onToggleSaved}
      />
      <button
        type="button"
        aria-label="More"
        onClick={() => actions.setIsOptionsOpen((value) => !value)}
      >
        ⋮
      </button>
      {actions.isOptionsOpen && <FlickOptions actions={actions} />}
    </div>
  )
}

function FlickLikeButton({ isLiked, count, onClick }) {
  return (
    <button
      type="button"
      className={isLiked ? 'is-liked' : ''}
      aria-label={isLiked ? 'Unlike' : 'Like'}
      aria-pressed={isLiked}
      onClick={onClick}
    >
      <img
        src={isLiked ? '/assets/logo_icons/heartLike.svg' : '/assets/logo_icons/like.svg'}
        alt=""
      />
      <span>{count}</span>
    </button>
  )
}

function FlickSaveButton({ isSaved, onClick }) {
  return (
    <button
      type="button"
      aria-label={isSaved ? 'Saved' : 'Save flick'}
      onClick={onClick}
      disabled={isSaved}
    >
      <img
        src={isSaved ? '/assets/logo_icons/saveIcon.svg' : '/assets/logo_icons/unsaved.svg'}
        alt=""
      />
    </button>
  )
}

function FlickOptions({ actions }) {
  const open = () => {
    actions.setIsOptionsOpen(false)
    if (actions.isOwnFlick) actions.setIsDeleteOpen(true)
    else actions.setIsReportOpen(true)
  }
  return (
    <div className="flick-options-menu action-dropdown">
      <button className={actions.isOwnFlick ? 'action-dropdown-danger' : undefined} type="button" onClick={open}>
        <img
          src={
            actions.isOwnFlick
              ? '/assets/logo_icons/red_delete_icon.svg'
              : '/assets/logo_icons/report.svg'
          }
          alt=""
        />
        {actions.isOwnFlick ? 'Delete' : 'Report'}
      </button>
    </div>
  )
}

function FlickDialogs(dialogs) {
  return (
    <>
      {dialogs.isShareOpen && (
        <FlickShareDialog
          onClose={() => dialogs.setIsShareOpen(false)}
          onShare={dialogs.handleShare}
          onCopy={dialogs.copyShareLink}
        />
      )}
      {dialogs.isReportOpen && (
        <ReportPostModal
          postId={entityId(dialogs.flick)}
          onClose={() => dialogs.setIsReportOpen(false)}
          contentLabel="Flick"
        />
      )}
      {dialogs.isDeleteOpen && (
        <FlickDeleteDialog
          isDeleting={dialogs.isDeleting}
          onClose={() => dialogs.setIsDeleteOpen(false)}
          onDelete={dialogs.handleDelete}
        />
      )}
      {dialogs.isCommentsOpen && (
        <CommentsModal
          post={dialogs.flick}
          postOwnerId={ownerId(dialogs.flick)}
          onClose={() => dialogs.setIsCommentsOpen(false)}
          onCommentCountChange={dialogs.onCommentCountChange}
        />
      )}
    </>
  )
}

function FlickShareDialog({ onClose, onShare, onCopy }) {
  return (
    <div className="flick-share-backdrop" role="presentation" onClick={onClose}>
      <div
        className="flick-share-modal"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          className="flick-share-close"
          type="button"
          aria-label="Close"
          onClick={onClose}
        >
          ×
        </button>
        <h2>Share Flick</h2>
        <button className="flick-share-action" type="button" onClick={onShare}>
          Share
        </button>
        <button className="flick-share-action" type="button" onClick={onCopy}>
          Copy Link
        </button>
      </div>
    </div>
  )
}

function FlickDeleteDialog({ isDeleting, onClose, onDelete }) {
  return (
    <div
      className="flick-delete-backdrop"
      role="presentation"
      onClick={() => !isDeleting && onClose()}
    >
      <div
        className="flick-delete-modal"
        role="dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <h2>Delete Flick</h2>
        <p>Are you sure you want to delete this flick?</p>
        <div>
          <button type="button" onClick={onClose} disabled={isDeleting}>
            No
          </button>
          <button type="button" onClick={onDelete} disabled={isDeleting}>
            {isDeleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}
