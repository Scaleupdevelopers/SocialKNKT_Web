import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'react-toastify'
import { updateBannerImage, updateProfile } from '../../action/action'
import { ModalShell } from '../../components/modals/ModalShell'
import { readAuth } from '../../utils/helper'
import { uploadProfilePhoto } from './profilePhoto'
import './ProfileAttachmentDialog.css'

export function ProfilePhotoDialog({ photo, authToken, onSaved, onClose, isBanner = false }) {
  const imageLabel = isBanner ? 'cover photo' : 'profile photo'
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const uploaded = useRef('')
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  function currentSession() {
    return active.current && Boolean(authToken) && authToken === readAuth()?.token
  }

  async function save() {
    if (pending.current || !currentSession()) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      uploaded.current ||= await uploadProfilePhoto(photo.file)
      if (!currentSession()) return
      const response = isBanner
        ? await updateBannerImage(uploaded.current)
        : await updateProfile({ image: uploaded.current })
      if (!currentSession()) return
      const image = isBanner ? response.data?.banner_image : response.data?.image
      if (response.status !== true || !image) throw new Error('Photo save failed')
      onSaved(image)
      toast.success(isBanner ? 'Cover photo updated.' : 'Profile photo updated.')
      onClose()
    } catch {
      if (currentSession()) setError(`Unable to update ${imageLabel}. Try Update again.`)
    } finally {
      pending.current = false
      if (active.current) setSaving(false)
    }
  }

  function close() {
    if (!pending.current) onClose()
  }

  return createPortal(
    <ModalShell title={`Update ${imageLabel}`} className="profile-attachment-editor profile-photo-dialog"
      closeIcon="/assets/logo_icons/ci_close-big.svg" onClose={close}>
      <div className="profile-attachment-body">
        <img className={isBanner ? 'profile-photo-dialog-banner' : 'profile-photo-dialog-preview'}
          src={photo.preview} alt={`New ${imageLabel}`} />
        {error && <p className="profile-attachment-error" role="alert">{error}</p>}
        <div className="profile-attachment-actions">
          <button type="button" disabled={saving} onClick={close}>Cancel</button>
          <button type="button" className="community-gradient-button" disabled={saving} onClick={save}>
            {saving ? 'Updating…' : 'Update'}
          </button>
        </div>
      </div>
    </ModalShell>,
    document.body,
  )
}
