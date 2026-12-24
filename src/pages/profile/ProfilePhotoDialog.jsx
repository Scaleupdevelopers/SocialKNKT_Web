import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'react-toastify'
import { updateProfile } from '../../action/action'
import { ModalShell } from '../../components/modals/ModalShell'
import { readAuth } from '../../utils/helper'
import { uploadProfilePhoto } from './profilePhoto'

export function ProfilePhotoDialog({ photo, authToken, onSaved, onClose }) {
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
      const response = await updateProfile({ image: uploaded.current })
      if (!currentSession()) return
      if (response.status !== true || !response.data?.image) throw new Error('Photo save failed')
      onSaved(response.data.image)
      toast.success('Profile photo updated.')
      onClose()
    } catch {
      if (currentSession()) setError('Unable to update profile photo. Try Update again.')
    } finally {
      pending.current = false
      if (active.current) setSaving(false)
    }
  }

  function close() {
    if (!pending.current) onClose()
  }

  return createPortal(
    <ModalShell title="Update profile photo" className="profile-attachment-editor profile-photo-dialog"
      closeIcon="/assets/logo_icons/ci_close-big.svg" onClose={close}>
      <div className="profile-attachment-body">
        <img className="profile-photo-dialog-preview" src={photo.preview} alt="New profile photo" />
        {saving && <p className="profile-photo-dialog-status" role="status">Updating profile photo…</p>}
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
