import { useEffect, useState } from 'react'
import './PostAttachmentPreview.css'

export function PostAttachmentPreview({ file, onRemove, isSubmitting }) {
  const [preview, setPreview] = useState(null)
  const isImage = file.type.startsWith('image/')
  const isVideo = file.type.startsWith('video/')

  useEffect(() => {
    if (!isImage && !isVideo) return
    const url = URL.createObjectURL(file)
    setPreview({ file, url })
    return () => URL.revokeObjectURL(url)
  }, [file, isImage, isVideo])

  const url = preview?.file === file ? preview.url : null

  return (
    <div className="post-attachment-preview" aria-label="Selected attachment" role="group">
      {isImage && url && <img src={url} alt="Selected photo preview" />}
      {isVideo && url && <video src={url} aria-label="Selected video preview" controls playsInline preload="metadata" />}
      <div className="post-attachment-details">
        <span>{file.name}</span>
        <button type="button" onClick={onRemove} disabled={isSubmitting} aria-label="Remove attachment">×</button>
      </div>
    </div>
  )
}
