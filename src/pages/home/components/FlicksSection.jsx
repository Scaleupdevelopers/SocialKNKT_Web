import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LoadingSkeleton } from '../../../components/common/RequestState'

export function FlicksSection({ flicks, isLoading, onRetry }) {
  const navigate = useNavigate()
  const [selectedFlick, setSelectedFlick] = useState(null)

  return (
    <>
      <section className="flicks-section">
        <div className="section-heading">
          <h2>Flicks</h2>
          <button type="button" onClick={() => navigate('/flicks')}>
            See All
          </button>
        </div>

        {onRetry && (
          <p className="feed-status" role="alert">
            Unable to load Flicks. <button type="button" onClick={onRetry}>Retry</button>
          </p>
        )}
        <div className="flicks-grid">
          {isLoading && <LoadingSkeleton label="Loading flicks…" variant="media" count={3} />}

          {!isLoading && !onRetry && flicks.length === 0 && (
            <p className="feed-status">No flicks available yet.</p>
          )}

          {!isLoading &&
            flicks.slice(0, 10).map((flick, index) => (
              <button
                className="flick-card"
                type="button"
                key={flick.id || flick._id || flick.media || index}
                aria-label={`${flick.username || 'User'} flick ${index + 1}`}
                onClick={() => setSelectedFlick(flick)}
              >
                <FlickCardPreview
                  key={JSON.stringify([flick.thumbnail, flick.media])}
                  thumbnail={flick.thumbnail}
                  media={flick.media}
                />
              </button>
            ))}
        </div>
      </section>

      {selectedFlick && (
        <div
          className="flick-player-backdrop"
          role="presentation"
          onClick={() => setSelectedFlick(null)}
        >
          <div
            className="flick-player-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Play flick"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="flick-player-close"
              type="button"
              aria-label="Close flick"
              onClick={() => setSelectedFlick(null)}
            >
              ×
            </button>
            <video
              src={selectedFlick.media}
              poster={selectedFlick.thumbnail}
              controls
              autoPlay
              playsInline
            />
          </div>
        </div>
      )}
    </>
  )
}

function FlickCardPreview({ thumbnail, media }) {
  const [imageFailed, setImageFailed] = useState(false)
  const [videoFailed, setVideoFailed] = useState(false)

  if (thumbnail && !imageFailed) {
    return <img src={thumbnail} alt="" loading="lazy" onError={() => setImageFailed(true)} />
  }

  if (media && !videoFailed) {
    return (
      <video
        src={media}
        preload="metadata"
        muted
        playsInline
        aria-hidden="true"
        onError={() => setVideoFailed(true)}
      />
    )
  }

  return <span aria-hidden="true">Play Flick</span>
}
