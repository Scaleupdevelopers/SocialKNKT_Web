import { useEffect, useState, useSyncExternalStore } from 'react'
import { getPrivatePostImage } from '../../action/action'
import { AUTH_STORAGE_KEY, readAuth } from '../../utils/helper'

const privateImagePrefix = '/private-post-image/'

function subscribeToImageSession(update) {
  function onStorage(event) {
    if (!event.key || event.key === AUTH_STORAGE_KEY) update()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener('auth-change', update)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('auth-change', update)
  }
}

function readToken() {
  return readAuth()?.token ?? ''
}

export function PostImage({ src, ...props }) {
  if (!src?.startsWith(privateImagePrefix)) return <img src={src} {...props} />
  return <PrivateImage key={src} path={src} {...props} />
}

function PrivateImage({ path, alt, ...props }) {
  const token = useSyncExternalStore(subscribeToImageSession, readToken)
  const [image, setImage] = useState(null)

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    let objectUrl
    getPrivatePostImage(path, controller.signal).then((blob) => {
      if (controller.signal.aborted || token !== readToken()) return
      objectUrl = URL.createObjectURL(blob)
      setImage({ token, url: objectUrl })
    }).catch(() => {
      if (!controller.signal.aborted && token === readToken()) setImage({ token, url: null })
    })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path, token])

  if (!token || image?.token !== token) return null
  if (!image.url) return <span role="status">Image unavailable.</span>
  return <img src={image.url} alt={alt} {...props} />
}
