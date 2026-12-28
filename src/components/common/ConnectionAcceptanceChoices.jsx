import { useId } from 'react'
import { connectionAcceptanceOptions } from './connectionAcceptanceOptions'

export function ConnectionAcceptanceChoices({ requestType, className, disabled, labelPrefix = '', onAccept }) {
  const groupId = useId()

  return (
    <div className={className}>
      {connectionAcceptanceOptions(requestType).map(({ label, status, description }) => {
        const id = `${groupId}-${status}`
        return (
          <button
            key={status}
            type="button"
            disabled={disabled}
            aria-labelledby={`${id}-label`}
            aria-describedby={`${id}-description`}
            onClick={() => onAccept(status)}
          >
            <span id={`${id}-label`}>{labelPrefix}{label}</span>
            <span id={`${id}-description`} className="connection-acceptance-description">{description}</span>
          </button>
        )
      })}
    </div>
  )
}
