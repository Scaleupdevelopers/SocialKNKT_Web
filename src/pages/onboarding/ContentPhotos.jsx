import { useEffect, useRef, useState } from 'react'
import { PostComposerDialog, PostComposerUser, PostComposerEditor } from '../../components/modals/PostComposerContent'

const audienceNames = { 1: 'Professional', 2: 'Personal', 3: 'Both' }
const audienceValues = { Professional: 1, Personal: 2, Both: 3 }

export function ContentPhotos({ items, onChange, profile, disabled, locked, onError }) {
  const [editing, setEditing] = useState(null)
  const previews = useRef(new Map())
  useEffect(() => {
    const urls = previews.current
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [])

  function selectFiles(event) {
    const files = [...event.target.files]
    event.target.value = ''
    if (disabled || !files.length) return
    if (files.some((file) => !['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024)) {
      onError('Choose PNG or JPG images up to 10 MB each.')
      return
    }
    const next = files.map((file) => {
      const preview = URL.createObjectURL(file)
      previews.current.set(file, preview)
      return { file, preview, caption: '', audience: 3 }
    })
    onError('')
    setEditing({ items: [...items, ...next], index: items.length })
  }

  function closeEditor() {
    for (const item of editing.items) {
      if (!items.some((saved) => saved.file === item.file)) release(item)
    }
    setEditing(null)
  }

  function release(item) {
    URL.revokeObjectURL(item.preview)
    previews.current.delete(item.file)
  }

  function remove(item) {
    release(item)
    onChange(items.filter((entry) => entry !== item))
  }

  return (
    <>
      <div className="content-photos">
        {items.map((item, index) => (
          <div className="content-photo" key={item.preview}>
            <button type="button" disabled={disabled} aria-label={`Preview photo ${index + 1}`}
              onClick={() => setEditing({ items: [...items], index })}>
              <img src={item.preview} alt={item.file.name} />
            </button>
            <button type="button" className="content-remove" aria-label={`Remove photo ${index + 1}`}
              disabled={disabled || locked.has(item.file)} onClick={() => remove(item)}>×</button>
            {locked.has(item.file) && <span className="content-photo-status">
              {locked.get(item.file).status === 'saved' ? 'Posted' : 'Checking post'}
            </span>}
          </div>
        ))}
        <label className={`upload-box content-add ${items.length ? 'content-add-small' : ''}`}>
          <input type="file" aria-label="Content photos" multiple accept="image/png,image/jpeg"
            disabled={disabled} onChange={selectFiles} />
          <span className="upload-placeholder">
            <img src="/assets/logo_icons/upload_icon.svg" alt="" />
            <small>{items.length ? 'Add' : 'Add photos · PNG or JPG'}</small>
          </span>
        </label>
      </div>
      {editing && <ContentPreview editing={editing} setEditing={setEditing} profile={profile}
        locked={locked} onCancel={closeEditor} onSave={() => {
          onChange(editing.items)
          setEditing(null)
        }} />}
    </>
  )
}

function ContentPreview({ editing, setEditing, profile, locked, onCancel, onSave }) {
  const item = editing.items[editing.index]
  const readOnly = locked.has(item.file)
  function update(changes) {
    setEditing((current) => ({ ...current, items: current.items.map((entry, index) =>
      index === current.index ? { ...entry, ...changes } : entry) }))
  }
  function move(direction) {
    setEditing((current) => ({ ...current, index: current.index + direction }))
  }
  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow }
  }, [])
  return (
    <PostComposerDialog onClose={onCancel} mediaPreview>
      <PostComposerUser showAudienceIcon={false} profile={profile} value={audienceNames[item.audience]} disabled={readOnly}
        onChange={(type) => update({ audience: audienceValues[type] })} />
      <PostComposerEditor label="Caption" placeholder="Add caption to this media" value={item.caption} disabled={readOnly}
        onChange={(caption) => update({ caption })} />
      <div className="content-preview-image">
        <img src={item.preview} alt={`Photo ${editing.index + 1} preview`} />
        {editing.items.length > 1 && <>
        <button type="button" aria-label="Previous photo" disabled={editing.index === 0} onClick={() => move(-1)}>‹</button>
        <button type="button" aria-label="Next photo" disabled={editing.index === editing.items.length - 1} onClick={() => move(1)}>›</button>
        </>}
      </div>
      <p className="content-preview-count">{editing.index + 1} / {editing.items.length}</p>
      <div className="content-preview-actions">
        <button type="button" className="community-gradient-button" onClick={onSave}>Save</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </PostComposerDialog>
  )
}
