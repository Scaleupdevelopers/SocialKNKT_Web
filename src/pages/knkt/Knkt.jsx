import { refreshLatestQuestions, topicCatalogQuery } from '../../utils/knktQueries'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'react-toastify'
import { Header } from '../../layouts/Header'
import {
  createThread,
  createThreadComment,
  createThreadCommentReply,
  deleteThreadComment,
  deleteThread,
  getThreadComments,
  getThreadCommentReplies,
  getThreadLocations,
  getThreads,
  getPopularTopics,
  uploadFile,
  reportThread,
  reportThreadComment,
  updateThreadLike,
  updateThreadCommentLike,
  getThread,
} from '../../action/action'
import { CommentsModal } from '../../components/modals/CommentsModal/CommentsModal'
import { ReportPostModal } from '../../components/modals/ReportPostModal/ReportPostModal'
import { useProfile } from '../../context/ProfileContext'
import { AutoLoadMore, LoadingSkeleton } from '../../components/common/RequestState'
import { mergeResults, readAuth } from '../../utils/helper'
import { KnktQuestionPanel } from './KnktQuestionPanel'
import './Knkt.css'

const threadLabels = {
  1: 'Popular Threads',
  2: 'Latest Threads',
  3: 'My Threads',
}
const emptyThreadForm = {
  question: '',
  location: '',
  topic: [],
  title: '',
  body: '',
}

function relativeTime(timestamp) {
  const minutes = Math.max(0, Math.floor((Date.now() - Number(timestamp)) / 60000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

function isVideoThread(thread) {
  const mediaType = String(thread.mediaType || '')
    .toLowerCase()
    .replace(/[-_\s]/g, '')
  const media = String(thread.media || '').toLowerCase()
  return (
    ['video', 'videolink', 'flicks', 'link'].includes(mediaType) ||
    /\.(mp4|webm|ogg)(\?|$)/.test(media)
  )
}

function createVideoThumbnail(file) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const objectUrl = URL.createObjectURL(file)
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    video.onloadeddata = () => {
      video.currentTime = 0.1
    }
    video.onseeked = () => {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d').drawImage(video, 0, 0)
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(objectUrl)
        blob ? resolve(blob) : reject(new Error('Unable to create video thumbnail.'))
      }, 'image/jpeg')
    }
    video.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Unable to create video thumbnail.'))
    }
    video.src = objectUrl
  })
}

function PostTypeIcon({ postType }) {
  const icons = {
    1: ['/assets/logo_icons/Professional.svg', 'Professional'],
    2: ['/assets/logo_icons/personal.svg', 'Personal'],
    3: ['/assets/logo_icons/personal-professional.webp', 'Personal and Professional'],
  }
  const icon = icons[postType]
  if (!icon) return null
  return (
    <span
      className={`knkt-post-type ${postType === 3 ? 'knkt-post-type-both' : ''}`}
      aria-label={icon[1]}
    >
      <img src={icon[0]} alt={icon[1]} />
    </span>
  )
}

function topicIdentifier(topic) {
  return topic._id || topic.id
}

function threadOwnerId(thread) {
  return thread.userId || thread.user?._id || thread.user?._id?.toString()
}

function ownsThread(thread, profile) {
  const ownerId = threadOwnerId(thread)
  const currentUserId = profile?._id || profile?.id || profile?.userId
  return Boolean(ownerId && currentUserId && String(ownerId) === String(currentUserId))
}

function currentSession() {
  const auth = readAuth()
  return JSON.stringify([auth?.token, auth?.user?.id])
}

async function uploadThreadMedia(file, isCurrent) {
  if (!file) return { media: '', thumbnail: '', mediaType: '' }
  const mediaType = file.type.startsWith('video/') ? 'video' : 'image'
  const extension = file.name.includes('.')
    ? file.name.split('.').pop().toLowerCase()
    : mediaType === 'video'
      ? 'mp4'
      : 'jpg'
  const media = await uploadFile(file, extension)
  if (!isCurrent()) return null
  const thumbnail = await uploadThreadThumbnail(file, media, isCurrent)
  return { media, thumbnail, mediaType }
}

async function uploadThreadThumbnail(file, media, isCurrent) {
  if (!file.type.startsWith('video/')) return media
  const thumbnail = await createVideoThumbnail(file)
  if (!isCurrent()) return null
  return uploadFile(thumbnail, 'jpg', 'image/jpeg')
}

function threadPayload(form, media) {
  return {
    question: form.question.trim() || form.body.trim() || form.title.trim(),
    title: form.title.trim(),
    body: form.body.trim(),
    location: form.location.trim(),
    topic: form.topic,
    type: 2,
    ...media,
  }
}

const threadSessionState = new WeakMap()

function getThreadSession(client) {
  if (!threadSessionState.has(client)) {
    threadSessionState.set(client, { pending: new Set(), likes: new Map() })
  }
  return threadSessionState.get(client)
}

async function readThreadPage(pending, read, mapResponse) {
  const patches = []
  pending.add(patches)
  try {
    const rows = mapResponse(await read())
    return patches.reduce((current, patch) => current.map(patch).filter(Boolean), rows)
  } finally {
    pending.delete(patches)
  }
}

export function Knkt() {
  const { authToken } = useProfile()
  return <KnktContent key={authToken || 'anonymous'} />
}

function KnktContent() {
  const [isComposerOpen, setIsComposerOpen] = useState(false)
  const [locationSuggestions, setLocationSuggestions] = useState([])
  const [locationsLoading, setLocationsLoading] = useState(false)
  const [locationsError, setLocationsError] = useState(false)
  const [locationsRetry, setLocationsRetry] = useState(0)
  const [locationPage, setLocationPage] = useState(0)
  const [hasMoreLocations, setHasMoreLocations] = useState(false)
  const locationsRequest = useRef(0)
  const locationsBusy = useRef(false)
  const [threadFilter, setThreadFilter] = useState(1)
  const [threadFilterOpen, setThreadFilterOpen] = useState(false)
  const [threadRows, setThreadData] = useState([])
  const [loadedThreadKey, setLoadedThreadKey] = useState('')
  const [threadsLoading, setThreadsLoading] = useState(true)
  const [threadPage, setThreadPage] = useState(0)
  const [isLoadingMoreThreads, setIsLoadingMoreThreads] = useState(false)
  const [hasMoreThreads, setHasMoreThreads] = useState(true)
  const [threadForm, setThreadForm] = useState(emptyThreadForm)
  const [topicMenuOpen, setTopicMenuOpen] = useState(false)
  const [openThreadMenu, setOpenThreadMenu] = useState(null)
  const threadMenuRef = useRef(null)
  const [reportThreadId, setReportThreadId] = useState(null)
  const [threadToDelete, setThreadToDelete] = useState(null)
  const deleteThreadId = threadToDelete?.id
  const [isDeletingThread, setIsDeletingThread] = useState(false)
  const [shareThread, setShareThread] = useState(null)
  const [commentThread, setCommentThread] = useState(null)
  const [likingThreadIds, setLikingThreadIds] = useState(new Set())
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [threadSubmitting, setThreadSubmitting] = useState(false)
  const [threadCreateError, setThreadCreateError] = useState(false)
  const [createRefreshError, setCreateRefreshError] = useState(false)
  const threadSubmitBusy = useRef(false)
  const submissionRef = useRef(null)
  const mounted = useRef(false)
  const threadPageRequest = useRef(null)
  const [selectedMedia, setSelectedMedia] = useState(null)
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState('')
  const threadLikeStateRef = useRef(new Map())
  const threadRequestIdRef = useRef(0)
  const photoInputRef = useRef(null)
  const videoInputRef = useRef(null)
  const threadsEndRef = useRef(null)
  const selectedQuestionRef = useRef(null)
  const threadHeadingRef = useRef(null)
  const focusThreadHeadingOnReturn = useRef(false)
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedTopicId = searchParams.get('topicId') || ''
  const selectedThreadId = searchParams.get('threadId')
  const [threadError, setThreadError] = useState(false)
  const [threadRetry, setThreadRetry] = useState(0)
  const { profile } = useProfile()
  const client = useQueryClient()
  const { pending: pendingThreadReads, likes: likeRequests } = getThreadSession(client)
  const topicQuery = useQuery(topicCatalogQuery)
  const popularQuery = useQuery({
    queryKey: ['knkt-popular'], queryFn: getPopularTopics, staleTime: 30_000, retry: false,
    refetchOnWindowFocus: false,
  })
  const topics = topicQuery.data?.data || []
  const topicsLoading = topicQuery.isPending
  const topicsError = topicQuery.isError
  const popularTopics = mergeResults([], popularQuery.data?.data || [])
  const popularLoading = popularQuery.isPending
  const popularError = popularQuery.isError

  const threadQueryKey = selectedThreadId === null
    ? ['knkt-threads', selectedTopicId, threadFilter]
    : ['knkt-thread', selectedThreadId]
  const threadKey = JSON.stringify(threadQueryKey)
  const threadData = loadedThreadKey === threadKey
    ? threadRows
    : client.getQueryData(threadQueryKey) || []
  const questionFromPanel = location.state?.fromQuestionPanel ? selectedThreadId : null
  const showingSelectedQuestion = questionFromPanel !== null &&
    threadData.some(thread => String(thread._id || thread.id) === questionFromPanel)

  useEffect(() => {
    if (!showingSelectedQuestion) return
    const article = selectedQuestionRef.current
    article?.focus({ preventScroll: true })
    article?.scrollIntoView?.({ block: 'nearest' })
  }, [showingSelectedQuestion, questionFromPanel, location.key])

  useEffect(() => {
    if (questionFromPanel !== null || !focusThreadHeadingOnReturn.current) return
    focusThreadHeadingOnReturn.current = false
    threadHeadingRef.current?.focus()
  }, [questionFromPanel])

  function invalidateThreads() {
    void client.cancelQueries({ queryKey: ['knkt-threads'] })
    void client.invalidateQueries({ queryKey: ['knkt-threads'], refetchType: 'none' })
  }

  function patchThread(id, update) {
    const patch = row => (row._id || row.id) === id ? update(row) : row
    for (const pending of pendingThreadReads) pending.push(patch)
    for (const prefix of ['knkt-threads', 'knkt-thread']) {
      for (const [key, rows] of client.getQueriesData({ queryKey: [prefix] })) {
        if (!rows?.some(row => (row._id || row.id) === id)) continue
        const state = client.getQueryState(key)
        client.setQueryData(key, rows.map(patch).filter(Boolean),
          { updatedAt: state.dataUpdatedAt })
        if (state.isInvalidated) void client.invalidateQueries({ queryKey: key, exact: true, refetchType: 'none' })
      }
    }
  }

  useEffect(() => {
    function resetThreadAccess() {
      threadRequestIdRef.current++
      threadPageRequest.current = null
      setThreadData([])
      setThreadsLoading(true)
      setThreadRetry(current => current + 1)
    }
    window.addEventListener('feed-access-change', resetThreadAccess)
    window.addEventListener('connections-change', resetThreadAccess)
    return () => {
      window.removeEventListener('feed-access-change', resetThreadAccess)
      window.removeEventListener('connections-change', resetThreadAccess)
    }
  }, [])

  useEffect(() => {
    if (openThreadMenu === null) return

    function dismissThreadMenu(event) {
      if (!event.composedPath().includes(threadMenuRef.current)) setOpenThreadMenu(null)
    }

    document.addEventListener('pointerdown', dismissThreadMenu, true)
    return () => document.removeEventListener('pointerdown', dismissThreadMenu, true)
  }, [openThreadMenu])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      submissionRef.current = null
      threadPageRequest.current = null
    }
  }, [])

  useEffect(() => {
    if (!selectedMedia) {
      setMediaPreviewUrl('')
      return undefined
    }

    const previewUrl = URL.createObjectURL(selectedMedia)
    setMediaPreviewUrl(previewUrl)
    return () => URL.revokeObjectURL(previewUrl)
  }, [selectedMedia])

  useEffect(() => {
    const closeOpenPanels = (event) => {
      if (event.target.closest('.knkt-filter-wrap, .knkt-thread-composer, .knkt-new-post')) return
      setThreadFilterOpen(false)
      setIsComposerOpen(false)
    }
    document.addEventListener('click', closeOpenPanels)
    return () => document.removeEventListener('click', closeOpenPanels)
  }, [])

  useEffect(() => {
    const query = threadForm.location.trim()
    let active = true
    locationsRequest.current++
    locationsBusy.current = Boolean(query)
    setLocationPage(0)
    setHasMoreLocations(false)
    setLocationSuggestions([])
    setLocationsError(false)
    setLocationsLoading(Boolean(query))
    if (!query) return

    const timeoutId = window.setTimeout(() => {
      getThreadLocations(query)
        .then((response) => {
          if (!active) return
          const results = response.data || []
          setLocationSuggestions(mergeResults([], results))
          setHasMoreLocations(results.length >= 10)
        })
        .catch(() => {
          if (active) setLocationsError(true)
        })
        .finally(() => {
          if (!active) return
          locationsBusy.current = false
          setLocationsLoading(false)
        })
    }, 350)

    return () => {
      active = false
      locationsRequest.current++
      window.clearTimeout(timeoutId)
    }
  }, [threadForm.location, locationsRetry])

  useEffect(() => {
    const requestId = threadRequestIdRef.current + 1
    threadRequestIdRef.current = requestId
    let isActive = true
    const queryKey = JSON.parse(threadKey)
    const cachedQuery = client.getQueryCache().find({ queryKey, exact: true })
    const cached = cachedQuery?.state.data
    setThreadsLoading(cachedQuery?.isStaleByTime(30_000) ?? true)
    threadPageRequest.current = null
    setIsLoadingMoreThreads(false)
    setThreadError(false)
    setCreateRefreshError(false)
    setThreadPage(0)
    setThreadData(cached || [])
    setLoadedThreadKey(threadKey)
    setHasMoreThreads(false)
    const session = currentSession()
    client.fetchQuery({
      queryKey,
      staleTime: 30_000,
      retry: false,
      queryFn: async () => {
        if (session !== currentSession()) throw new Error('Session changed')
        const read = () => selectedThreadId !== null
          ? getThread(selectedThreadId)
          : getThreads(0, threadFilter, 10, selectedTopicId)
        const threads = await readThreadPage(pendingThreadReads, read,
          response => selectedThreadId !== null ? [response.data] : response.data || [])
        if (session !== currentSession()) throw new Error('Session changed')
        return threads
      },
    })
      .then((threads) => {
        if (!isActive || threadRequestIdRef.current !== requestId) return
        setThreadData(mergeResults([], threads))
        setHasMoreThreads(selectedThreadId === null && threads.length >= 10)
      })
      .catch(() => {
        if (isActive && threadRequestIdRef.current === requestId) setThreadError(true)
      })
      .finally(() => {
        if (isActive && threadRequestIdRef.current === requestId) setThreadsLoading(false)
      })
    return () => {
      isActive = false
      threadRequestIdRef.current++
    }
  }, [client, selectedTopicId, selectedThreadId, threadFilter, threadRetry, threadKey, pendingThreadReads])

  useEffect(() => {
    const canLoadMore =
      selectedThreadId === null &&
      !threadsLoading &&
      !isLoadingMoreThreads &&
      hasMoreThreads &&
      !threadError
    const loadMoreThreads = async () => {
      if (!canLoadMore || threadPageRequest.current) return
      const pageRequest = {}
      threadPageRequest.current = pageRequest
      setIsLoadingMoreThreads(true)
      const requestId = threadRequestIdRef.current
      try {
        const nextPage = threadPage + 1
        const headKey = JSON.parse(threadKey)
        const generation = client.getQueryState(headKey)?.dataUpdatedAt
        const session = currentSession()
        const nextThreads = await client.fetchQuery({
          queryKey: [...headKey, 'page', generation, nextPage],
          staleTime: 30_000,
          retry: false,
          queryFn: async () => {
            if (session !== currentSession()) throw new Error('Session changed')
            return readThreadPage(pendingThreadReads,
              () => getThreads(nextPage, threadFilter, 10, selectedTopicId), response => response.data || [])
          },
        })
        if (threadRequestIdRef.current !== requestId || session !== currentSession()) return
        setThreadData((currentThreads) => mergeResults(currentThreads, nextThreads))
        setThreadPage(nextPage)
        setHasMoreThreads(nextThreads.length >= 10)
      } catch {
        if (threadRequestIdRef.current === requestId) setThreadError(true)
      } finally {
        if (threadPageRequest.current === pageRequest) {
          threadPageRequest.current = null
          setIsLoadingMoreThreads(false)
        }
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMoreThreads()
      },
      { rootMargin: '280px' },
    )

    if (threadsEndRef.current) observer.observe(threadsEndRef.current)
    return () => observer.disconnect()
  }, [
    hasMoreThreads,
    selectedThreadId,
    threadError,
    isLoadingMoreThreads,
    selectedTopicId,
    threadFilter,
    threadPage,
    threadsLoading,
    client,
    threadKey,
    pendingThreadReads,
  ])

  const updateThreadForm = (field, value) =>
    setThreadForm((current) => ({ ...current, [field]: value }))

  const toggleTopic = (topicId) => {
    const selectedTopics = threadForm.topic.includes(topicId)
    if (selectedTopics) {
      updateThreadForm(
        'topic',
        threadForm.topic.filter((id) => id !== topicId),
      )
    } else if (threadForm.topic.length < 5) {
      updateThreadForm('topic', [...threadForm.topic, topicId])
    }
  }

  const removeTopic = (topicId) =>
    updateThreadForm(
      'topic',
      threadForm.topic.filter((id) => id !== topicId),
    )

  const handleDeleteThread = async () => {
    if (!deleteThreadId || isDeletingThread) return
    setIsDeletingThread(true)
    const session = currentSession()
    try {
      await deleteThread(deleteThreadId)
      if (session !== currentSession()) return
      invalidateThreads()
      if (threadToDelete.isQuestion) void refreshLatestQuestions(client, deleteThreadId)
      patchThread(deleteThreadId, () => null)
      const detailKey = ['knkt-thread', deleteThreadId]
      void client.cancelQueries({ queryKey: detailKey, exact: true })
      client.setQueryData(detailKey, [])
      setThreadData((currentThreads) =>
        currentThreads.filter((thread) => (thread._id || thread.id) !== deleteThreadId),
      )
      setThreadToDelete(null)
      if (selectedThreadId === null) setThreadRetry(current => current + 1)
    } catch (error) {
      console.error(error)
    } finally {
      setIsDeletingThread(false)
    }
  }

  const handleThreadLike = async (thread) => {
    const threadId = thread._id || thread.id
    if (!threadId) return
    const previousLiked = threadLikeStateRef.current.has(threadId)
      ? threadLikeStateRef.current.get(threadId)
      : Boolean(thread.isLiked ?? thread.liked ?? thread.likeStatus)
    const nextLiked = !previousLiked
    const requestVersion = Symbol()
    threadLikeStateRef.current.set(threadId, nextLiked)
    likeRequests.set(threadId, requestVersion)
    setThreadData((currentThreads) =>
      currentThreads.map((item) =>
        (item._id || item.id) === threadId
          ? {
              ...item,
              isLiked: nextLiked,
              likeStatus: nextLiked,
              likeCount: Math.max(0, Number(item.likeCount || 0) + (nextLiked ? 1 : -1)),
            }
          : item,
      ),
    )
    setLikingThreadIds((current) => new Set(current).add(threadId))
    const session = currentSession()
    try {
      await updateThreadLike(threadId, nextLiked)
      if (session === currentSession() && likeRequests.get(threadId) === requestVersion) {
        const confirm = item => {
          if (Boolean(item.isLiked ?? item.liked ?? item.likeStatus) === nextLiked) return item
          return {
            ...item, isLiked: nextLiked, likeStatus: nextLiked,
            likeCount: Math.max(0, Number(item.likeCount || 0) + (nextLiked ? 1 : -1)),
          }
        }
        patchThread(threadId, confirm)
        setThreadData(rows => rows.map(item => (item._id || item.id) === threadId ? confirm(item) : item))
      }
    } catch (error) {
      const isLatestRequest = likeRequests.get(threadId) === requestVersion
      if (isLatestRequest && threadLikeStateRef.current.get(threadId) === nextLiked) {
        threadLikeStateRef.current.set(threadId, previousLiked)
        setThreadData((currentThreads) =>
          currentThreads.map((item) =>
            (item._id || item.id) === threadId
              ? {
                  ...item,
                  isLiked: previousLiked,
                  likeStatus: previousLiked,
                  likeCount: Math.max(0, Number(item.likeCount || 0) + (nextLiked ? -1 : 1)),
                }
              : item,
          ),
        )
      }
      console.error(error)
    } finally {
      setLikingThreadIds((current) => {
        const next = new Set(current)
        next.delete(threadId)
        return next
      })
    }
  }

  const getThreadShareText = (thread) => {
    const authorName =
      [thread.fname, thread.lname].filter(Boolean).join(' ') || thread.username || 'User'
    const title = thread.title || thread.body || thread.question || ''
    return [
      '📢 Social Knkt Notification',
      `New Thread Shared by: ${authorName}`,
      `Thread: ${title}`,
      'Stay connected and check out the latest activity on Social Knkt.',
    ].join('\n')
  }

  const handleShareThread = async () => {
    if (!shareThread) return
    const threadId = shareThread._id || shareThread.id
    const shareUrl = `${window.location.origin}/knkt?threadId=${threadId}`
    try {
      if (navigator.share)
        await navigator.share({
          title: `${shareThread.title || 'Thread'}`,
          text: getThreadShareText(shareThread),
          url: shareUrl,
        })
      else await navigator.clipboard.writeText(shareUrl)
      setShareThread(null)
    } catch (error) {
      if (error.name !== 'AbortError') toast.error('Unable to share thread. Try Copy Link.')
    }
  }

  const copyThreadShareLink = async () => {
    if (!shareThread) return
    try {
      const threadId = shareThread._id || shareThread.id
      await navigator.clipboard.writeText(
        `${window.location.origin}/knkt?threadId=${encodeURIComponent(threadId)}`,
      )
      setShareThread(null)
      toast.success('Link copied.')
    } catch {
      toast.error('Unable to copy link. Check clipboard permissions and retry.')
    }
  }

  const closeComposer = () => {
    setIsComposerOpen(false)
    setSubmitAttempted(false)
    setTopicMenuOpen(false)
  }

  const openComposer = () => {
    setThreadFilterOpen(false)
    setSubmitAttempted(false)
    setTopicMenuOpen(false)
    setIsComposerOpen(true)
  }

  const handleMediaSelect = (event) => {
    const file = event.target.files?.[0]
    if (file) setSelectedMedia(file)
    event.target.value = ''
  }

  function submissionIsCurrent(submission) {
    return (
      mounted.current &&
      submissionRef.current === submission &&
      submission.session === currentSession()
    )
  }

  async function refreshCreatedThreadList(expectedRequest, submission) {
    if (threadRequestIdRef.current !== expectedRequest || selectedThreadId !== null) {
      setThreadRetry((current) => current + 1)
      return
    }
    const requestId = ++threadRequestIdRef.current
    threadPageRequest.current = null
    setIsLoadingMoreThreads(false)
    setThreadsLoading(true)
    setThreadError(false)
    setCreateRefreshError(false)
    setHasMoreThreads(false)
    try {
      const threads = await readThreadPage(pendingThreadReads,
        () => getThreads(0, threadFilter, 10, selectedTopicId), response => response.data || [])
      if (!createdRefreshIsCurrent(requestId, submission)) return
      setThreadPage(0)
      client.setQueryData(threadQueryKey, mergeResults([], threads))
      setThreadData(mergeResults([], threads))
      setHasMoreThreads(threads.length >= 10)
    } catch {
      if (!createdRefreshIsCurrent(requestId, submission)) return
      setCreateRefreshError(true)
      setThreadError(true)
    } finally {
      if (createdRefreshIsCurrent(requestId, submission)) setThreadsLoading(false)
    }
  }

  function createdRefreshIsCurrent(requestId, submission) {
    return threadRequestIdRef.current === requestId && submissionIsCurrent(submission)
  }

  async function handleThreadSubmit(event) {
    event.preventDefault()
    if (threadSubmitBusy.current) return
    setSubmitAttempted(true)
    if (![threadForm.title, threadForm.body, threadForm.location].every((value) => value.trim()))
      return
    if (!threadForm.topic.length) {
      setTopicMenuOpen(true)
      return
    }
    threadSubmitBusy.current = true
    const submission = { session: currentSession() }
    submissionRef.current = submission
    setThreadSubmitting(true)
    setThreadCreateError(false)
    const readRequest = threadRequestIdRef.current
    try {
      // Type-2 media remains optional on web; mobile requires it before submission.
      const media = await uploadThreadMedia(selectedMedia, () => submissionIsCurrent(submission))
      if (!submissionIsCurrent(submission)) return
      await createThread(threadPayload(threadForm, media))
      if (submission.session === currentSession()) invalidateThreads()
      if (!submissionIsCurrent(submission)) return
      setThreadForm(emptyThreadForm)
      setSubmitAttempted(false)
      setTopicMenuOpen(false)
      setSelectedMedia(null)
      setIsComposerOpen(false)
      toast.success('Thread posted successfully.')
      await refreshCreatedThreadList(readRequest, submission)
    } catch {
      if (submissionIsCurrent(submission)) setThreadCreateError(true)
    } finally {
      threadSubmitBusy.current = false
      if (submissionIsCurrent(submission)) setThreadSubmitting(false)
    }
  }

  async function loadMoreLocations() {
    if (locationsBusy.current || !hasMoreLocations) return
    locationsBusy.current = true
    const requestId = locationsRequest.current
    setLocationsLoading(true)
    setLocationsError(false)
    try {
      const response = await getThreadLocations(threadForm.location.trim(), locationPage + 1, 10)
      if (locationsRequest.current !== requestId) return
      const results = response.data || []
      setLocationSuggestions((current) => mergeResults(current, results))
      setLocationPage((current) => current + 1)
      setHasMoreLocations(results.length >= 10)
    } catch {
      if (locationsRequest.current === requestId) setLocationsError(true)
    } finally {
      if (locationsRequest.current === requestId) {
        locationsBusy.current = false
        setLocationsLoading(false)
      }
    }
  }

  function retryLocations() {
    if (hasMoreLocations) loadMoreLocations()
    else setLocationsRetry((current) => current + 1)
  }

  function renderThreadReadError() {
    if (!threadError) return null
    return (
      <p role="alert">
        {createRefreshError
          ? 'Thread posted, but the feed could not refresh. Retry loading the feed.'
          : 'Unable to load thread. It may no longer be available.'}{' '}
        <button onClick={() => {
          void client.invalidateQueries({ queryKey: threadQueryKey, exact: true, refetchType: 'none' })
          setThreadRetry(value => value + 1)
        }}>Retry</button>
      </p>
    )
  }

  function renderPopularFeedback() {
    if (popularError) {
      return (
        <p role="alert">
          Unable to load popular topics.{' '}
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              void popularQuery.refetch()
            }}
          >
            Retry popular topics
          </button>
        </p>
      )
    }
    if (popularLoading || popularTopics.length) return null
    return <p role="status">No popular topics available.</p>
  }

  function retryTopics(event) {
    event.stopPropagation()
    void topicQuery.refetch()
  }

  function renderTopicsFeedback() {
    if (topicsError) {
      return (
        <p role="alert">
          Unable to load categories.{' '}
          <button type="button" onClick={retryTopics}>
            Retry categories
          </button>
        </p>
      )
    }
    if (topicsLoading || topics.length) return null
    return <p role="status">No categories available.</p>
  }

  function renderLocationFeedback() {
    if (locationsError) {
      return (
        <p role="alert">
          Location suggestions unavailable. Enter a location or{' '}
          <button type="button" onClick={retryLocations}>
            Retry locations
          </button>
          .
        </p>
      )
    }
    if (locationsLoading) {
      return <span className="loading-skeleton-label" role="status" aria-label="Loading locations…" />
    }
    return null
  }

  function renderPopularTopics() {
    return (
      <>
        <section className="knkt-topics">
          <div className="knkt-section-title">
            <h2>Popular Topics</h2>
            <button type="button" onClick={() => navigate('/knkt/topics')}>
              See All
            </button>
          </div>
          <div className="knkt-topic-list">
            {popularLoading
              ? Array.from({ length: 12 }, (_, index) => (
                  <div className="knkt-topic knkt-topic-skeleton" key={index}>
                    <span className="topic-skeleton-circle" />
                    <span className="topic-skeleton-label" />
                  </div>
                ))
              : popularTopics.map((topic) => (
                  <button
                    className={`knkt-topic${selectedTopicId === topicIdentifier(topic) ? ' selected' : ''}`}
                    type="button"
                    key={topicIdentifier(topic)}
                    onClick={() => navigate(`/knkt?topicId=${topicIdentifier(topic)}`)}
                  >
                    <img src={topic.image} alt={topic.topic || topic.title} />
                    <span>{topic.topic || topic.title}</span>
                  </button>
                ))}
            {!popularLoading && popularTopics.length > 10 && (
              <button
                className="knkt-topic-see-all"
                type="button"
                onClick={() => navigate('/knkt/topics')}
              >
                <span>See All</span>
              </button>
            )}
          </div>
          {renderPopularFeedback()}
        </section>
      </>
    )
  }

  function renderComposerHeader() {
    return (
      <>
        <div className="knkt-composer-head">
          <div>
            <img
              src={profile?.image || '/assets/logo_icons/profile_alt.avif'}
              alt={profile?.fullName || 'Profile'}
            />
            <strong>{profile?.fullName || profile?.username || 'Your Profile'}</strong>
          </div>
          <button type="button" aria-label="Close" onClick={closeComposer}>
            ×
          </button>
        </div>
      </>
    )
  }

  function renderComposerFields() {
    return (
      <>
        <input
          className={submitAttempted && !threadForm.title.trim() ? 'knkt-field-invalid' : ''}
          aria-label="Title"
          placeholder="Title"
          value={threadForm.title}
          onChange={(event) => updateThreadForm('title', event.target.value)}
          required
        />
        <textarea
          className={submitAttempted && !threadForm.body.trim() ? 'knkt-field-invalid' : ''}
          aria-label="Body"
          placeholder="Body"
          rows="4"
          value={threadForm.body}
          onChange={(event) => updateThreadForm('body', event.target.value)}
          required
        />
        <div className="knkt-composer-location-wrap">
          <label
            className={`knkt-composer-location${submitAttempted && !threadForm.location.trim() ? ' knkt-field-invalid' : ''}`}
          >
            <img src="/assets/logo_icons/location.svg" alt="" />
            <input
              aria-label="Location"
              placeholder="Location"
              value={threadForm.location}
              onChange={(event) => updateThreadForm('location', event.target.value)}
              required
            />
          </label>
          {renderLocationFeedback()}
          {locationSuggestions.length > 0 && (
            <div className="knkt-location-suggestions">
              {locationSuggestions.map((location) => (
                <button
                  type="button"
                  key={location._id}
                  onClick={() => {
                    updateThreadForm('location', `${location.city}, ${location.country}`)
                    setLocationSuggestions([])
                  }}
                >
                  <strong>{location.city}</strong>
                  <small>{location.country}</small>
                </button>
              ))}
              <AutoLoadMore
                hasMore={hasMoreLocations}
                loading={locationsLoading}
                error={locationsError}
                onLoadMore={loadMoreLocations}
                label="More locations"
              />
            </div>
          )}
        </div>
      </>
    )
  }

  function renderComposerTopics() {
    return (
      <>
        <div
          className={`knkt-topic-select-wrap${topicMenuOpen ? ' is-open' : ''}${submitAttempted && !threadForm.topic.length ? ' knkt-field-invalid' : ''}`}
        >
          <button
            className="knkt-topic-select"
            type="button"
            aria-label="Choose categories"
            aria-required="true"
            aria-invalid={submitAttempted && !threadForm.topic.length}
            onClick={() => setTopicMenuOpen((open) => !open)}
            disabled={topicsLoading}
          >
            <span className="knkt-topic-chips">
              {threadForm.topic.length ? (
                threadForm.topic.map((topicId) => {
                  const topic = topics.find((item) => topicIdentifier(item) === topicId)
                  return (
                    <span className="knkt-topic-chip" key={topicId}>
                      {topic?.topic || topic?.title || topicId}
                      <b
                        role="button"
                        tabIndex="0"
                        aria-label={`Remove ${topic?.topic || topic?.title || 'category'}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          removeTopic(topicId)
                        }}
                      >
                        ×
                      </b>
                    </span>
                  )
                })
              ) : (
                <span className="knkt-topic-placeholder">Choose up to 5 Categories</span>
              )}
            </span>
            <img src="/assets/logo_icons/postadddropdown.svg" alt="" aria-hidden="true" />
          </button>
          {renderTopicsFeedback()}
          {topicMenuOpen && (
            <div className="knkt-topic-menu">
              {topics.map((topic) => (
                <button
                  className={threadForm.topic.includes(topicIdentifier(topic)) ? 'selected' : ''}
                  type="button"
                  key={topicIdentifier(topic)}
                  onClick={() => toggleTopic(topicIdentifier(topic))}
                >
                  {topic.topic || topic.title}
                  {threadForm.topic.includes(topicIdentifier(topic)) && <span>✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      </>
    )
  }

  function renderComposerPreview() {
    return (
      <>
        {selectedMedia && mediaPreviewUrl && (
          <div className="knkt-media-preview">
            {selectedMedia.type.startsWith('video/') ? (
              <video
                src={mediaPreviewUrl}
                controls
                playsInline
                preload="metadata"
                aria-label="Selected video preview"
              />
            ) : (
              <img src={mediaPreviewUrl} alt="Selected image preview" />
            )}
            <button
              type="button"
              aria-label="Remove selected media"
              onClick={() => setSelectedMedia(null)}
            >
              ×
            </button>
          </div>
        )}
      </>
    )
  }

  function renderThreadComposer() {
    return (
      <>
        {isComposerOpen && (
          <form
            className="knkt-thread-composer"
            noValidate
            onClick={(event) => event.stopPropagation()}
            onSubmit={handleThreadSubmit}
          >
            {renderComposerHeader()}
            {renderComposerFields()}
            {renderComposerTopics()}
            <small className="knkt-topic-note">Choose up to 5 categories.</small>
            <input
              ref={photoInputRef}
              className="knkt-hidden-file-input"
              type="file"
              accept="image/*"
              onChange={handleMediaSelect}
            />
            <input
              ref={videoInputRef}
              className="knkt-hidden-file-input"
              type="file"
              accept="video/*"
              onChange={handleMediaSelect}
            />
            <div className="knkt-composer-media">
              <button type="button" onClick={() => photoInputRef.current?.click()}>
                <img src="/assets/logo_icons/post_card_img.svg" alt="" />
                Add a Photo
              </button>
              <button type="button" onClick={() => videoInputRef.current?.click()}>
                <img src="/assets/logo_icons/post_card_video.svg" alt="" />
                Take a Video
              </button>
            </div>
            {renderComposerPreview()}
            {threadCreateError && (
              <p role="alert">
                Unable to create thread. Your draft is kept. Select Create Thread to retry.
              </p>
            )}
            <button className="knkt-create-thread" type="submit" disabled={threadSubmitting}>
              {threadSubmitting ? 'Creating...' : 'Create Thread'}
            </button>
          </form>
        )}
      </>
    )
  }

  function renderThread(thread) {
    const name = [thread.fname, thread.lname].filter(Boolean).join(' ') || thread.username
    const isOwnThread = ownsThread(thread, profile)
    const threadId = thread._id || thread.id
    const selectedQuestion = String(threadId) === questionFromPanel
    function renderThreadHeader() {
      return (
        <>
          <div className="knkt-thread-head">
            <img
              src={thread.userImage || thread.image || '/assets/logo_icons/profile_alt.avif'}
              alt={name || 'User'}
            />
            <div className="knkt-thread-author">
              <strong>{name}</strong>
              <small>
                {relativeTime(thread.createdAt)}{' '}
                <PostTypeIcon postType={thread.type || thread.postType} />
              </small>
            </div>
            <div className="post-options" ref={openThreadMenu === threadId ? threadMenuRef : null}>
              <button
                className="more-button"
                type="button"
                aria-label="Thread options"
                aria-expanded={openThreadMenu === threadId}
                onClick={() => setOpenThreadMenu(openThreadMenu === threadId ? null : threadId)}
              >
                ⋮
              </button>
              {openThreadMenu === threadId && (
                <div className="post-options-menu action-dropdown" role="menu">
                  <button
                    className="post-delete-option"
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenThreadMenu(null)
                      if (isOwnThread) setThreadToDelete({ id: threadId, isQuestion: Number(thread.type) === 1 })
                      else setReportThreadId(threadId)
                    }}
                  >
                    <img
                      src={
                        isOwnThread
                          ? '/assets/logo_icons/red_delete_icon.svg'
                          : '/assets/logo_icons/report.svg'
                      }
                      alt=""
                    />
                    <span>{isOwnThread ? 'Delete' : 'Report'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )
    }

    function renderThreadMedia() {
      return (
        <>
          {thread.media &&
            (isVideoThread(thread) ? (
              <video
                className="knkt-thread-media"
                src={thread.media}
                poster={thread.thumbnail || undefined}
                controls
                playsInline
                preload="metadata"
              />
            ) : (
              <img
                className="knkt-thread-media"
                src={thread.media}
                alt={thread.title || 'Thread media'}
              />
            ))}
        </>
      )
    }

    function renderThreadContent() {
      return (
        <>
          {thread.title && <h3 className="knkt-thread-title">{thread.title}</h3>}
          {(thread.body || thread.question) && <p>{thread.body || thread.question}</p>}
          {renderThreadMedia()}
        </>
      )
    }

    function renderThreadActions() {
      const liked = Boolean(thread.isLiked ?? thread.liked ?? thread.likeStatus)
      return (
        <>
          <div className="knkt-actions">
            <button
              className={`knkt-like-button${liked ? ' is-liked' : ''}`}
              type="button"
              onClick={() => handleThreadLike(thread)}
              aria-pressed={liked}
            >
              <img
                src={liked ? '/assets/logo_icons/heartLike.svg' : '/assets/logo_icons/like.svg'}
                alt=""
              />
              {thread.likeCount || 0} Like
            </button>
            <button type="button" onClick={() => setCommentThread(thread)}>
              <img src="/assets/logo_icons/comment.svg" alt="" />
              {thread.commentCount || 0} Comments
            </button>
            <button type="button" onClick={() => setShareThread(thread)}>
              <img src="/assets/logo_icons/share_icon.svg" alt="" />
              Share
            </button>
          </div>
        </>
      )
    }

    return (
      <article className="knkt-thread" key={threadId}
        ref={selectedQuestion ? selectedQuestionRef : undefined} tabIndex={selectedQuestion ? -1 : undefined}>
        {renderThreadHeader()}
        {renderThreadContent()}
        {renderThreadActions()}
      </article>
    )
  }

  function renderThreadList() {
    return (
      <>
        {threadsLoading && !threadData.length ? (
          Array.from({ length: 3 }, (_, index) => (
            <article className="knkt-thread knkt-thread-skeleton" key={index} />
          ))
        ) : threadData.length ? (
          threadData.map(renderThread)
        ) : (
          <div className="knkt-empty-threads">
            <img src="/assets/logo_icons/empty-posts.webp" alt="" />
            <h2>No threads found</h2>
            <p>There are no threads available for this topic yet.</p>
          </div>
        )}
        {threadsLoading && threadData.length > 0 && (
          <LoadingSkeleton label="Refreshing threads…" variant="card" count={1} />
        )}
      </>
    )
  }

  function renderThreadReport() {
    return (
      <>
        {reportThreadId && (
          <ReportPostModal
            postId={reportThreadId}
            contentLabel="Thread"
            reportAction={reportThread}
            onClose={() => setReportThreadId(null)}
          />
        )}
      </>
    )
  }

  function renderThreadShare() {
    return (
      <>
        {shareThread && (
          <div
            className="post-share-backdrop"
            role="presentation"
            onClick={() => setShareThread(null)}
          >
            <div
              className="post-share-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="share-thread-title"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                className="post-share-close"
                type="button"
                aria-label="Close"
                onClick={() => setShareThread(null)}
              >
                ×
              </button>
              <h2 id="share-thread-title">Share Thread</h2>
              <button className="post-share-action" type="button" onClick={handleShareThread}>
                Share
              </button>
              <button className="post-share-action" type="button" onClick={copyThreadShareLink}>
                Copy Link
              </button>
            </div>
          </div>
        )}
      </>
    )
  }

  function renderThreadComments() {
    return (
      <>
        {commentThread && (
          <CommentsModal
            post={{
              ...commentThread,
              description: commentThread.body || commentThread.question || '',
              thumbnail:
                commentThread.thumbnail ||
                commentThread.videoThumbnail ||
                commentThread.mediaThumbnail ||
                '',
              commentCount: commentThread.commentCount || 0,
            }}
            getCommentsAction={getThreadComments}
            commentAction={createThreadComment}
            replyAction={createThreadCommentReply}
            repliesAction={getThreadCommentReplies}
            commentReportAction={reportThreadComment}
            commentDeleteAction={deleteThreadComment}
            commentLikeAction={updateThreadCommentLike}
            onClose={() => setCommentThread(null)}
            onCommentCountChange={(change) => {
              const id = commentThread._id || commentThread.id
              const cached = ['knkt-threads', 'knkt-thread'].flatMap(prefix =>
                client.getQueriesData({ queryKey: [prefix] }).flatMap(([, rows]) => rows || []),
              ).find(row => (row._id || row.id) === id)
              const commentCount = Math.max(0, Number((cached || commentThread).commentCount || 0) + change)
              const update = item => ({ ...item, commentCount })
              patchThread(id, update)
              setThreadData(rows => rows.map(item => (item._id || item.id) === id ? update(item) : item))
            }}
          />
        )}
      </>
    )
  }

  function renderThreadDelete() {
    return (
      <>
        {deleteThreadId && (
          <div
            className="post-delete-modal-backdrop"
            role="presentation"
            onClick={() => !isDeletingThread && setThreadToDelete(null)}
          >
            <div
              className="post-delete-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-thread-title"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                className="post-delete-modal-close"
                type="button"
                aria-label="Close"
                onClick={() => setThreadToDelete(null)}
                disabled={isDeletingThread}
              >
                ×
              </button>
              <h2 id="delete-thread-title">Delete Thread</h2>
              <p>Are you sure you want to delete this thread?</p>
              <div className="post-delete-modal-actions">
                <button
                  type="button"
                  onClick={() => setThreadToDelete(null)}
                  disabled={isDeletingThread}
                >
                  Cancel
                </button>
                <button
                  className="post-delete-confirm"
                  type="button"
                  onClick={handleDeleteThread}
                  disabled={isDeletingThread}
                >
                  {isDeletingThread ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }

  const refreshThreads = () => {
    invalidateThreads()
    setThreadRetry(current => current + 1)
  }

  function backToThreads() {
    const params = new URLSearchParams(searchParams)
    params.delete('threadId')
    focusThreadHeadingOnReturn.current = true
    setSearchParams(params, { replace: true })
  }

  return (
    <div className="knkt-page">
      <Header onQuestionCreated={refreshThreads} />
      <main className="knkt-content">
        <section className="knkt-banner"></section>

        {renderPopularTopics()}
        <div className="knkt-grid">
          <aside className="knkt-sidebar">
            <KnktQuestionPanel onCreated={refreshThreads} selectedThreadId={selectedThreadId} />
          </aside>
          <section className="knkt-threads">
            <div className="knkt-section-title">
              <div className="knkt-thread-heading">
                {questionFromPanel !== null ? (
                  <button className="knkt-back-to-threads" type="button" onClick={backToThreads}>
                    <span aria-hidden="true">←</span> Back to Threads
                  </button>
                ) : (
                  <h2 ref={threadHeadingRef} tabIndex={-1}>{threadLabels[threadFilter]}</h2>
                )}
              </div>
              <div className="knkt-thread-actions">
                <button className="knkt-new-post" type="button" onClick={openComposer}>
                  ＋ New Post
                </button>
                <div className="knkt-filter-wrap">
                  <button
                    className="knkt-filter-button"
                    type="button"
                    aria-label="Filter threads"
                    onClick={() => {
                      closeComposer()
                      setThreadFilterOpen(!threadFilterOpen)
                    }}
                  >
                    <img src="/assets/logo_icons/solar_sort-linear.svg" alt="" />
                  </button>
                  {threadFilterOpen && (
                    <div className="knkt-filter-menu action-dropdown">
                      {Object.entries(threadLabels).map(([value, label]) => (
                        <button
                          className={threadFilter === Number(value) ? 'active' : ''}
                          key={value}
                          type="button"
                          onClick={() => {
                            setThreadFilter(Number(value))
                            setThreadFilterOpen(false)
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
            {renderThreadComposer()}
            {renderThreadReadError()}
            {renderThreadList()}
            {renderThreadReport()}
            {renderThreadShare()}
            {renderThreadComments()}
            {renderThreadDelete()}
            <div ref={threadsEndRef} aria-hidden="true" />
            {isLoadingMoreThreads && (
              <article
                className="knkt-thread knkt-thread-skeleton"
                aria-label="Loading more threads"
              />
            )}
          </section>
        </div>
      </main>
    </div>
  )
}
