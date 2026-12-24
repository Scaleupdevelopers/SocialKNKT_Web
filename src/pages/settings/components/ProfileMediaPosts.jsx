import { PostImage } from '../../../components/common/PostImage'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { patchFeedPost } from '../../../utils/feedQueries'
import { toast } from 'react-toastify'
import { getAllMyFlicks, getMyAllPosts, updatePost } from '../../../action/action'
import { AutoLoadMore, RequestState } from '../../../components/common/RequestState'
import { PostComposerDialog, PostComposerEditor, PostComposerUser } from '../../../components/modals/PostComposerContent'
import { entityId, readAuth } from '../../../utils/helper'
import { usePagedList } from '../../../utils/usePagedList'
import '../../onboarding/AddMedia.css'
import './ProfileMediaPosts.css'

const pageSize = 12
const audiences = { Professional: 1, Personal: 2, Both: 3 }
const supportedPosts = new Set(['image', 'video', 'flicks', 'document', 'file', 'pdf', 'link', 'videolink'])

function audienceFor(post) {
  return Object.keys(audiences).find((name) => audiences[name] === Number(post.postType)) || 'Both'
}

function ownedMedia(post, userId) {
  return userId && entityId(post) && String(post.userId) === String(userId) &&
    typeof post.media === 'string' && post.media.trim() &&
    supportedPosts.has(post.mediaType)
}

function newestFirst(a, b) {
  return timestamp(b.createdAt) - timestamp(a.createdAt)
}

function timestamp(value) {
  return new Date(value).getTime() || 0
}

async function loadOwnedMedia(userId, page) {
  const responses = await Promise.all([getMyAllPosts(page, pageSize), getAllMyFlicks(page, pageSize)])
  if (responses.some((response) => !Array.isArray(response.data))) throw new Error('Unexpected media response')
  return {
    data: responses.flatMap(({ data }) => data.filter((post) => ownedMedia(post, userId))),
    hasMore: responses.some(({ data }) => data.length === pageSize),
  }
}

function publishedPostChanges(post, { description, postType }) {
  const changes = {}
  if (description !== (post.description || '')) changes.description = description
  if (postType !== audiences[audienceFor(post)]) changes.postType = postType
  return changes
}

export function ProfileMediaPosts({ profile, authToken, onBusy }) {
  const client = useQueryClient()
  const userId = entityId(profile)
  const load = useCallback((page) => loadOwnedMedia(userId, page), [userId])
  const list = usePagedList(load, pageSize, entityId, newestFirst)
  const [dialog, setDialog] = useState(null)
  const [saving, setSaving] = useState(false)
  const [postError, setPostError] = useState('')
  const pending = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const sessionMatches = () => mounted.current && authToken === readAuth()?.token

  function openDialog(item) {
    setPostError('')
    setDialog(item)
  }

  function cancelDialog() {
    if (pending.current) return
    setDialog(null)
  }

  async function saveExistingPost(post, values) {
    if (pending.current || !sessionMatches()) return
    const changes = publishedPostChanges(post, values)
    if (!Object.keys(changes).length) {
      setDialog(null)
      return
    }

    pending.current = true
    setSaving(true)
    onBusy(true)
    setPostError('')
    const id = entityId(post)
    try {
      await updatePost(id, changes)
      if (!sessionMatches()) return
      list.patchItem(id, changes)
      patchFeedPost(client, id, changes)
      setDialog(null)
      toast.success('Post updated.')
    } catch {
      if (sessionMatches()) setPostError('Unable to save this post. Try again.')
    } finally {
      pending.current = false
      if (mounted.current) {
        setSaving(false)
        onBusy(false)
      }
    }
  }

  return (
    <section className="profile-media-posts" aria-label="Media posts">
      <h3>Media</h3>
      <MediaGrid list={list} disabled={saving} onOpen={openDialog} />
      {dialog && <MediaPostDialog key={entityId(dialog)} item={dialog} profile={profile}
        saving={saving} saveError={postError} onClose={cancelDialog}
        onSave={(changes) => saveExistingPost(dialog, changes)} />}
    </section>
  )
}

function MediaGrid({ list, disabled, onOpen }) {
  const empty = !list.items.length && !list.hasMore && !list.loading
  return (
    <>
      <RequestState error={list.error} retry={list.loadMore} empty={empty && 'No media posted yet.'} />
      <div className="profile-media-posts-scroll" role="region" aria-label="Media grid" tabIndex={0}>
        <div className="profile-media-posts-grid">
          {list.items.map((post) => <MediaTile key={entityId(post)} item={post}
            disabled={disabled} onOpen={() => onOpen(post)} />)}
          {list.loading && <MediaGridShimmer />}
        </div>
        <AutoLoadMore hasMore={list.hasMore && !disabled} loading={list.loading}
          error={list.error} onLoadMore={list.loadMore} label="media posts pagination" />
      </div>
    </>
  )
}

function MediaGridShimmer() {
  return (
    <>
      <span className="loading-skeleton-label" role="status" aria-label="Loading media…">Loading media…</span>
      {Array.from({ length: 4 }, (_, index) => (
        <span className="loading-skeleton-item profile-media-post-skeleton" key={index} aria-hidden="true" />
      ))}
    </>
  )
}

function MediaTile({ item, disabled, onOpen }) {
  const name = item.description?.trim() || 'media post'
  return (
    <div className="profile-media-post-tile">
      <button type="button" disabled={disabled} onClick={onOpen} aria-haspopup="dialog" aria-label={`Preview ${name}`}>
        <MediaPreview item={item} />
      </button>
    </div>
  )
}

function MediaPreview({ item, controls = false }) {
  if (item.mediaType === 'image') return <PostImage src={item.media} alt="" onError={(event) => {
    const image = event.currentTarget
    const fallback = '/assets/logo_icons/post_card_img.svg'
    if (image.getAttribute('src') !== fallback) image.src = fallback
  }} />
  if (item.mediaType === 'video' || item.mediaType === 'flicks') {
    return <video src={item.media} poster={item.thumbnail || undefined} aria-label="Video preview"
      controls={controls} muted={!controls} playsInline preload="metadata" />
  }
  return <FilePreview item={item} openable={controls} />
}

function FilePreview({ item, openable }) {
  const isLink = ['link', 'videolink'].includes(item.mediaType)
  const label = isLink ? 'Link' : 'Document'
  const url = publicMediaUrl(item.media)
  if (openable && url) return <a className="profile-media-file-preview" href={url}
    target="_blank" rel="noopener noreferrer">Open {label.toLowerCase()}</a>
  const thumbnail = publicMediaUrl(item.thumbnail)
  if (!isLink && thumbnail) return <img src={thumbnail} alt="" />
  return <span className="profile-media-file-preview">{label}</span>
}

function publicMediaUrl(value) {
  if (!value) return null
  try {
    const url = new URL(value, window.location.origin)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

function MediaPostDialog({ item, profile, saving, saveError, onClose, onSave }) {
  const [description, setDescription] = useState(item.description || '')
  const [audience, setAudience] = useState(() => audienceFor(item))
  return (
    <PostComposerDialog onClose={onClose} mediaPreview className="profile-media-post-dialog">
      <PostComposerUser profile={profile} value={audience} onChange={setAudience}
        disabled={saving} showAudienceIcon={false} />
      <PostComposerEditor label="Caption" placeholder="Add caption to this media" value={description}
        onChange={setDescription} disabled={saving} />
      <div className="content-preview-image profile-media-preview-content">
        <MediaPreview item={item} controls />
      </div>
      <div className="content-preview-actions">
        {saveError && <p className="profile-media-dialog-notice" role="alert">{saveError}</p>}
        <button type="button" className="community-gradient-button" disabled={saving}
          onClick={() => onSave({ description, postType: audiences[audience] })}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" disabled={saving} onClick={onClose}>Close</button>
      </div>
    </PostComposerDialog>
  )
}
