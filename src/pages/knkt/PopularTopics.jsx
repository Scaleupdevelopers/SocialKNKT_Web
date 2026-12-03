import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Header } from '../../layouts/Header'
import { topicCatalogQuery } from '../../utils/knktQueries'
import { mergeResults } from '../../utils/helper'
import './PopularTopics.css'

export function PopularTopics() {
  const catalog = useQuery(topicCatalogQuery)
  const topics = mergeResults([], catalog.data?.data || [])
  const topicsLoading = catalog.isPending
  const error = catalog.isError
  const navigate = useNavigate()

  function renderFeedback() {
    if (error) {
      return (
        <p role="alert">
          Unable to load popular topics.{' '}
          <button type="button" onClick={() => catalog.refetch()}>
            Retry popular topics
          </button>
        </p>
      )
    }
    if (topicsLoading || topics.length) return null
    return <p role="status">No popular topics available.</p>
  }

  return (
    <div className="popular-topics-page">
      <Header />
      <main className="popular-topics-content">
        <button className="popular-topics-back" type="button" onClick={() => navigate('/knkt')}>
          ← <span>Popular Topics</span>
        </button>
        {renderFeedback()}
        <div className="popular-topics-grid">
          {topicsLoading
            ? Array.from({ length: 15 }, (_, index) => (
                <div className="popular-topic popular-topic-skeleton" key={index}>
                  <span className="popular-topic-skeleton-image" />
                  <span className="popular-topic-skeleton-label" />
                </div>
              ))
            : topics.map((topic) => (
                <button
                  className="popular-topic"
                  type="button"
                  key={topic._id || topic.id}
                  onClick={() =>
                    navigate('/knkt?topicId=' + encodeURIComponent(topic._id || topic.id))
                  }
                >
                  <img src={topic.image} alt={topic.topic || topic.title} />
                  <span>{topic.topic || topic.title}</span>
                </button>
              ))}
        </div>
      </main>
    </div>
  )
}
