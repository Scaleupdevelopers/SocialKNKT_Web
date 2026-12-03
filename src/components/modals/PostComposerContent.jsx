import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LoadingSkeleton } from '../common/RequestState'
import { ModalShell } from './ModalShell'
import '../../layouts/Header.css'

export function PostComposerDialog({ onClose, children, mediaPreview = false, className = '' }) {
  return createPortal(
    <ModalShell title="Post" className={`post-composer-modal${mediaPreview ? ' content-preview-modal' : ''} ${className}`.trim()} onClose={onClose}
      showHeading={!mediaPreview}
      headingClassName="post-modal-heading" backdropClassName="post-modal-backdrop"
      closeIcon="/assets/logo_icons/ci_close-big.svg">
      {children}
    </ModalShell>,
    document.body,
  )
}

export function PostComposerUser({ profile, isLoading, value, onChange, disabled = false, showAudienceIcon = true }) {
  const name = composerUserName(profile)
  return (
    <div className="post-modal-user">
      <img src={profile?.image || '/assets/logo_icons/profile_alt.avif'} alt="" onError={(event) => {
        const fallback = '/assets/logo_icons/profile_alt.avif'
        if (event.currentTarget.getAttribute('src') !== fallback) event.currentTarget.src = fallback
      }} />
      <div>
        {isLoading ? <LoadingSkeleton label="Loading profile…" variant="field" count={1} /> : <h3>{name}</h3>}
        <PostComposerAudience value={value} onChange={onChange} disabled={disabled} showIcon={showAudienceIcon} />
      </div>
    </div>
  )
}

function composerUserName(profile) {
  if (!profile) return 'You'
  return profile.fullName || [profile.fname, profile.lname].filter(Boolean).join(' ') || profile.username || 'You'
}

function PostComposerAudience({ value, onChange, disabled, showIcon }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  useEffect(() => {
    const closeOutside = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', closeOutside)
    return () => document.removeEventListener('mousedown', closeOutside)
  }, [])
  return (
    <div className="post-profile-selector" ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }} onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault()
          setOpen(false)
          root.current?.querySelector('button')?.focus()
        }
      }}>
      <button type="button" aria-label={`Audience: ${value}`} aria-haspopup="menu"
        aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        {showIcon && <ProfileTypeIcon type={value} />}{value}
        <img className="post-modal-caret" src="/assets/logo_icons/postadddropdown.svg" alt="" />
      </button>
      {open && <div className="post-profile-menu action-dropdown" role="menu" aria-label="Audience">
        {['Both', 'Personal', 'Professional'].map(type => (
          <button type="button" key={type} role="menuitem" onPointerDown={(event) => event.preventDefault()} onClick={() => {
            onChange(type)
            setOpen(false)
            root.current?.querySelector('button')?.focus()
          }}><ProfileTypeIcon type={type} />{type}</button>
        ))}
      </div>}
    </div>
  )
}

export function PostComposerEditor({ value, onChange, disabled = false, label = 'Post content', placeholder = 'What new with you?' }) {
  const [focused, setFocused] = useState(false)
  return (
    <div className="post-modal-editor">
      <textarea placeholder={focused ? '' : placeholder} aria-label={label}
        value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
      {!focused && !value && <img src="/assets/logo_icons/editPost.svg" alt="" />}
    </div>
  )
}

function ProfileTypeIcon({ type }) {
  const icons = { Professional: 'Professional.svg', Personal: 'personal.svg', Both: 'User and Briefcase Icon.png' }
  const icon = icons[type] || icons.Both
  return <img className="profile-type-icon" src={`/assets/logo_icons/${icon}`} alt="" />
}
