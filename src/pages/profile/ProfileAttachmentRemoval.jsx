import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'react-toastify'
import { ModalShell } from '../../components/modals/ModalShell'
import { useProfile } from '../../context/ProfileContext'
import { readAuth } from '../../utils/helper'
import { removeAttachmentUrl, writeAttachmentField } from './profileAttachments'

const headings = {
  headshot: { title: 'Delete headshots', item: 'Headshot' },
  certificates_or_licences: { title: 'Delete certificates', item: 'Certificate' },
  resume: { title: 'Delete resume', item: 'Resume' },
}

export function ProfileAttachmentDeleteButton({ label, onClick, showLabel = false, visible = true }) {
  if (!visible) return null
  return <button type="button" className="profile-attachment-delete" aria-label={label} title={label} onClick={onClick}>
    <img src="/assets/logo_icons/red_delete_icon.svg" alt="" />
    {showLabel && <span>{label}</span>}
  </button>
}

export function ProfileAttachmentRemoval({ field, files, initialUrl, onClose }) {
  const { title, item } = headings[field]
  const single = field === 'resume'
  const { authToken, setProfile } = useProfile()
  const [selected, setSelected] = useState(() => initialUrl ? removalTarget(files, initialUrl, item) : null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const active = useRef(false)
  const safeAction = useRef(null)
  const list = useRef(null)
  const returnIndex = useRef(null)

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  useEffect(() => {
    const row = list.current?.querySelectorAll('button')[returnIndex.current]
    const target = row || safeAction.current
    target?.focus()
    returnIndex.current = null
  }, [selected])

  function currentSession() {
    return active.current && authToken && authToken === readAuth()?.token
  }

  function finish(restoreRow) {
    if (single) onClose()
    else {
      if (restoreRow) returnIndex.current = selected.index
      setSelected(null)
      setError('')
    }
  }

  function dismiss() {
    if (pending.current) return
    if (selected) finish(true)
    else onClose()
  }

  async function remove() {
    if (!selected || pending.current || !currentSession()) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      const next = await writeAttachmentField(field, currentSession, latest => removeAttachmentUrl(latest, selected, single))
      if (!next || !currentSession()) return
      setProfile(next)
      toast.success('Attachment removed from your profile.')
      finish(false)
    } catch (failure) {
      if (currentSession()) setError(removalError(failure))
    } finally {
      pending.current = false
      if (active.current) setSaving(false)
    }
  }

  const dialogTitle = selected ? `Delete ${selected.label.toLowerCase()}` : title
  const dialogClass = selected ? 'post-delete-modal profile-attachment-confirmation' : 'profile-attachment-removal'
  return createPortal(
    <ModalShell title={dialogTitle} className={dialogClass} showHeading={false} onClose={dismiss}>
      {selected
        ? <RemovalConfirmation title={dialogTitle} label={selected.label} saving={saving} error={error}
            safeAction={safeAction} onCancel={dismiss} onDelete={remove} />
        : <>
          <div className="community-modal-heading">
            <h2>{title}</h2>
            <button type="button" ref={safeAction} aria-label={`Close ${title}`} onClick={onClose}>×</button>
          </div>
          <RemovalList files={files} item={item} showImages={field === 'headshot'}
            listRef={list} onSelect={setSelected} />
        </>}
    </ModalShell>,
    document.body,
  )
}

function RemovalConfirmation({ title, label, saving, error, safeAction, onCancel, onDelete }) {
  return <>
    <button type="button" className="post-delete-modal-close" aria-label={`Close ${title}`}
      aria-disabled={saving} onClick={onCancel}>×</button>
    <h2>{title}</h2>
    <p>Remove {label.toLowerCase()} from your profile?</p>
    {error && <p role="alert" className="profile-attachment-error">{error}</p>}
    <div className="post-delete-modal-actions">
      <button type="button" ref={safeAction} aria-disabled={saving} onClick={onCancel}>Cancel</button>
      <button type="button" className="post-delete-confirm" aria-disabled={saving}
        onClick={onDelete}>{saving ? 'Deleting…' : 'Delete'}</button>
    </div>
  </>
}

function removalError(failure) {
  if (failure.message === 'legacy-resume-list') return 'This profile has multiple legacy resumes. Contact support to remove them individually.'
  return 'Unable to remove the attachment. Try again.'
}

function RemovalList({ files, item, showImages, listRef, onSelect }) {
  if (!files.length) return <p className="profile-attachment-remove-copy">No files remaining.</p>
  return <ul className="profile-attachment-removal-list" ref={listRef}>
    {files.map((url, index) => {
      const label = `${item} ${index + 1}`
      return <li key={`${url}-${index}`}>
        {showImages ? <img className="profile-attachment-removal-thumbnail" src={url} alt="" />
          : <img className="profile-attachment-removal-document" src="/assets/logo_icons/post_card_doc.svg" alt="" />}
        <span>{label}</span>
        <ProfileAttachmentDeleteButton label={`Delete ${label.toLowerCase()}`}
          onClick={() => onSelect(removalTarget(files, url, label, index))} />
      </li>
    })}
  </ul>
}

function removalTarget(files, url, label, index = files.indexOf(url)) {
  return {
    url,
    label,
    index,
    occurrence: files.slice(0, index + 1).filter(file => file === url).length || 1,
    count: files.filter(file => file === url).length || 1,
  }
}
