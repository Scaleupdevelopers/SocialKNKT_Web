import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Header } from '../../layouts/Header'
import { PostCard } from '../home/components/PostCard'
import { ConnectionManager } from '../../components/modals/ConnectionManager'
import { searchContent, SEARCH_PAGE_SIZE } from '../../action/action'
import { entityId, mergeResults } from '../../utils/helper'
import { AutoLoadMore, LoadingSkeleton } from '../../components/common/RequestState'
import '../home/Home.css'
import './Search.css'

const categories = {
  all: 'All',
  people: 'People',
  posts: 'Posts',
  media: 'Media',
}

export function Search() {
  const [params, setParams] = useSearchParams()
  const query = (params.get('q') || '').trim()
  const category = Object.hasOwn(categories, params.get('type'))
    ? params.get('type')
    : 'all'
  const select = (type) => setParams({ q: query, type })
  return (
    <main className="search-page">
      <Header />
      <div className={`search-layout ${category === 'all' ? 'search-layout-all' : ''}`}>
        {category === 'all' && (
          <aside className="search-sidebar">
            <h2>Search results for {query}</h2>
            {Object.entries(categories)
              .filter(([key]) => key !== 'all')
              .map(([key, label]) => (
                <button key={key} onClick={() => select(key)}>
                  {label}
                </button>
              ))}
          </aside>
        )}
        <section className="search-main" aria-label="Search results">
          <nav className="search-tabs" aria-label="Result categories">
            {Object.entries(categories).map(([key, label]) => (
              <button
                key={key}
                aria-pressed={category === key}
                onClick={() => select(key)}
              >
                {label}
              </button>
            ))}
          </nav>
          {!query ? (
            <p role="status">
              Use the search bar in the header to find people, posts and media.
            </p>
          ) : (
            (category === 'all' ? ['people', 'posts'] : [category]).map((kind) => (
              <SearchResults
                key={`${query}:${kind}`}
                kind={kind}
                query={query}
                preview={category === 'all'}
                onSeeAll={() => select(kind)}
                onMedia={() => select('media')}
              />
            ))
          )}
        </section>
      </div>
    </main>
  )
}

function SearchResults({ kind, query, preview, onSeeAll, onMedia }) {
  const [audience, setAudience] = useState(0)
  const [items, setItems] = useState([])
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const active = useRef(false)
  const busy = useRef(false)
  const load = useCallback(
    async (nextPage) => {
      if (busy.current) return
      busy.current = true
      setLoading(true)
      setError(false)
      try {
        const response = await searchContent(kind, query, nextPage)
        if (!active.current) return
        const next = response.data || []
        setItems((current) => mergeResults(nextPage ? current : [], next))
        setPage(nextPage + 1)
        setHasMore(next.length >= SEARCH_PAGE_SIZE)
      } catch {
        if (active.current) setError(true)
      } finally {
        busy.current = false
        if (active.current) setLoading(false)
      }
    },
    [kind, query],
  )
  useEffect(() => {
    active.current = true
    load(0)
    return () => {
      active.current = false
    }
  }, [load])
  const filtered = items.filter(
    (item) =>
      preview ||
      !audience ||
      Number(item.postType) === audience ||
      Number(item.postType) === 3,
  )
  const visible = preview ? filtered.slice(0, kind === 'posts' ? 2 : 3) : filtered
  return (
    <section className="search-results" aria-label={categories[kind]}>
      <div className="search-heading">
        <h2>{categories[kind]}</h2>
        {preview && <button onClick={onSeeAll}>See All</button>}
      </div>
      <SearchAudienceTabs
        kind={kind}
        preview={preview}
        audience={audience}
        onChange={setAudience}
      />
      <div
        className={
          kind === 'media'
            ? 'search-media'
            : `search-items ${kind === 'people' ? 'search-people-list' : ''}`
        }
      >
        {visible.map((item) => (
          <SearchResult
            key={entityId(item)}
            kind={kind}
            item={item}
            onDeleted={(id) =>
              setItems((current) => current.filter((entry) => entityId(entry) !== id))
            }
          />
        ))}
      </div>
      <SearchMediaPreview preview={preview} kind={kind} items={items} onMedia={onMedia} />
      <SearchFeedback
        loading={loading}
        error={error}
        kind={kind}
        count={hasMore ? Math.max(1, filtered.length) : filtered.length}
        onRetry={() => load(page)}
      />
      <AutoLoadMore
        hasMore={!preview && hasMore}
        loading={loading}
        error={error}
        onLoadMore={() => load(page)}
        label={`${kind} results pagination`}
      />
    </section>
  )
}

function SearchMediaPreview({ preview, kind, items, onMedia }) {
  return (
    <>
      {preview && kind === 'posts' && items.length > 0 && (
        <section className="search-results">
          <div className="search-heading">
            <h2>Media</h2>
            <button onClick={onMedia}>See All</button>
          </div>
          <div className="search-media">
            {items.map((item) => (
              <SearchResult key={entityId(item)} kind="media" item={item} />
            ))}
          </div>
        </section>
      )}
    </>
  )
}

function SearchFeedback({ loading, error, kind, count, onRetry }) {
  return (
    <>
      {loading && (
        <LoadingSkeleton
          label="Loading results…"
          variant={kind === 'media' ? 'media' : 'rows'}
        />
      )}
      {error && (
        <div role="alert">
          Unable to load results. <button onClick={onRetry}>Retry</button>
        </div>
      )}
      {!loading && !error && !count && (
        <p role="status">No {categories[kind].toLowerCase()} found.</p>
      )}
    </>
  )
}

function SearchResult({ kind, item, onDeleted }) {
  if (kind === 'people') return <SearchPerson item={item} />
  if (kind === 'media') return <SearchMediaItem item={item} />
  return <PostCard post={item} onDeleted={onDeleted} />
}
function SearchPerson({ item }) {
  const [connecting, setConnecting] = useState(false)
  const id = entityId(item)
  const name =
    [item.fname, item.lname].filter(Boolean).join(' ') || item.username || 'User'
  return (
    <>
      <article className="search-person">
        <img src={item.image || '/assets/logo_icons/profile_alt.avif'} alt="" />
        <div>
          <Link to={`/profile?userId=${encodeURIComponent(id)}`}>{name}</Link>
          {item.username && <p>@{item.username}</p>}
          <SearchPersonDetails item={item} />
        </div>
        <button className="search-profile" onClick={() => setConnecting(true)}>
          Connect
        </button>
      </article>
      {connecting && (
        <ConnectionManager userId={id} onClose={() => setConnecting(false)} />
      )}
    </>
  )
}
function SearchMediaItem({ item }) {
  const id = entityId(item)
  const name =
    [item.fname, item.lname].filter(Boolean).join(' ') || item.username || 'User'
  return (
    <Link
      to={`/home?postId=${encodeURIComponent(id)}`}
      aria-label={`View post by ${name}`}
    >
      {item.mediaType === 'video' && !item.thumbnail ? (
        <video src={item.media} muted preload="metadata" />
      ) : (
        <img
          src={item.thumbnail || item.media}
          alt={item.description || `Post by ${name}`}
        />
      )}
    </Link>
  )
}

function SearchPersonDetails({ item }) {
  const job =
    item.jobTitle || item.workExperiences?.find((work) => work.jobTitle)?.jobTitle
  const count = item.totalNoOfConnections
  const details = [job, Number.isFinite(count) ? `${count} Connections` : null].filter(
    Boolean,
  )
  const location = [item.cityName, item.countryName].filter(Boolean).join(', ')
  return (
    <>
      {details.length > 0 && <small>{details.join(' • ')}</small>}
      {location && <small className="search-person-location">{location}</small>}
    </>
  )
}

function SearchAudienceTabs({ kind, preview, audience, onChange }) {
  if (preview || kind === 'people') return null
  return (
    <nav className="search-audience-tabs" aria-label="Post audience">
      {[
        [0, 'All'],
        [2, 'Personal'],
        [1, 'Professional'],
      ].map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={audience === value}
          onClick={() => onChange(value)}
        >
          {label}
        </button>
      ))}
    </nav>
  )
}
