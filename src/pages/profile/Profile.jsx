import { PostImage } from '../../components/common/PostImage'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'react-toastify'
import { Header } from '../../layouts/Header'
import { CreatePost } from '../home/Home'
import { PostCard } from '../home/components/PostCard'
import { ProfileHeader } from '../settings/components/ProfileHeader'
import { normalizeProfile, useProfile } from '../../context/ProfileContext'
import {
  getConnectedProfileContent,
  getAllMyFeed,
  getAllMyFlicks,
  getMyAllPosts,
  getOtherUserFeed,
  getOtherUserFlicks,
  getOtherUserPosts,
  getOtherUserProfile,
} from '../../action/action'
import '../home/Home.css'
import '../settings/Settings.css'
import './Profile.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SessionQuerySignal } from '../../context/sessionQuerySignal'
import { assertActiveSession, useCachedList } from '../../utils/useCachedList'
import { AutoLoadMore, LoadingSkeleton } from '../../components/common/RequestState'

import { ProfileMediaModal } from './ProfileMediaModal'
import { ProfilePhotoDialog } from './ProfilePhotoDialog'
import { invalidProfilePhoto, isProfilePhoto } from './profilePhoto'
import { ProfileAttachmentEditor } from './ProfileAttachmentEditor'
import { ProfileAttachmentDeleteButton, ProfileAttachmentRemoval } from './ProfileAttachmentRemoval'
import { savedFlicksKey, useFeed, useFeedItems } from '../../utils/feedQueries'
import { useFlickSave } from '../flicks/useFlickSave'

const PROFILE_PAGE_SIZE = 10
const FEED_ROW_SIZE = 5
const FEED_GROUP_SIZE = FEED_ROW_SIZE * 2
const ATTACHMENT_DOT_LIMIT = 5

function getResponseList(response) {
  const payload = response?.data
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.data)) return payload.data
  return []
}

function ProfilePostSkeleton() {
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

function ProfileEmptyPostsState({ isOwnProfile }) {
  return (
    <div className="empty-feed-state profile-empty-posts-state">
      <img src="/assets/logo_icons/empty-posts.webp" alt="" />
      <h2>No posts yet</h2>
      <p>
        {isOwnProfile
          ? 'You haven’t shared any posts yet.'
          : 'This user hasn’t shared any posts yet.'}
      </p>
    </div>
  )
}

function PrivateProfileState({ profile }) {
  return (
    <section className="profile-private-state" aria-label="Private account">
      <img src="/assets/logo_icons/profile-private-lock.svg" alt="" />
      <h2>Private account</h2>
      <p>
        This account is private, to see the content connect with{' '}
        {profile.username ? `@${profile.username}` : 'this user'}
      </p>
    </section>
  )
}

function privateProfileAudiences(profile) {
  if (profile.isUserBlocked || profile.blockedBy) return []
  return [
    profile.professionalConnection ? 1 : null,
    profile.personalConnection ? 2 : null,
  ].filter(Boolean)
}

function isPrivateProfileLocked(profile) {
  return Number(profile.profileType) === 2 && privateProfileAudiences(profile).length === 0
}

function privatePostAudiences(profile, postType) {
  const audiences = privateProfileAudiences(profile)
  // Existing web filter values: personal=1, professional=2. Mobile API reverses them.
  return postType ? audiences.filter((type) => type === (postType === 1 ? 2 : 1)) : audiences
}

function privateContentOrder(profile, isOwnProfile) {
  return !isOwnProfile && Number(profile.profileType) === 2 ? newestContentFirst : undefined
}

function newestContentFirst(first, second) {
  return (
    (new Date(second.createdAt).getTime() || 0) - (new Date(first.createdAt).getTime() || 0)
  )
}

function ProfileMediaSkeleton({ count = 5, className = '' }) {
  return Array.from({ length: count }, (_, index) => (
    <span
      className={`profile-media-skeleton-cell ${className}`.trim()}
      key={index}
      aria-hidden="true"
    />
  ))
}

function ProfileMediaImage({ src, alt }) {
  const [hasError, setHasError] = useState(false)

  if (!src || hasError) {
    return (
      <span className="profile-media-fallback" role="img" aria-label="Media unavailable">
        <span aria-hidden="true">▧</span>
        <small>Media unavailable</small>
      </span>
    )
  }

  return <PostImage src={src} alt={alt} onError={() => setHasError(true)} />
}

function profileIdentity(profile) {
  return profile?.id || profile?._id || profile?.userId
}

export function Profile() {
  const context = useProfile()
  const [searchParams] = useSearchParams()
  const requestedUserId = searchParams.get('userId')
  const currentUserId = profileIdentity(context.profile)
  const viewedUserId = requestedUserId || currentUserId
  const isOwnProfile = !requestedUserId || String(viewedUserId) === String(currentUserId)
  return (
    <ProfileView
      key={`${context.authToken || currentUserId}:${viewedUserId || 'own'}`}
      context={context}
      viewedUserId={viewedUserId}
      isOwnProfile={isOwnProfile}
    />
  )
}

function ProfileView({ context, viewedUserId, isOwnProfile }) {
  const [activeTab, setActiveTab] = useState('all')
  const [photo, setPhoto] = useState(null)
  useEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.preview)
  }, [photo])

  function selectPhoto(file) {
    if (!file) return
    if (!isProfilePhoto(file)) {
      toast.error(invalidProfilePhoto)
      return
    }
    setPhoto({ file, preview: URL.createObjectURL(file) })
  }

  function updatePhoto(image) {
    context.setProfile((profile) => profile ? { ...profile, image } : profile)
  }

  const client = useQueryClient()
  const signal = useContext(SessionQuerySignal)
  const remote = useQuery({
    queryKey: ['profile-access', viewedUserId],
    enabled: !isOwnProfile,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async () => {
      if (context.authToken) assertActiveSession(context.authToken)
      const response = await getOtherUserProfile(viewedUserId, signal)
      const data = response.data?.data || response.data
      if (!data || Array.isArray(data)) throw new Error('Missing profile')
      return normalizeProfile(data)
    },
  })
  const checkingAccess = remote.isFetching && remote.isStale
  const verifiedProfile = checkingAccess || remote.isError ? null : remote.data
  const displayed = isOwnProfile ? context.profile : verifiedProfile
  const loading = isOwnProfile ? context.isLoading : remote.isPending || checkingAccess
  const error = isOwnProfile ? context.error : remote.isError
  const refresh = () => {
    if (isOwnProfile) return context.refreshProfile()
    const state = client.getQueryState(['profile-access', viewedUserId])
    if (state?.data) {
      client.removeQueries({ queryKey: ['profile-content', viewedUserId] })
      return client.resetQueries({ queryKey: ['profile-access', viewedUserId], exact: true })
    }
    return remote.refetch({ cancelRefetch: false })
  }

  return (
    <main className="profile-page settings-page">
      <Header />
      <section className="settings-profile-card profile-card-page">
        <ProfileHeader
          profileOverride={displayed}
          isLoadingOverride={loading}
          isOtherProfile={!isOwnProfile}
          avatarEditor={isOwnProfile ? { disabled: !displayed, onSelect: selectPhoto } : null}
          onRelationshipChanged={refresh}
        />
        {photo && isOwnProfile && (
          <ProfilePhotoDialog photo={photo} authToken={context.authToken}
            onSaved={updatePhoto} onClose={() => setPhoto(null)} />
        )}
        {error && (
          <div role="alert">
            Unable to load profile.{' '}
            <button type="button" onClick={refresh}>
              Retry profile
            </button>
          </div>
        )}
        {loading && !displayed && (
          <LoadingSkeleton label="Loading profile…" variant="card" count={1} />
        )}
        <div className="profile-tabs">
          {['all', 'media', 'posts'].map((tab) => (
            <button
              className={activeTab === tab ? 'active' : ''}
              type="button"
              key={tab}
              onClick={() => setActiveTab(tab)}
            >
              {tab[0].toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>
        {displayed && (
          <div key={activeTab}>
            <ProfileTabContent
              activeTab={activeTab}
              profile={displayed}
              isOwnProfile={isOwnProfile}
              viewedUserId={viewedUserId}
            />
          </div>
        )}
      </section>
    </main>
  )
}

function ProfileTabContent({ activeTab, profile, isOwnProfile, viewedUserId }) {
  if (!isOwnProfile && isPrivateProfileLocked(profile)) {
    return activeTab === 'all' ? (
      <div className="profile-content profile-content-private">
        <ProfileSummary profile={profile} />
        <PrivateProfileState profile={profile} />
      </div>
    ) : (
      <PrivateProfileState profile={profile} />
    )
  }
  return (
    <>
      {' '}
      {activeTab === 'media' ? (
        <MediaContent
          profile={profile}
          isOwnProfile={isOwnProfile}
          viewedUserId={viewedUserId}
        />
      ) : activeTab === 'posts' ? (
        <ProfilePostsContent
          profile={profile}
          isOwnProfile={isOwnProfile}
          viewedUserId={viewedUserId}
        />
      ) : (
        <div className="profile-content">
          <ProfileSummary profile={profile} />
          <section
            className={`profile-feed ${!isOwnProfile ? 'profile-feed-other' : ''}`}
            aria-label="Profile posts"
          >
            {isOwnProfile && <CreatePost />}
            <ProfilePostList
              profile={profile}
              isOwnProfile={isOwnProfile}
              viewedUserId={viewedUserId}
            />
          </section>
        </div>
      )}
    </>
  )
}

function ListFeedback({ list, label, variant = 'rows' }) {
  return (
    <>
      {list.loading && !list.items.length && (
        <span className="loading-skeleton-label" role="status">
          Loading {label}…
        </span>
      )}
      {list.loading && list.items.length > 0 && (
        <LoadingSkeleton label={`Loading ${label}…`} variant={variant} count={1} />
      )}
      <ProfileListError list={list} label={label} />
      <AutoLoadMore
        hasMore={list.hasMore}
        loading={list.refreshing}
        error={list.error}
        onLoadMore={list.loadMore}
        label={`${label} pagination`}
      />
    </>
  )
}

function ProfileListError({ list, label }) {
  if (!list.error) return null
  return (
    <div role="alert">
      Unable to load {label}.{' '}
      <button type="button" onClick={list.loadMore}>Retry {label}</button>
    </div>
  )
}

function ProfilePostList({ profile, isOwnProfile, viewedUserId, postType }) {
  const loadPage = useCallback(
    async (page) => {
      if (!isOwnProfile && Number(profile.profileType) === 2) {
        return getConnectedProfileContent(
          viewedUserId,
          page,
          privatePostAudiences(profile, postType),
        )
      }
      const response = isOwnProfile
        ? await getMyAllPosts(page, PROFILE_PAGE_SIZE, postType)
        : await getOtherUserPosts(viewedUserId, page, PROFILE_PAGE_SIZE, postType)
      return { data: getResponseList(response) }
    },
    [isOwnProfile, viewedUserId, postType, profile],
  )
  const list = useCachedList(
    ['profile-content', viewedUserId, isOwnProfile, 'posts', postType, profile.profileType, privateProfileAudiences(profile)],
    loadPage,
    { pageSize: PROFILE_PAGE_SIZE, compare: privateContentOrder(profile, isOwnProfile) },
  )
  const posts = list.items
  return (
    <>
      {list.loading && !posts.length && <ProfilePostSkeleton />}
      {!list.loading && !list.error && !posts.length && (
        <ProfileEmptyPostsState isOwnProfile={isOwnProfile} />
      )}
      {posts.map((post) => (
        <PostCard
          key={post._id || post.id}
          post={post}
          showReport={!isOwnProfile}
          reportInMenu={!isOwnProfile}
          fallbackAuthorImage={profile?.image}
          onDeleted={list.remove}
        />
      ))}
      <ListFeedback list={list} label="posts" variant="card" />
    </>
  )
}

function ProfilePostsContent({ profile, isOwnProfile, viewedUserId }) {
  const [postFilter, setPostFilter] = useState('all')
  // Profile-list filter inputs differ from stored Post.postType: personal=1, professional=2.
  const postType = { personal: 1, professional: 2 }[postFilter]
  return (
    <div className="profile-posts-layout">
      <section className="profile-posts-content" aria-label="Profile posts">
        <div className="profile-posts-heading">
          <h2>Posts</h2>
        </div>
        <div className="profile-posts-filters" role="tablist" aria-label="Post types">
          {['all', 'personal', 'professional'].map((filter) => (
            <button
              className={postFilter === filter ? 'active' : ''}
              type="button"
              role="tab"
              aria-selected={postFilter === filter}
              key={filter}
              onClick={() => setPostFilter(filter)}
            >
              {filter[0].toUpperCase() + filter.slice(1)}
            </button>
          ))}
        </div>
        {isOwnProfile && (
          <div className="profile-create-post">
            <CreatePost />
          </div>
        )}
        {!isOwnProfile &&
        Number(profile.profileType) === 2 &&
        privatePostAudiences(profile, postType).length === 0 ? (
          <PrivateProfileState profile={profile} />
        ) : (
          <ProfilePostList
            key={postFilter}
            profile={profile}
            isOwnProfile={isOwnProfile}
            viewedUserId={viewedUserId}
            postType={postType}
          />
        )}
      </section>
      <ProfilePostsSidebar profile={profile} editable={isOwnProfile} />
    </div>
  )
}

function profileMediaFiles(value) {
  const values = Array.isArray(value) ? value : [value]
  return values.filter((url) => {
    if (typeof url !== 'string') return false
    try { return ['http:', 'https:'].includes(new URL(url).protocol) }
    catch { return false }
  })
}

function ProfilePostsSidebar({ profile, editable }) {
  const [modal, setModal] = useState(null)
  const sidebar = useRef(null)
  const headshots = profileMediaFiles(profile?.headshot)
  const certificates = profileMediaFiles(profile?.certificates_or_licences)
  const resumes = profileMediaFiles(profile?.resume)

  function view(title, files, initialIndex = 0, onRemove) {
    setModal({ type: 'viewer', title, files, initialIndex, onRemove })
  }

  function edit(field) {
    setModal({ type: 'editor', field })
  }

  function remove(field, initialUrl) {
    setModal({ type: 'removal', field, initialUrl })
  }

  function openResumeViewer() {
    view('Resume', resumes, 0, url => remove('resume', url))
  }

  function closeModal() {
    setModal(null)
    if (modal?.type !== 'removal') return
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        sidebar.current?.querySelector(`[data-attachment-manage="${modal.field}"]`)?.focus()
      }
    })
  }

  return (
    <aside ref={sidebar} className="profile-posts-sidebar" aria-label="Profile documents">
      <section className="profile-sidebar-card">
        <ProfileDocumentHeading editable={editable} available={headshots.length > 0}
          onView={() => view('Headshot', headshots)}
          onManage={() => edit('headshot')} manageField="headshot" label="Manage headshots">Headshot</ProfileDocumentHeading>
        {headshots.length ? (
          <ProfileAttachmentCarousel label="Headshots" item="headshot" count={headshots.length}
            deleteButton={<ProfileAttachmentDeleteButton visible={editable} label="Delete headshots"
              onClick={() => remove('headshot')} />}>
            {headshots.map((headshot, index) => (
              <button className="profile-headshot-button" key={`${headshot}-${index}`}
                aria-label={`View headshot ${index + 1}`}
                onClick={() => view('Headshot', headshots, index)}>
                <img className="profile-headshot-image" src={headshot} alt={`Headshot ${index + 1}`} />
              </button>
            ))}
          </ProfileAttachmentCarousel>
        ) : (
          <ProfileSidebarEmpty label="No headshot available" />
        )}
      </section>

      <section className="profile-sidebar-card">
        <ProfileDocumentHeading editable={editable} available={certificates.length > 0}
          onView={() => view('Certificates and licenses', certificates)}
          onManage={() => edit('certificates_or_licences')} manageField="certificates_or_licences" label="Manage certificates">
          Certificates And/Or<br />Licenses
        </ProfileDocumentHeading>
        {certificates.length ? (
          <ProfileAttachmentCarousel label="Certificates and licenses" item="certificate" count={certificates.length}
            deleteButton={<ProfileAttachmentDeleteButton visible={editable} label="Delete certificates"
              onClick={() => remove('certificates_or_licences')} />}>
            {certificates.map((certificate, index) => (
              <button className="profile-document-link" key={`${certificate}-${index}`}
                onClick={() => view('Certificates and licenses', certificates, index)}>
                <span className="profile-document-icon">
                  <img src="/assets/logo_icons/post_card_doc.svg" alt="" />
                </span>
                <span>View certificate {index + 1}</span>
              </button>
            ))}
          </ProfileAttachmentCarousel>
        ) : (
          <ProfileSidebarEmpty label="No certificates available" />
        )}
      </section>

      <section className="profile-sidebar-card">
        <ProfileDocumentHeading editable={editable} available={resumes.length > 0}
          onView={openResumeViewer}
          onManage={() => edit('resume')} manageField="resume" label="Manage resume">Resume</ProfileDocumentHeading>
        {resumes.length ? (<div className="profile-attachment-preview-card">
          <button className="profile-document-link" onClick={openResumeViewer}>
            <span className="profile-document-icon">
              <img src="/assets/logo_icons/post_card_doc.svg" alt="" />
            </span>
            <span>View resume</span>
          </button>
          <ProfileAttachmentDeleteButton visible={editable} label="Delete resume"
            onClick={() => remove('resume', resumes[0])} />
        </div>) : (
          <ProfileSidebarEmpty label="No resume available" />
        )}
      </section>
      <ProfileAttachmentModal modal={modal} profile={profile} editable={editable} onClose={closeModal} />
    </aside>
  )
}

function ProfileAttachmentCarousel({ label, item, count, children, deleteButton }) {
  const strip = useRef(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const current = Math.min(activeIndex, count - 1)
  const activeDot = current % ATTACHMENT_DOT_LIMIT
  const groupStart = current - activeDot

  useEffect(() => {
    const viewport = strip.current
    const sync = () => setActiveIndex(getAttachmentScrollIndex(viewport))
    const frame = requestAnimationFrame(sync)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync)
    observer?.observe(viewport)
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [count])

  function goTo(index) {
    const viewport = strip.current
    const slide = viewport.children[index]
    viewport.scrollTo({ left: slide.offsetLeft - viewport.firstElementChild.offsetLeft })
  }

  return <div className="profile-attachment-preview-card">
    <div ref={strip} className="profile-sidebar-scroll" role="group" aria-label={label}
      onScroll={event => setActiveIndex(getAttachmentScrollIndex(event.currentTarget))}>
      {children}
    </div>
    <div className="profile-viewer-pagination profile-attachment-pagination"
      role="group" aria-label={`${label} pages`}>
      {Array.from({ length: Math.min(count, ATTACHMENT_DOT_LIMIT) }, (_, index) => {
        const page = groupStart + index
        const target = page < count ? page : page - ATTACHMENT_DOT_LIMIT
        return <button type="button" key={index} aria-label={`Show ${item} ${target + 1}`}
          aria-current={index === activeDot ? 'true' : undefined} onClick={() => goTo(target)}><span /></button>
      })}
    </div>
    {deleteButton}
  </div>
}

function getAttachmentScrollIndex(viewport) {
  const [first, second] = viewport.children
  if (!second) return 0
  const step = Math.abs(second.offsetLeft - first.offsetLeft)
  if (!step) return 0
  return Math.min(viewport.children.length - 1, Math.round(Math.abs(viewport.scrollLeft) / step))
}

function ProfileAttachmentModal({ modal, profile, editable, onClose }) {
  if (!modal) return null
  const { type, ...details } = modal
  if (type === 'viewer') return <ProfileMediaModal {...details} onRemove={editable ? details.onRemove : undefined} onClose={onClose} />
  if (!editable) return null
  if (type === 'editor') return <ProfileAttachmentEditor field={details.field} profile={profile} onClose={onClose} />
  return <ProfileAttachmentRemoval {...details} files={profileMediaFiles(profile?.[details.field])} onClose={onClose} />
}

function ProfileDocumentHeading({ editable, available, onView, onManage, manageField, label, children }) {
  return (
    <div className="profile-document-heading">
      <h2>{available ? <button type="button" className="profile-media-heading" onClick={onView}>{children}</button> : children}</h2>
    {editable && <button type="button" className="profile-document-add" aria-label={label}
      data-attachment-manage={manageField} onClick={onManage}>
        <img src="/assets/logo_icons/addpost.svg" alt="" />
      </button>}
    </div>
  )
}

function ProfileSidebarEmpty({ label }) {
  return (
    <div className="profile-sidebar-empty">
      <span className="profile-document-icon">
        <img src="/assets/logo_icons/post_card_doc.svg" alt="" />
      </span>
      <small>{label}</small>
    </div>
  )
}

function MediaContent({ profile, isOwnProfile, viewedUserId }) {
  const loadFeed = useCallback(
    async (page) => {
      if (!isOwnProfile && Number(profile.profileType) === 2) {
        return getConnectedProfileContent(
          viewedUserId,
          page,
          privateProfileAudiences(profile),
          'feed',
        )
      }
      const response = isOwnProfile
        ? await getAllMyFeed(page, PROFILE_PAGE_SIZE)
        : await getOtherUserFeed(viewedUserId, page, PROFILE_PAGE_SIZE)
      return { data: getResponseList(response) }
    },
    [isOwnProfile, viewedUserId, profile],
  )
  const loadFlicks = useCallback(
    async (page) => {
      if (!isOwnProfile && Number(profile.profileType) === 2) {
        return getConnectedProfileContent(
          viewedUserId,
          page,
          privateProfileAudiences(profile),
          'flicks',
        )
      }
      const response = isOwnProfile
        ? await getAllMyFlicks(page, PROFILE_PAGE_SIZE)
        : await getOtherUserFlicks(viewedUserId, page, PROFILE_PAGE_SIZE)
      return { data: getResponseList(response) }
    },
    [isOwnProfile, viewedUserId, profile],
  )
  const feed = useCachedList(
    ['profile-content', viewedUserId, isOwnProfile, 'feed', profile.profileType, privateProfileAudiences(profile)],
    loadFeed,
    { pageSize: PROFILE_PAGE_SIZE, compare: privateContentOrder(profile, isOwnProfile) },
  )
  const flicks = useCachedList(
    ['profile-content', viewedUserId, isOwnProfile, 'flicks', profile.profileType, privateProfileAudiences(profile)],
    loadFlicks,
    { pageSize: PROFILE_PAGE_SIZE, compare: privateContentOrder(profile, isOwnProfile) },
  )
  const [previewImage, setPreviewImage] = useState(null)
  const [previewFlick, setPreviewFlick] = useState(null)

  return (
    <section className="profile-media-content" aria-label="Profile media">
      <FeedMediaSection feed={feed} onPreview={setPreviewImage} />

      {isOwnProfile ? <OwnFlickMedia flicks={flicks} onPreview={setPreviewFlick} />
        : <FlickMediaSection flicks={flicks} onPreview={setPreviewFlick} />}

      {!isOwnProfile && mediaCollectionsEmpty(feed, flicks) && (
        <div className="profile-media-empty">
          <img src="/assets/logo_icons/empty-posts.webp" alt="" />
          <h2>No records found</h2>
          <p>No media or flicks available yet.</p>
        </div>
      )}

      {previewImage && (
        <div
          className="profile-media-preview-backdrop"
          role="presentation"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="profile-media-preview-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="profile-media-preview-close"
              aria-label="Close image preview"
              onClick={() => setPreviewImage(null)}
            >
              ×
            </button>
            <PostImage src={previewImage} alt="Preview" />
          </div>
        </div>
      )}

      {previewFlick && (
        <div
          className="profile-media-preview-backdrop"
          role="presentation"
          onClick={() => setPreviewFlick(null)}
        >
          <div
            className="profile-media-preview-modal profile-flick-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Flick preview"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="profile-media-preview-close"
              aria-label="Close flick preview"
              onClick={() => setPreviewFlick(null)}
            >
              ×
            </button>
            <video
              src={previewFlick.media}
              poster={previewFlick.thumbnail || undefined}
              controls
              autoPlay
              playsInline
              aria-label="Flick preview"
            />
          </div>
        </div>
      )}
    </section>
  )
}

function mediaCollectionsEmpty(feed, flicks) {
  return (
    !feed.loading &&
    !flicks.loading &&
    !feed.error &&
    !flicks.error &&
    !feed.hasMore &&
    !flicks.hasMore &&
    feed.items.length === 0 &&
    flicks.items.length === 0
  )
}

function ProfileSummary({ profile }) {
  return (
    <aside className="profile-summary">
      <h2>Bio</h2>
      <p>{profile?.bio || 'No bio added yet.'}</p>

      <WorkSummary profile={profile} />
      <EducationSummary profile={profile} />
      <LocationSummary profile={profile} />
      <BasicSummary profile={profile} />
      <PronunciationSummary profile={profile} />
    </aside>
  )
}

function ProfileMediaStrip({ list, label, ariaLabel, className, skeletonClassName, skeleton, children }) {
  return (
    <>
      <div className="profile-media-scroll" role="region" aria-label={ariaLabel} tabIndex={0}>
        <div className={`${className} profile-media-strip`}>
          {children}
          {list.loading && (
            <>
              <span className="loading-skeleton-label" role="status" aria-label={`Loading ${label}…`}>
                Loading {label}…
              </span>
              {skeleton ?? <ProfileMediaSkeleton count={list.items.length ? 1 : 5} className={skeletonClassName} />}
            </>
          )}
          <AutoLoadMore hasMore={list.hasMore} loading={list.refreshing} error={list.error}
            onLoadMore={list.loadMore} label={`${label} pagination`} axis="horizontal" />
        </div>
      </div>
      <ProfileListError list={list} label={label} />
    </>
  )
}

function hasMediaContent(list) {
  return list.loading || list.error || list.hasMore || list.items.length > 0
}

function FeedMediaSection({ feed, onPreview }) {
  if (!hasMediaContent(feed)) return null
  const loadingColumns = feed.items.length ? 1 : FEED_ROW_SIZE
  return (
    <>
      <div className="profile-media-section-heading">
        <h2>My Feed</h2>
      </div>
      <ProfileMediaStrip list={feed} label="feed media" ariaLabel="My Feed media"
        className="profile-page-media-grid"
        skeleton={<FeedMediaGroup columns={loadingColumns}>
          <ProfileMediaSkeleton count={loadingColumns * 2} />
        </FeedMediaGroup>}>
        {Array.from({ length: Math.ceil(feed.items.length / FEED_GROUP_SIZE) }, (_, group) => {
          const start = group * FEED_GROUP_SIZE
          const items = feed.items.slice(start, start + FEED_GROUP_SIZE)
          const paired = group > 0
          const columns = paired ? Math.ceil(items.length / 2) : Math.min(FEED_ROW_SIZE, items.length)
          return (
            <FeedMediaGroup key={start} columns={columns} paired={paired}>
              {items.map((item, index) => (
                <div className="profile-media-cell" key={item._id || item.id || start + index}>
                  <FeedMediaItem item={item} index={start + index} onPreview={onPreview} />
                </div>
              ))}
            </FeedMediaGroup>
          )
        })}
      </ProfileMediaStrip>
    </>
  )
}

function FeedMediaGroup({ columns, paired, children }) {
  return (
    <div className={`profile-feed-media-group${paired ? ' profile-feed-media-group-paired' : ''}`}
      style={{ '--feed-group-columns': columns }}>
      {children}
    </div>
  )
}

function FeedMediaItem({ item, index, onPreview }) {
  return (
    <>
      {' '}
      {item.mediaType === 'video' ? (
        <video
          src={item.media}
          poster={item.thumbnail || undefined}
          muted
          playsInline
          controls
          preload="metadata"
          aria-label={`Feed video ${index + 1}`}
        />
      ) : item.mediaType === 'document' ? (
        <a
          href={item.media}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open document ${index + 1}`}
        >
          {item.thumbnail ? (
            <ProfileMediaImage src={item.thumbnail} alt={`Document ${index + 1}`} />
          ) : (
            <span>Open document</span>
          )}
        </a>
      ) : (
        <button
          className="profile-media-preview-trigger"
          type="button"
          onClick={() => onPreview(item.media || item.thumbnail)}
        >
          <ProfileMediaImage
            src={item.media || item.thumbnail}
            alt={`Feed media ${index + 1}`}
          />
        </button>
      )}
    </>
  )
}

function OwnFlickMedia({ flicks, onPreview }) {
  const [saved, setSaved] = useState(false)
  const tabs = (
    <div className="profile-flicks-tabs" aria-label="Flick collections">
      <button type="button" className={!saved ? 'active' : ''} aria-pressed={!saved}
        onClick={() => setSaved(false)}>Your Flicks</button>
      <button type="button" className={saved ? 'active' : ''} aria-pressed={saved}
        onClick={() => setSaved(true)}>Saved Flicks</button>
    </div>
  )
  return saved ? <SavedFlickMedia tabs={tabs} onPreview={onPreview} />
    : <FlickMediaSection flicks={flicks} onPreview={onPreview} tabs={tabs} alwaysShow />
}

function SavedFlickMedia({ tabs, onPreview }) {
  const feed = useFeed(savedFlicksKey)
  const { setSaved, pending } = useFlickSave()
  const flicks = {
    items: useFeedItems(feed.data, true),
    loading: feed.isPending || feed.isFetchingNextPage,
    refreshing: feed.isFetching,
    error: feed.isError,
    hasMore: feed.hasNextPage,
    loadMore: () => {
      if (feed.isFetching) return
      if (feed.isError && !feed.isFetchNextPageError) void feed.refetch()
      else if (feed.hasNextPage) void feed.fetchNextPage({ cancelRefetch: false })
    },
  }
  return (
    <FlickMediaSection flicks={flicks} onPreview={onPreview} tabs={tabs} alwaysShow
      savedActions={{ setSaved, pending }} />
  )
}

function FlickMediaSection({ flicks, onPreview, tabs, alwaysShow = false, savedActions }) {
  const hasContent = hasMediaContent(flicks)
  if (!alwaysShow && !hasContent) return null

  return (
    <>
      <div className="profile-flicks-heading">
        <h2>Flicks</h2>
      </div>
      {tabs || <div className="profile-flicks-tabs">
        <button className="active" type="button">Your Flicks</button>
      </div>}
      <ProfileMediaStrip list={flicks} label="flicks"
        ariaLabel={savedActions ? 'Saved Flicks media' : 'Your Flicks media'}
        className="profile-flicks-grid" skeletonClassName="profile-flick-skeleton-cell">
        {flicks.items.map((flick, index) => (
          <ProfileFlickTile key={flick._id || flick.id || index} flick={flick} number={index + 1}
            onPreview={onPreview} savedActions={savedActions} />
        ))}
      </ProfileMediaStrip>
      {!hasContent && <p className="profile-flicks-empty">{savedActions ? 'No saved flicks yet.' : 'No flicks available yet.'}</p>}
    </>
  )
}

function ProfileFlickTile({ flick, number, onPreview, savedActions }) {
  const preview = (
    <button type="button" className="profile-flick-tile" aria-label={`Open Flick ${number}`}
      onClick={() => onPreview(flick)}>
      <video className="profile-flick-preview-trigger" src={flick.media} poster={flick.thumbnail || undefined}
        muted playsInline preload="metadata" aria-label={`Preview Flick ${number}`} />
    </button>
  )
  if (!savedActions) return preview
  const id = flick._id || flick.id
  return (
    <div className="profile-flick-tile profile-saved-flick-tile">
      {preview}
      <button type="button" className="profile-flick-unsave" aria-label={`Unsave flick ${number}`}
        disabled={!id || savedActions.pending.has(id)} onClick={() => savedActions.setSaved(id, false)}>
        <img src="/assets/logo_icons/saveIcon.svg" alt="" />
      </button>
    </div>
  )
}

function summaryText(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim() || ''
}

function workDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function workPeriod(item) {
  if (item.currentlyWorking) return 'Currently working'
  const start = workDate(item.startDate)
  const end = workDate(item.endDate)
  if (start && end) return `${start} – ${end}`
  if (start) return `Started ${start}`
  return end ? `Ended ${end}` : ''
}

function WorkSummary({ profile }) {
  const work = (profile?.workExperiences || [])
    .map((item) => ({ ...item, label: summaryText(item?.jobTitle, item?.companyName) }))
    .filter((item) => item.label)
  return (
    <>
      {' '}
      <h2>Work</h2>
      {work.length ? (
        work.map((item, index) => (
          <p className="profile-summary-item" key={`work-${index}`}>
            <img
              className="profile-summary-icon-circle"
              src="/assets/logo_icons/bag_exp.svg"
              alt=""
            />{' '}
            <span>{item.label}{workPeriod(item) && <small>{workPeriod(item)}</small>}</span>
          </p>
        ))
      ) : (
        <p className="profile-summary-item">
          <img
            className="profile-summary-icon-circle"
            src="/assets/logo_icons/bag_exp.svg"
            alt=""
          />{' '}
          <span>No work experience to show</span>
        </p>
      )}
    </>
  )
}

function educationYear(value) {
  return String(value ?? '').match(/^\d{4}/)?.[0] || ''
}

function educationPeriod(item) {
  if (item.currentlyStudying) return 'Currently studying'
  const start = educationYear(item.startYear)
  const end = educationYear(item.endYear)
  if (start && end) return `${start} – ${end}`
  if (start) return `Started ${start}`
  return end ? `Ended ${end}` : ''
}

function EducationSummary({ profile }) {
  const education = (profile?.educations || [])
    .map((item) => ({ ...item, label: summaryText(item?.school, item?.degree) }))
    .filter((item) => item.label)
  return (
    <>
      {' '}
      <h2>Education</h2>
      {education.length ? (
        education.map((item, index) => (
          <p className="profile-summary-item" key={`education-${index}`}>
            <img src="/assets/logo_icons/education.webp" alt="" />{' '}
            <span>{item.label}{educationPeriod(item) && <small>{educationPeriod(item)}</small>}</span>
          </p>
        ))
      ) : (
        <p className="profile-summary-item">
          <img src="/assets/logo_icons/education.webp" alt="" />{' '}
          <span>No education to show</span>
        </p>
      )}
    </>
  )
}

function LocationSummary({ profile }) {
  const locations = (profile?.places || [])
    .map((item) => ({
      ...item,
      label: [
        summaryText(item?.cityName, item?.city),
        summaryText(item?.stateName, item?.state),
        summaryText(item?.countryName, item?.country),
      ].filter(Boolean).join(', '),
    }))
    .filter((item) => item.label)
  return (
    <>
      {' '}
      <h2>Places Lived</h2>
      {locations.length ? (
        locations.map((item, index) => (
          <p className="profile-summary-item" key={`location-${index}`}>
            <img
              className="profile-summary-icon-circle"
              src="/assets/logo_icons/location_profile.svg"
              alt=""
            />{' '}
            <span>
              {item.label}
              <small>{item.currentlyLiving ? 'Current City' : ''}</small>
            </span>
          </p>
        ))
      ) : (
        <p className="profile-summary-item">
          <img
            className="profile-summary-icon-circle"
            src="/assets/logo_icons/location_profile.svg"
            alt=""
          />{' '}
          <span>No locations to show</span>
        </p>
      )}
    </>
  )
}

function BasicSummary({ profile }) {
  return (
    <>
      {' '}
      <h2>Basic Info</h2>
      <p className="profile-summary-item">
        <img
          className="profile-summary-icon-circle"
          src={
            String(profile?.gender || '').toLowerCase() === 'female'
              ? '/assets/logo_icons/fa_female.svg'
              : '/assets/logo_icons/male.webp'
          }
          alt=""
        />{' '}
        <span>
          {profile?.gender || 'Not added'}
          <small>Gender</small>
        </span>
      </p>
    </>
  )
}

function PronunciationSummary({ profile }) {
  return (
    <>
      {' '}
      <h2>Name pronunciation</h2>
      {profile?.record_name && (
        <audio
          controls
          preload="none"
          aria-label="Name pronunciation recording"
          src={profile.record_name}
          className="profile-pronunciation-audio"
        />
      )}
      <p className="profile-summary-item">
        <img
          className="profile-summary-icon-circle"
          src="/assets/logo_icons/sound.svg"
          alt=""
        />{' '}
        <span>{profile?.phonetic_spelling || 'Not added'}</span>
      </p>
    </>
  )
}
