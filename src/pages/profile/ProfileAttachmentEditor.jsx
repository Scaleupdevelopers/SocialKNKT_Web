import './ProfileAttachmentDialog.css'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'react-toastify'
import { uploadFile } from '../../action/action'
import { ModalShell } from '../../components/modals/ModalShell'
import { useProfile } from '../../context/ProfileContext'
import { readAuth } from '../../utils/helper'
import { createPdfThumbnail } from '../../utils/pdfThumbnail'
import { attachmentUrls, writeAttachmentField } from './profileAttachments'

const imageAccept = 'image/*'
const attachmentTypes = {
  headshot: { title: 'Headshots', add: 'Add image', accept: imageAccept },
  certificates_or_licences: { title: 'Certificates and licenses', add: 'Add certificate' },
  resume: { title: 'Resume', add: 'Choose resume', single: true },
}

function updatedAttachments(latest, original, url, single) {
  if (latest.includes(url)) return null
  if (!single) return [...latest, url]
  if (latest[0] !== original[0]) throw new Error('attachment-changed')
  return url
}

function useAttachmentPreview(file) {
  const [preview, setPreview] = useState(null)
  useEffect(() => {
    if (!file) return
    let active = true
    let url
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    const image = isPdf ? createPdfThumbnail(file) : Promise.resolve(file)
    image.then(blob => {
      if (!active) return
      url = URL.createObjectURL(blob)
      setPreview({ file, url })
    }).catch(() => {
      if (active) setPreview(null)
    })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [file])
  return preview && preview.file === file ? preview.url : null
}

export function ProfileAttachmentEditor({ field, profile, onClose }) {
  const config = attachmentTypes[field]
  const { authToken, setProfile } = useProfile()
  const [original] = useState(() => attachmentUrls(profile[field]))
  const [selection, setSelection] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const mounted = useRef(false)
  const uploaded = useRef(null)
  const picker = useRef(null)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  function selectFile(event) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file) return
    if (config.accept === imageAccept && !file.type.startsWith('image/')) {
      setSelection(null)
      setError('Choose an image for your headshot.')
      return
    }
    setError('')
    setSelection(file)
  }

  async function uploadSelection(file) {
    if (uploaded.current?.file === file) return uploaded.current.url
    const url = await uploadFile(file)
    uploaded.current = { file, url }
    return url
  }

  function currentSession() {
    return mounted.current && authToken && authToken === readAuth()?.token
  }

  async function save() {
    if (!selection || pending.current || !currentSession()) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      const next = await saveAttachment({
        field, original, selection, single: config.single, uploadSelection, currentSession,
      })
      if (next && currentSession()) {
        setProfile(next)
        toast.success('Attachment saved.')
        onClose()
      }
    } catch (failure) {
      if (currentSession()) setError(attachmentError(failure))
    } finally {
      pending.current = false
      if (mounted.current) setSaving(false)
    }
  }

  return createPortal(
    <ModalShell title={config.title} className="profile-attachment-editor"
      closeIcon="/assets/logo_icons/ci_close-big.svg" onClose={() => { if (!pending.current) onClose() }}>
      <AttachmentEditorBody config={config} selection={selection} error={error}
        saving={saving} onSelect={selectFile} picker={picker} onSave={save} onClose={onClose} />
    </ModalShell>,
    document.body,
  )
}

function attachmentError(failure) {
  if (failure.message === 'attachment-changed') return 'This attachment changed elsewhere. Close and reload the page to see the latest files.'
  return 'Unable to save the attachment. Try Save again.'
}

async function saveAttachment({ field, original, selection, single, uploadSelection, currentSession }) {
  const url = await uploadSelection(selection)
  return writeAttachmentField(field, currentSession, latest => updatedAttachments(latest, original, url, single))
}

function AttachmentEditorBody({ config, selection, error, saving, onSelect, picker, onSave, onClose }) {
  const preview = useAttachmentPreview(selection)
  const [failedPreview, setFailedPreview] = useState(null)
  return (
    <div className="profile-attachment-body">
      <input ref={picker} type="file" hidden accept={config.accept}
        disabled={saving} onChange={onSelect} />
      <button className="profile-attachment-upload" type="button" aria-label={config.add}
        disabled={saving} onClick={() => picker.current.click()}>
        {preview && preview !== failedPreview
          ? <img className="profile-attachment-preview" src={preview} alt="Selected file preview"
              onError={() => setFailedPreview(preview)} />
          : <img src={selection ? '/assets/logo_icons/post_card_doc.svg' : '/assets/logo_icons/upload_icon.svg'}
              alt={selection ? 'File selected' : ''} />}
        {!selection && <span>{config.add}</span>}
      </button>
      {error && <p role="alert" className="profile-attachment-error">{error}</p>}
      <div className="profile-attachment-actions">
        <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
        <button type="button" className="community-gradient-button" disabled={saving || !selection}
          onClick={onSave}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  )
}
