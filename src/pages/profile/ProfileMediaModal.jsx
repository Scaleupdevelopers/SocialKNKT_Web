import { useEffect, useRef, useState } from 'react'
import { loadPdfDocument } from '../../utils/pdfThumbnail'
import { ModalShell } from '../../components/modals/ModalShell'
import { ProfileAttachmentDeleteButton } from './ProfileAttachmentRemoval'


function fileType(url) {
  const path = new URL(url).pathname.toLowerCase()
  if (path.endsWith('.pdf')) return 'pdf'
  if (/\.(docx?|pptx?|xlsx?)$/.test(path)) return 'unsupported'
  return 'image'
}

export function ProfileMediaModal({ title, files, initialIndex = 0, onClose, onRemove }) {
  const [index, setIndex] = useState(Math.min(initialIndex, files.length - 1))
  const [attempt, setAttempt] = useState(0)
  const preview = useRef(null)
  useEffect(() => { if (preview.current) preview.current.scrollTop = 0 }, [index, attempt])
  const selected = files[index]
  const move = (offset) => setIndex((current) => (current + offset + files.length) % files.length)
  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow }
  }, [])
  if (!selected) return null
  return (
    <ModalShell title={title} onClose={onClose} className="profile-media-modal">
      <div className="profile-media-stage" onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') { event.preventDefault(); preview.current?.focus(); move(-1) }
        if (event.key === 'ArrowRight') { event.preventDefault(); preview.current?.focus(); move(1) }
      }}>
        <div className="profile-preview-scroll" ref={preview} tabIndex={0}
          role="region" aria-label={`${title} preview`}>
          <MediaPreview key={`${fileType(selected)}-${attempt}`} url={selected} label={`${title} ${index + 1}`} onRetry={() => {
            preview.current?.focus()
            setAttempt((value) => value + 1)
          }} />
        </div>
        {files.length > 1 && <>
          <button className="profile-viewer-arrow previous" aria-label="Previous file" onClick={() => move(-1)}>‹</button>
          <button className="profile-viewer-arrow next" aria-label="Next file" onClick={() => move(1)}>›</button>
        </>}
      </div>
      {files.length > 1 && <div className="profile-viewer-pagination" aria-label="Choose file">
        {files.map((url, position) => <button key={`${url}-${position}`}
          aria-label={`View ${title} ${position + 1}`} aria-current={position === index ? 'true' : undefined}
          onClick={() => setIndex(position)}><span /></button>)}
      </div>}
      <span className="profile-viewer-count" aria-live="polite">{index + 1} / {files.length}</span>
      <ProfileAttachmentDeleteButton visible={Boolean(onRemove)} label="Delete resume" showLabel
        onClick={() => onRemove(selected)} />
    </ModalShell>
  )
}

function PreviewFailure({ url, onRetry }) {
  return <div className="profile-preview-failure" role="alert">
    <p>Preview unavailable. You can open the original file.</p>
    {onRetry && <button type="button" onClick={onRetry}>Retry preview</button>}
    <a href={url} target="_blank" rel="noreferrer">Open original</a>
  </div>
}

function MediaPreview({ url, label, onRetry }) {
  const [loaded, setLoaded] = useState(null)
  const [failed, setFailed] = useState('')
  const type = fileType(url)
  if (type === 'pdf') return <PdfPreview key={url} url={url} onRetry={onRetry} />
  if (type === 'unsupported' || failed === url) return <PreviewFailure url={url} onRetry={onRetry} />
  const ready = loaded?.url === url
  return <div className="profile-image-preview" aria-busy={!ready}>
    {!ready && loaded && <img className="profile-viewer-image profile-previous-image"
      src={loaded.url} alt="" aria-hidden="true" />}
    {!ready && <PreviewLoading hasImage={Boolean(loaded)} />}
    <img key={url} className="profile-viewer-image" src={url} alt={label}
      style={{ visibility: ready ? 'visible' : 'hidden' }}
      onLoad={() => setLoaded({ url })} onError={() => setFailed(url)} />
  </div>
}

function PreviewLoading({ hasImage }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 180)
    return () => clearTimeout(timer)
  }, [])
  if (!visible) return null
  if (!hasImage) return <PreviewShimmer label="Loading image" fill />
  return <div className="profile-image-loading" role="status"><span>Loading image…</span></div>
}

function PreviewShimmer({ label, fill = false }) {
  return <div className={fill ? 'profile-preview-shimmer profile-preview-shimmer-fill' : 'profile-preview-shimmer'}
    role={label ? 'status' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    {label && <span className="loading-skeleton-label">{label}</span>}
  </div>
}

function PdfPreview({ url, onRetry }) {
  const [pdf, setPdf] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    let task
    loadPdfDocument(url)
      .then((loadingTask) => {
        if (!active) return loadingTask.destroy()
        task = loadingTask
        return task.promise
      })
      .then((document) => { if (active) setPdf(document) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false; task?.destroy() }
  }, [url])
  if (failed) return <PreviewFailure url={url} onRetry={onRetry} />
  if (!pdf) return <PreviewShimmer label="Loading document" fill />
  return <div className="profile-pdf-pages">
    {Array.from({ length: pdf.numPages }, (_, index) => <PdfPage key={index} pdf={pdf} number={index + 1} />)}
    <a href={url} target="_blank" rel="noreferrer">Open original document</a>
  </div>
}

function PdfPage({ pdf, number }) {
  const holder = useRef(null)
  const canvas = useRef(null)
  const [visible, setVisible] = useState(false)
  const [state, setState] = useState('loading')
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect() }
    }, { rootMargin: '300px' })
    observer.observe(holder.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!visible) return
    let active = true
    let render
    pdf.getPage(number).then((page) => {
      if (!active) return
      const viewport = page.getViewport({ scale: 1000 / page.getViewport({ scale: 1 }).width })
      canvas.current.width = viewport.width
      canvas.current.height = viewport.height
      render = page.render({ canvasContext: canvas.current.getContext('2d'), viewport })
      return render.promise
    }).then(() => { if (active) setState('ready') })
      .catch(() => { if (active) setState('failed') })
    return () => { active = false; render?.cancel() }
  }, [pdf, number, visible])
  return <div ref={holder} className="profile-pdf-page">
    {state === 'failed' ? <p role="alert">Unable to display page {number}. Open the original document below.</p>
      : <canvas ref={canvas} hidden={state !== 'ready'} role="img" aria-label={`Document page ${number}`} />}
    {state === 'loading' && <PreviewShimmer label={visible ? `Loading document page ${number}` : undefined} />}
    <span>Page {number} of {pdf.numPages}</span>
  </div>
}
