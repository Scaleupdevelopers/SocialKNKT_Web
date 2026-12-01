import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { uploadFile } from '../../action/action'
import { isChatPhoto } from './chatPhotoUrl'

export const photoFormats = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export function usePhotoDraft(chat, blocked) {
  const [photo, setPhoto] = useState(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(null)
  useLayoutEffect(() => {
    if (blocked) setSending(false)
    return () => { active.current = null }
  }, [blocked])
  useEffect(() => {
    if (photo?.file) return () => URL.revokeObjectURL(photo.preview)
  }, [photo])

  function select(file) {
    if (!file) return
    if (!photoFormats[file.type]) {
      setError('Choose a JPG, PNG or WebP photo.')
      return
    }
    setPhoto({ file, preview: URL.createObjectURL(file), uploaded: '' })
    setError('')
  }

  function remove() {
    setPhoto(null)
    setError('')
  }

  async function uploadForSend(selection, attempt) {
    const url = selection.uploaded || await uploadFile(selection.file, photoFormats[selection.file.type])
    if (active.current !== attempt) return false
    if (!isChatPhoto(url)) {
      setError('This upload location does not support chat photos.')
      return false
    }
    selection.uploaded = url
    return true
  }

  async function send() {
    if (!photo || active.current || !chat.connected || chat.pending || blocked) return
    const attempt = Symbol()
    active.current = attempt
    setSending(true)
    setError('')
    try {
      if (!await uploadForSend(photo, attempt) || active.current !== attempt) return
      if (chat.send(photo.uploaded)) remove()
      else setError('Could not send photo. Try again.')
    } catch {
      if (active.current === attempt) setError('Could not send photo. Try again.')
    } finally {
      if (active.current === attempt) {
        active.current = null
        setSending(false)
      }
    }
  }

  function restore(url) {
    setPhoto({ preview: url, uploaded: url })
    setError('')
  }
  return { photo, sending, error, select, remove, restore, send }
}
