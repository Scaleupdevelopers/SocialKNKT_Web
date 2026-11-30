import { LoadingSkeleton } from '../../components/common/RequestState'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createPost, getAllMyFeed, updateBannerImage, updateProfile, uploadFile } from '../../action/action'
import { useProfile } from '../../context/ProfileContext'
import { ContentPhotos } from './ContentPhotos'
import './AddMedia.css'

export function AddMedia() {
  const context = useProfile()
  return (
    <MediaSetup key={context.authToken || context.profile?.id || 'setup'} context={context} />
  )
}

function MediaSetup({ context }) {
  const navigate = useNavigate()
  const { profile, isLoading, refreshProfile, setProfile } = context
  const [content, setContent] = useState([])
  const published = useRef(new Map())
  const [photo, setPhoto] = useState(null)
  const [banner, setBanner] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const mounted = useRef(false)
  const uploaded = useRef(new WeakMap())
  const saved = useRef({ photo: null, banner: null })

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  function selectFile(file, change) {
    if (!file || busy.current) return
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError('Choose a PNG or JPG image up to 10 MB.')
      return
    }
    setError('')
    change(file)
  }

  async function upload(file) {
    if (uploaded.current.has(file)) return uploaded.current.get(file)
    const url = await uploadFile(file)
    uploaded.current.set(file, url)
    return url
  }

  async function savePhoto() {
    if (!photo || saved.current.photo === photo) return
    const image = await upload(photo)
    if (!mounted.current) return
    const response = await updateProfile({
      image,
      bio: profile.bio || '',
      website: profile.website || '',
    })
    if (response.status !== true || !response.data) throw new Error('Photo save failed')
    saved.current.photo = photo
    if (mounted.current) setProfile(response.data)
  }

  async function saveBanner() {
    if (!banner || saved.current.banner === banner) return
    const banner_image = await upload(banner)
    if (!mounted.current) return
    const response = await updateBannerImage(banner_image)
    if (response.status !== true) throw new Error('Banner save failed')
    saved.current.banner = banner
    if (mounted.current) setProfile((current) => ({ ...current, banner_image }))
  }

  async function saveContent(item) {
    const previous = published.current.get(item.file)
    if (previous?.status === 'saved') return
    if (previous?.status === 'uncertain') {
      const response = await getAllMyFeed(0, 100)
      const payload = response.data
      const posts = Array.isArray(payload) ? payload : payload?.data || []
      if (!posts.some((post) => post.media === previous.media)) {
        throw new Error('confirmation-pending')
      }
      previous.status = 'saved'
      return
    }
    const media = await upload(item.file)
    if (!mounted.current) return
    // Mark before sending: a lost response does not prove the post was not created.
    const record = { status: 'uncertain', media }
    published.current.set(item.file, record)
    const response = await createPost({
      media, mediaType: 'image', description: item.caption, postType: item.audience,
    })
    if (response.status !== true) throw new Error('confirmation-pending')
    record.status = 'saved'
  }

  async function saveContentPhotos() {
    for (const item of content) {
      if (!mounted.current) return
      await saveContent(item)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy.current || !profile) return
    busy.current = true
    setSaving(true)
    setError('')
    try {
      await savePhoto()
      if (!mounted.current) return
      await saveBanner()
      await saveContentPhotos()
      if (mounted.current) navigate('/home')
    } catch {
      if (mounted.current)
        setError('Unable to finish saving. Your selections are kept. Continue to retry safely. If a post cannot be confirmed, check your profile before trying to publish it again.')
    } finally {
      busy.current = false
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <main className="media-page">
      <header className="media-header">
        <button type="button" disabled={saving} onClick={() => navigate('/home')}>
          <img src="/assets/logo_icons/app_logo.png" alt="SocialKNKT" />
        </button>
      </header>
      <section className="media-card" aria-labelledby="media-title">
        <div className="media-progress">
          <span />
        </div>
        <h1 id="media-title">You’re almost there!</h1>
        <p>Add a few details to finish setting up your account</p>
        {!profile &&
          (isLoading ? (
            <LoadingSkeleton label="Loading profile…" variant="media" count={1} />
          ) : (
            <p role="alert">
              Unable to load profile.{' '}
              <button type="button" onClick={refreshProfile}>
                Retry
              </button>
            </p>
          ))}
        {profile && isLoading && (
          <LoadingSkeleton label="Refreshing profile…" variant="field" count={1} />
        )}
        <form className="media-form" onSubmit={submit}>
          <h2>Profile</h2>
          <div className="profile-media-grid">
            <UploadBox
              label="Profile Picture"
              file={photo}
              disabled={saving}
              onChange={(file) => selectFile(file, setPhoto)}
              small
            />
            <UploadBox
              label="Banner"
              file={banner}
              disabled={saving}
              onChange={(file) => selectFile(file, setBanner)}
            />
          </div>
          <h2>Add Content</h2>
          <ContentPhotos items={content} onChange={setContent} profile={profile}
            disabled={saving} locked={published.current} onError={setError} />
          {error && <p role="alert">{error}</p>}
          <button className="media-continue" type="submit" disabled={saving || !profile}>
            {saving ? 'Saving…' : 'Continue'}
          </button>
          <button
            className="media-skip"
            type="button"
            disabled={saving}
            onClick={() => navigate('/home')}
          >
            Skip for now
          </button>
        </form>
      </section>
    </main>
  )
}

function UploadBox({ label, file, onChange, disabled = false, small = false }) {
  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return (
    <label className={'upload-box ' + (small ? 'upload-box-small' : '')}>
      <span>{label}</span>
      <input
        type="file"
        aria-label={label}
        accept="image/png,image/jpeg"
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.files[0])
          event.target.value = ''
        }}
      />
      {preview ? (
        <img className="media-preview" src={preview} alt={file.name} />
      ) : (
        <span className="upload-placeholder">
          <img src="/assets/logo_icons/upload_icon.svg" alt="" />
          <small>png or .jpg formats only</small>
        </span>
      )}
    </label>
  )
}
