import { ModalShell } from './ModalShell'

export function ProfileBlockConfirmation({ profile, actions }) {
  const unblocking = actions.blockedByMe
  const action = unblocking ? 'Unblock' : 'Block'
  const title = unblocking ? 'Unblock Account' : `Block ${profile?.fullName || 'User'}`
  return (
    <ModalShell title={title} onClose={actions.closeBlockConfirmation} className="profile-block-confirmation">
      <p>
        {unblocking
          ? 'Are you sure you want to unblock this account? They may be able to find your profile, view your content, and interact with you again.'
          : 'Are you sure you want to block this user? They won’t be able to message you, find your profile or see your posts on KNKT.'}
      </p>
      {actions.blockError && <p role="alert">{actions.blockError}</p>}
      <div className="profile-block-confirmation-actions">
        {unblocking && (
          <button type="button" disabled={actions.isBlocking} onClick={actions.closeBlockConfirmation}>Cancel</button>
        )}
        <button type="button" className="profile-block-confirm" disabled={actions.isBlocking} onClick={actions.handleBlockUser}>
          {actions.isBlocking ? `${action}ing...` : action}
        </button>
      </div>
    </ModalShell>
  )
}
