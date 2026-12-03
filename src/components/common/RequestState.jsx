import { useEffect, useRef } from 'react'

function scrollContainer(element, axis) {
  const horizontal = axis === 'horizontal'
  const overflow = horizontal ? 'overflowX' : 'overflowY'
  const scrollSize = horizontal ? 'scrollWidth' : 'scrollHeight'
  const clientSize = horizontal ? 'clientWidth' : 'clientHeight'
  let parent = element.parentElement
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const scrolls = /(auto|scroll)/.test(window.getComputedStyle(parent)[overflow])
    if (scrolls && parent[scrollSize] > parent[clientSize]) return parent
    parent = parent.parentElement
  }
  return null
}

export function AutoLoadMore({ hasMore, loading, error, onLoadMore, label = 'list', axis = 'vertical' }) {
  const sentinel = useRef(null)
  const horizontal = axis === 'horizontal'
  useEffect(() => {
    if (!hasMore || loading || error || !sentinel.current) return
    let active = true
    let requested = false
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!active || requested || !entry.isIntersecting) return
        requested = true
        onLoadMore()
      },
      {
        root: scrollContainer(sentinel.current, axis),
        rootMargin: horizontal ? '0px 160px' : '160px 0px',
      },
    )
    observer.observe(sentinel.current)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [axis, horizontal, hasMore, loading, error, onLoadMore])

  if (!hasMore || error) return null
  return (
    <div
      ref={sentinel}
      data-pagination-sentinel={label}
      aria-hidden="true"
      style={{ width: horizontal ? 1 : undefined, height: 1, flexShrink: 0 }}
    />
  )
}

export function RequestState({ loading, error, retry, empty, children }) {
  if (loading) return <LoadingSkeleton />
  if (error)
    return (
      <div role="alert">
        <p>{error}</p>
        <button type="button" onClick={retry}>
          Try again
        </button>
      </div>
    )
  if (empty) return <p role="status">{empty}</p>
  return children
}

export function LoadingSkeleton({ label = 'Loading…', variant = 'rows', count = 3 }) {
  return (
    <div
      className={`loading-skeleton loading-skeleton-${variant}`}
      role="status"
      aria-label={label}
    >
      <span className="loading-skeleton-label">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <div className="loading-skeleton-item" aria-hidden="true" key={index}>
          <span className="loading-skeleton-avatar" />
          <div className="loading-skeleton-lines">
            <span />
            <span />
          </div>
          {variant === 'card' && <span className="loading-skeleton-image" />}
        </div>
      ))}
    </div>
  )
}
