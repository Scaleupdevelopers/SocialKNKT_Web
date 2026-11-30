import { useEffect, useRef } from 'react'
import './ModalShell.css'

export function ModalShell({ title, onClose, className = '', children, headingClassName = 'community-modal-heading', backdropClassName = 'community-modal-backdrop', closeIcon, showHeading = true }) {
  const dialogRef = useRef(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])
  useEffect(() => {
    const previous = document.activeElement
    const dialog = dialogRef.current
    dialog?.querySelector('button')?.focus()
    const onKey = (event) => {
      if (event.key === 'Escape') {
        // Let an expanded dropdown consume Escape before closing its parent dialog.
        const expanded = dialog.querySelector('[aria-haspopup][aria-expanded="true"]')
        if (expanded?.parentElement.contains(event.target)) return
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const controls = [
        ...dialog.querySelectorAll(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
        ),
      ]
      const first = controls[0],
        last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    dialog?.addEventListener('keydown', onKey)
    return () => {
      dialog?.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [])
  return (
    <div
      className={backdropClassName}
      role="presentation"
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <section
        ref={dialogRef}
        className={`community-modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        {showHeading && <div className={headingClassName}>
          <h2>{title}</h2>
          <button type="button" aria-label={`Close ${title}`} onClick={onClose}>
            {closeIcon ? <img src={closeIcon} alt="" /> : '×'}
          </button>
        </div>}
        {children}
      </section>
    </div>
  )
}
