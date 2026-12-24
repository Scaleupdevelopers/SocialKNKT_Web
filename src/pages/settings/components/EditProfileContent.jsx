import { LoadingSkeleton } from '../../../components/common/RequestState'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'react-toastify'
import { normalizeProfile, useProfile } from '../../../context/ProfileContext'
import { completeProfile, updateProfile, uploadFile } from '../../../action/action'
import { sections, collections, createDraft, buildPayload, validateDraft, collectionFieldErrors } from './profileDraft'
import { ProfileFields } from './ProfileFields'
import { readAuth } from '../../../utils/helper'
import { ProfileMediaPosts } from './ProfileMediaPosts'
import './ProfileEditor.css'

const editorTitles = Object.fromEntries(sections)
const fallbackPhoto = '/assets/logo_icons/profile_alt.avif'
const profilePhotoFormats = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export function EditProfileContent() {
  const context = useProfile()
  return <ProfileEditor key={context.authToken} {...context} />
}

function ProfileEditor({ profile, isLoading, error, refreshProfile, setProfile, authToken }) {
  const [active, setActive] = useState('basic')
  const [busy, setBusy] = useState(false)
  if (!profile && isLoading) {
    return <LoadingSkeleton label="Loading profile…" variant="card" count={1} />
  }
  if (!profile)
    return (
      <div role="alert">
        Unable to load profile.{' '}
        <button type="button" onClick={() => refreshProfile?.()}>
          Retry
        </button>
      </div>
    )
  return (
    <div className="settings-content profile-editor">
      <h2>Edit Profile</h2>
      {isLoading && <LoadingSkeleton label="Refreshing profile…" variant="field" count={1} />}
      {!isLoading && error && (
        <div role="alert">
          Unable to refresh profile. Your edits are still available.{' '}
          <button type="button" onClick={() => refreshProfile?.()}>
            Retry
          </button>
        </div>
      )}
      <div className="settings-content-body">
        <nav className="settings-menu edit-profile-menu" aria-label="Edit profile sections">
          {sections.map(([key, label]) => (
            <button
              key={key}
              type="button"
              disabled={busy}
              aria-current={active === key ? 'page' : undefined}
              className={active === key ? 'active' : ''}
              onClick={() => setActive(key)}
            >
              {label}
              {active === key && <span aria-hidden="true">‹</span>}
            </button>
          ))}
        </nav>
        {active === 'media' ? (
          <ProfileMediaPosts key={profile.id} profile={profile} authToken={authToken}
            onBusy={setBusy} />
        ) : <SectionEditor
          key={`${profile.id}-${active}`}
          section={active}
          profile={profile}
          onSaved={setProfile}
          onBusy={setBusy}
        />}
      </div>
    </div>
  )
}

function SectionEditor({ section, profile, onSaved, onBusy }) {
  const [draft, setDraft] = useState(() => createDraft(profile, section))
  const [photo, setPhoto] = useState(null)
  const uploadedPhoto = useRef(null)
  useEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.preview)
  }, [photo])
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const disabled = saving || uploading
  const [error, setError] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [revision, setRevision] = useState(0)
  const pending = useRef(false)

  function selectPhoto(file) {
    if (!file) return
    if (!Object.hasOwn(profilePhotoFormats, file.type)) {
      setError('Choose a JPG, PNG or WebP profile photo.')
      return
    }
    uploadedPhoto.current = null
    setPhoto({ file, preview: URL.createObjectURL(file) })
    setError('')
  }

  async function uploadPhoto(file) {
    if (uploadedPhoto.current?.file === file) return uploadedPhoto.current.url
    const url = await uploadFile(file, profilePhotoFormats[file.type])
    uploadedPhoto.current = { file, url }
    return url
  }

  const save = async (event) => {
    event.preventDefault()
    if (pending.current) return
    setAttempted(true)
    if (!event.currentTarget.checkValidity()) return
    const invalid = validateDraft(section, draft, profile)
    if (invalid) {
      setError('')
      return
    }
    pending.current = true
    setSaving(true)
    onBusy(true)
    setError('')
    const token = readAuth()?.token
    try {
      const payload = buildPayload(section, draft, profile)
      if (photo) payload.image = await uploadPhoto(photo.file)
      if (token !== readAuth()?.token) return

      const saveProfile = section === 'pronunciation' ? completeProfile : updateProfile
      const response = await saveProfile(payload)
      if (token !== readAuth()?.token) return
      if (response.status !== true || !response.data) throw new Error('Update failed')
      const next = normalizeProfile(response.data)
      onSaved(next)
      uploadedPhoto.current = null
      setPhoto(null)
      setDraft(createDraft(next, section))
      setRevision((value) => value + 1)
      setAttempted(false)
      toast.success('Profile saved.')
    } catch {
      setError('Unable to save profile. Check your details and try Save again.')
    } finally {
      pending.current = false
      setSaving(false)
      onBusy(false)
    }
  }
  const cancel = () => {
    uploadedPhoto.current = null
    setPhoto(null)
    setDraft(createDraft(profile, section))
    setRevision((value) => value + 1)
    setError('')
    setAttempted(false)
  }
  return (
    <section className="privacy-settings edit-profile-details">
      {!collections[section] && <h3>{editorTitles[section]}</h3>}
      <form onSubmit={save} noValidate onInvalid={(event) => event.preventDefault()} className={attempted ? 'profile-validation-attempted' : ''}>
        <fieldset className="profile-editor-fields" disabled={disabled}>
          {section === 'basic' && (
            <ProfilePhotoField image={profile.image} preview={photo?.preview}
              disabled={disabled} onSelect={selectPhoto} />
          )}
          <ProfileFields
            key={revision}
            section={section}
            draft={draft}
            errors={attempted ? collectionFieldErrors(section, draft, profile) : []}
            onChange={setDraft}
            onBusy={(value) => {
              setUploading(value)
              onBusy(value)
            }}
          />
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {uploading && <p role="status">Uploading file…</p>}
        <div className="edit-profile-actions">
          <button type="button" disabled={disabled} onClick={cancel}>
            Cancel
          </button>
          <button className="community-gradient-button" type="submit" disabled={disabled}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </section>
  )
}

function ProfilePhotoField({ image, preview, disabled, onSelect }) {
  const picker = useRef(null)
  const action = image && image !== fallbackPhoto ? 'Replace profile photo' : 'Add profile photo'
  return (
    <div className="profile-photo-field">
      <img src={preview || image || fallbackPhoto} alt="Profile photo preview" />
      <input ref={picker} type="file" hidden disabled={disabled}
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          onSelect(file)
        }}
      />
      <button type="button" disabled={disabled} onClick={() => picker.current?.click()}>
        {action}
      </button>
    </div>
  )
}
