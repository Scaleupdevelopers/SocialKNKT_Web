import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useProfile } from '../../../context/ProfileContext'
import { ProfilePhotoDialog } from '../../profile/ProfilePhotoDialog'
import { invalidProfilePhoto, isProfilePhoto, profilePhotoAccept } from '../../profile/profilePhoto'
import { blockUser, reportUser } from '../../../action/action'
import { toast } from 'react-toastify'
import { ProfileBlockConfirmation } from '../../../components/modals/ProfileBlockConfirmation'
import { ReportPostModal } from '../../../components/modals/ReportPostModal/ReportPostModal'
import {
  ConnectionDropdown,
  ConnectionManager,
} from '../../../components/modals/ConnectionManager'

export function ProfileHeader({
  editProfile = false,
  canEditAvatar = false,
  photoEditingDisabled = false,
  profileOverride = null,
  isLoadingOverride = null,
  isOtherProfile = false,
  onRelationshipChanged,
}) {
  const { profile, isLoading, setProfile, refreshProfile, authToken } = useProfile()
  const displayedProfile = isOtherProfile ? profileOverride : profile
  const displayedIsLoading = isLoadingOverride ?? isLoading
  const photoDisabled = photoEditingDisabled || !profile || !authToken
  const actions = useProfileActions({
    displayedProfile,
    profileOverride,
    profile,
    onRelationshipChanged,
    refreshProfile,
  })

  return (
    <>
      <Fragment key={authToken}>
        <ProfileCover profile={displayedProfile} isOtherProfile={isOtherProfile}
          authToken={authToken} setProfile={setProfile} disabled={photoDisabled} />
        <ProfileAvatar profile={displayedProfile} editable={canEditAvatar && !isOtherProfile}
          authToken={authToken} setProfile={setProfile} disabled={photoDisabled} />
      </Fragment>
      <div className="settings-profile-details">
        <ProfileSummary
          profile={displayedProfile}
          isLoading={displayedIsLoading}
          isOtherProfile={isOtherProfile}
        />
        <ProfileActions
          profile={displayedProfile}
          isLoading={displayedIsLoading}
          isOtherProfile={isOtherProfile}
          editProfile={editProfile}
          actions={actions}
        />
      </div>
      <ProfileDialogs profile={displayedProfile} actions={actions} />
    </>
  )
}

function useProfileActions({
  displayedProfile,
  profileOverride,
  profile,
  onRelationshipChanged,
  refreshProfile,
}) {
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false)
  const [blockOverride, setBlockOverride] = useState(null)
  const [isBlocking, setIsBlocking] = useState(false)
  const [blockError, setBlockError] = useState('')
  const [blockConfirmation, setBlockConfirmation] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const blockLock = useRef(false)
  const userId = getUserId(displayedProfile)
  const accountId = getUserId(profile)
  const ownerKey = `${accountId}:${userId}`
  const currentOwner = useRef(ownerKey)
  const moreButton = useRef(null)
  const blockedByMe = getBlockedByMe(blockOverride, ownerKey, displayedProfile, accountId)
  const blockedByOther = isBlockedByOther(displayedProfile, accountId)
  const [manageOpen, setManageOpen] = useState(false)

  useEffect(() => {
    currentOwner.current = ownerKey
    setBlockOverride(null)
    setBlockConfirmation(false)
    setBlockError('')
    setReportOpen(false)
    setManageOpen(false)
    setIsMoreMenuOpen(false)
  }, [
    ownerKey,
    profileOverride?.isBlocked,
    profileOverride?.isUserBlocked,
    profileOverride?.blockedBy,
  ])

  function closeReport() {
    setReportOpen(false)
    moreButton.current?.focus()
  }

  async function refreshRelationship() {
    try {
      await refreshProfile()
      await onRelationshipChanged?.()
    } catch {
      toast.error('Profile refresh failed. Reload to see the latest relationship.')
    }
  }

  function openBlockConfirmation() {
    setBlockError('')
    setIsMoreMenuOpen(false)
    setBlockConfirmation(true)
  }

  function closeBlockConfirmation() {
    if (blockLock.current) return
    setBlockConfirmation(false)
    moreButton.current?.focus()
  }

  async function handleBlockUser() {
    if (!userId || !blockConfirmation || blockLock.current) return
    const nextBlocked = !blockedByMe
    blockLock.current = true
    setIsBlocking(true)
    setBlockError('')
    try {
      await blockUser(userId, nextBlocked)
      if (currentOwner.current !== ownerKey) return
      setBlockConfirmation(false)
      moreButton.current?.focus()
      setBlockOverride({ ownerKey, blocked: nextBlocked })
      setIsMoreMenuOpen(false)
      toast.success(nextBlocked ? 'User blocked successfully.' : 'User unblocked successfully.')
      await refreshRelationship()
    } catch {
      if (currentOwner.current === ownerKey) {
        setBlockError('Unable to update block status. Please try again.')
      }
    } finally {
      blockLock.current = false
      setIsBlocking(false)
    }
  }

  return {
    isMoreMenuOpen,
    setIsMoreMenuOpen,
    isBlocking,
    blockError,
    blockConfirmation,
    openBlockConfirmation,
    closeBlockConfirmation,
    reportOpen,
    setReportOpen,
    userId,
    ownerKey,
    moreButton,
    blockedByMe,
    blockedByOther,
    manageOpen,
    setManageOpen,
    closeReport,
    handleBlockUser,
  }
}

function getBlockedByMe(override, ownerKey, profile, accountId) {
  return override?.ownerKey === ownerKey
    ? override.blocked
    : isBlockedByAccount(profile, accountId)
}

function isBlockedByOther(profile, accountId) {
  return Boolean(profile?.blockedBy) && String(profile.blockedBy) !== String(accountId)
}

function useHeaderPhoto(setProfile, field, invalidMessage) {
  const [photo, setPhoto] = useState(null)
  useEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.preview)
  }, [photo])

  function selectPhoto(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!isProfilePhoto(file)) {
      toast.error(invalidMessage)
      return
    }
    setPhoto({ file, preview: URL.createObjectURL(file) })
  }

  function updatePhoto(image) {
    setProfile((current) => current ? { ...current, [field]: image } : current)
  }

  return { photo, selectPhoto, updatePhoto, close: () => setPhoto(null) }
}

function ProfileCover({ profile, isOtherProfile, authToken, setProfile, disabled }) {
  const picker = useRef(null)
  const [savedCover, setSavedCover] = useState(null)
  useEffect(() => {
    if (savedCover) return () => URL.revokeObjectURL(savedCover.preview)
  }, [savedCover])
  const { photo, selectPhoto, updatePhoto, close } = useHeaderPhoto(
    setProfile, 'banner_image', 'Choose a JPG, PNG or WebP cover photo.',
  )
  function applyCover(image) {
    setSavedCover({ image, preview: URL.createObjectURL(photo.file) })
    updatePhoto(image)
  }

  const image = profile?.banner_image
  const preview = savedCover?.image === image ? savedCover?.preview : null
  return (
    <div className="settings-cover">
      {image && (
        <img key={image} className="settings-cover-image" src={image} alt="Profile banner"
          hidden={Boolean(preview)} onLoad={() => {
            if (preview) setSavedCover((current) => current === savedCover ? null : current)
          }} />
      )}
      {preview && <img className="settings-cover-image" src={preview} alt="Profile banner" />}
      {!isOtherProfile && (
        <>
          <input ref={picker} type="file" hidden disabled={disabled} accept={profilePhotoAccept} onChange={selectPhoto} />
          <button className="settings-cover-edit" type="button" aria-label="Edit cover photo"
            disabled={disabled} onClick={() => picker.current?.click()}>
            <img src="/assets/logo_icons/edit_icon.svg" alt="" />
          </button>
          {photo && (
            <ProfilePhotoDialog isBanner photo={photo} authToken={authToken}
              onSaved={applyCover} onClose={close} />
          )}
        </>
      )}
    </div>
  )
}

function ProfileAvatar({ profile, editable, disabled, authToken, setProfile }) {
  const picker = useRef(null)
  const { photo, selectPhoto, updatePhoto, close } = useHeaderPhoto(setProfile, 'image', invalidProfilePhoto)
  const fallback = '/assets/logo_icons/profile_alt.avif'
  const image = profile?.image || fallback

  if (!editable) return (
    <div className="settings-profile-image">
      <img src={image} alt="" />
    </div>
  )

  return (
    <>
      <input ref={picker} type="file" aria-label="Profile photo" hidden disabled={disabled}
        accept={profilePhotoAccept} onChange={selectPhoto} />
      <button className="settings-profile-image settings-profile-image-editable" type="button"
        aria-label={image === fallback ? 'Add profile photo' : 'Replace profile photo'}
        disabled={disabled} onClick={() => picker.current?.click()}>
        <img src={image} alt="Profile photo preview" />
        <span className="settings-profile-edit-badge">
          <img src="/assets/logo_icons/profile-edit-outline.svg" alt="" />
        </span>
      </button>
      {photo && (
        <ProfilePhotoDialog photo={photo} authToken={authToken} onSaved={updatePhoto} onClose={close} />
      )}
    </>
  )
}

function ProfileSummary({ profile, isLoading, isOtherProfile }) {
  return (
    <div>
      <ProfileName profile={profile} isLoading={isLoading} />
      <ProfileStats profile={profile} isOtherProfile={isOtherProfile} />
      <h2>{profile?.profession || ''}</h2>
      <ProfileLocation profile={profile} />
    </div>
  )
}

function ProfileName({ profile, isLoading }) {
  return (
    <div className="settings-name-row">
      <h1>
        {isLoading ? (
          <span className="settings-profile-skeleton settings-profile-skeleton-name" />
        ) : (
          profile?.fullName
        )}
      </h1>
      <span>
        {isLoading ? (
          <span className="settings-profile-skeleton settings-profile-skeleton-username" />
        ) : (
          profile?.displayUsername
        )}
      </span>
    </div>
  )
}

function ProfileStats({ profile, isOtherProfile }) {
  const navigate = useNavigate()
  const connectionCount = profile?.connectionCount || profile?.totalNoOfConnections || 0
  function openConnections() {
    const userId = getUserId(profile)
    navigate(
      userId && isOtherProfile
        ? `/connections?userId=${encodeURIComponent(userId)}`
        : '/connections',
    )
  }
  return (
    <div className="settings-stats">
      <span>
        <strong>{profile?.postCount || 0}</strong> Posts
      </span>
      <button
        className="settings-connections-stat"
        type="button"
        disabled={!connectionCount}
        onClick={openConnections}
      >
        <strong>{connectionCount}</strong> Connections
      </button>
    </div>
  )
}

function ProfileLocation({ profile }) {
  const location = getLocationLabel(profile)
  if (!location) return null
  return (
    <p className="settings-location">
      <img src="/assets/logo_icons/location.svg" alt="" /> <span>{location}</span>
    </p>
  )
}

function ProfileActions({ profile, isLoading, isOtherProfile, editProfile, actions }) {
  const navigate = useNavigate()
  return (
    <div className="settings-profile-actions">
      <p>
        {isLoading ? (
          <span
            className="settings-profile-skeleton settings-profile-skeleton-joined"
            aria-label="Loading joined date"
          />
        ) : (
          `Joined ${formatJoinedDate(profile?.createdAt)}`
        )}
      </p>
      <div>
        {isOtherProfile ? (
          <OtherProfileActions profile={profile} actions={actions} />
        ) : (
          <button
            type="button"
            className={editProfile ? 'profile-edit-placeholder' : undefined}
            disabled={editProfile}
            aria-hidden={editProfile || undefined}
            tabIndex={editProfile ? -1 : undefined}
            onClick={() => navigate('/edit-profile')}
          >
            Edit Profile
          </button>
        )}
        {!isOtherProfile && (
          <button
            className="settings-icon-button"
            type="button"
            aria-label="Settings"
            onClick={() => navigate('/settings')}
          >
            <img src="/assets/logo_icons/setting.svg" alt="" />
          </button>
        )}
      </div>
    </div>
  )
}

function OtherProfileActions({ profile, actions }) {
  return (
    <>
      {profile?.personalConnection || profile?.professionalConnection ? (
        <ConnectedProfileActions
          key={actions.ownerKey}
          profile={profile}
          userId={actions.userId}
        />
      ) : (
        <button
          className="manage-connection-button"
          type="button"
          disabled={!actions.userId}
          onClick={() => actions.setManageOpen(true)}
        >
          {profile?.connectionId ? 'Manage Request' : 'Send Request'}
        </button>
      )}
      <div className="profile-more-wrap">
        <button
          ref={actions.moreButton}
          className="profile-more-button"
          type="button"
          aria-label="More profile actions"
          aria-expanded={actions.isMoreMenuOpen}
          onClick={() => actions.setIsMoreMenuOpen((open) => !open)}
        >
          ⋮
        </button>
        {actions.isMoreMenuOpen && <ProfileMoreMenu actions={actions} />}
      </div>
    </>
  )
}

function ConnectedProfileActions({ profile, userId }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef(null)
  const trigger = useRef(null)
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  function pendingChanged(value) {
    busy.current = value
    setPending(value)
  }
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  useEffect(() => {
    if (!open) return
    function outside(event) {
      if (!busy.current && !wrap.current?.contains(event.target)) setOpen(false)
    }
    function escape(event) {
      if (
        !busy.current &&
        event.key === 'Escape' &&
        !event.target.closest?.('[role="dialog"]')
      ) {
        event.preventDefault()
        setOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <div className="profile-connection-wrap" ref={wrap}>
      <button
        ref={trigger}
        className="manage-connection-button"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={pending || profile.isUserBlocked || !!profile.blockedBy}
        onClick={() => {
          if (!busy.current) setOpen((value) => !value)
        }}
      >
        Manage Connection
      </button>
      {open && (
        <ConnectionDropdown
          profile={profile}
          userId={userId}
          onClose={close}
          onPendingChange={pendingChanged}
        />
      )}
    </div>
  )
}

function ProfileMoreMenu({ actions }) {
  function openReport() {
    actions.setReportOpen(true)
    actions.setIsMoreMenuOpen(false)
  }
  return (
    <div className="profile-more-menu action-dropdown">
      <button type="button" onClick={openReport}>
        <img src="/assets/logo_icons/report.svg" alt="" />
        Report
      </button>
      {!actions.blockedByOther && (
        <button
          type="button"
          disabled={actions.isBlocking || !actions.userId}
          className="action-dropdown-danger"
          onClick={actions.openBlockConfirmation}
        >
          <span className="profile-block-icon" aria-hidden="true" />
          {actions.blockedByMe ? 'Unblock' : 'Block'}
        </button>
      )}
      {actions.blockError && <p role="alert">{actions.blockError}</p>}
    </div>
  )
}

function ProfileDialogs({ profile, actions }) {
  const managerId = profile?.id || profile?._id
  return (
    <>
      {actions.blockConfirmation && (
        <ProfileBlockConfirmation profile={profile} actions={actions} />
      )}
      {actions.reportOpen && (
        <ReportPostModal
          key={actions.ownerKey}
          postId={actions.userId}
          contentLabel="User"
          descriptionOnly
          reportAction={reportUser}
          onClose={actions.closeReport}
        />
      )}
      {actions.manageOpen && (
        <ConnectionManager
          key={managerId}
          userId={managerId}
          onClose={() => actions.setManageOpen(false)}
        />
      )}
    </>
  )
}

function formatJoinedDate(createdAt) {
  if (!createdAt) return '—'

  // API timestamps are normally milliseconds, but support seconds too.
  const timestamp = Number(createdAt)
  const date = Number.isFinite(timestamp)
    ? new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp)
    : new Date(createdAt)
  if (Number.isNaN(date.getTime())) return '—'

  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(date)
}

function getUserId(profile) {
  return profile?.id || profile?._id || profile?.userId
}

function isTrue(value) {
  return [true, 1, '1', 'true'].includes(value)
}

function isBlockedByAccount(profile, accountId) {
  if (!accountId || !profile?.blockedBy) return false
  const blocked = isTrue(profile.isBlocked) || isTrue(profile.isUserBlocked)
  return blocked && String(profile.blockedBy) === String(accountId)
}

function locationName(value) {
  if (typeof value === 'string') return value
  return value?.name || ''
}

function getLocations(profile) {
  return profile?.places || profile?.locations || profile?.placesLived || []
}

function getLocationLabel(profile) {
  const locations = getLocations(profile)
  const location =
    locations.find((item) => isTrue(item.currentlyLiving)) || locations[0] || profile?.location
  if (!location) return ''
  return ['city', 'state', 'country']
    .map((key) => locationName(location[`${key}Name`] || location[key]))
    .filter(Boolean)
    .join(', ')
}
