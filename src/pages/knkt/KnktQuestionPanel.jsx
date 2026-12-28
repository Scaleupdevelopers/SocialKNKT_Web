import { useContext, useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { getLatestQuestions } from '../../action/action'
import { useProfile } from '../../context/ProfileContext'
import { SessionQuerySignal } from '../../context/sessionQuerySignal'
import { hasQuestionText } from '../../utils/questionText'
import { latestQuestionsKey } from '../../utils/knktQueries'
import { assertActiveSession } from '../../utils/useCachedList'
import { AskShareModal } from '../../components/modals/AskShareModal/AskShareModal'

const previewSize = 5

export function KnktQuestionPanel({ onCreated, selectedThreadId }) {
  const [question, setQuestion] = useState('')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const draftInput = useRef(null)
  const listId = useId()
  const query = useLatestQuestions()
  const questions = query.data || []
  const canSend = hasQuestionText(question)

  function startQuestion(event) {
    event.preventDefault()
    if (canSend) setDetailsOpen(true)
  }

  function questionCreated() {
    setQuestion('')
    onCreated()
    requestAnimationFrame(() => draftInput.current?.focus())
  }

  return (
    <section className="knkt-question-panel" aria-labelledby="knkt-question-title">
      <h2 id="knkt-question-title">Ask a question</h2>
      <QuestionList query={query} listId={listId} selectedThreadId={selectedThreadId}
        questions={expanded ? questions : questions.slice(0, previewSize)} />
      <form className="knkt-question-form" onSubmit={startQuestion} aria-label="Draft a question">
        <input ref={draftInput} type="text" aria-label="Your question" placeholder="Enter your question…"
          value={question} onChange={event => setQuestion(event.target.value)} />
        <button type="submit" aria-label="Send question" aria-haspopup="dialog" disabled={!canSend}>
          <img src="/assets/logo_icons/send_icon.svg" alt="" />
        </button>
      </form>
      {questions.length > previewSize && (
        <button type="button" className="knkt-question-action knkt-question-toggle"
          aria-controls={listId} aria-expanded={expanded} onClick={() => setExpanded(current => !current)}>
          {expanded ? 'See Less' : 'See All'}
        </button>
      )}
      {detailsOpen && <AskShareModal initialQuestion={question.trim()}
        onClose={() => setDetailsOpen(false)} onCreated={questionCreated} />}
    </section>
  )
}

function useLatestQuestions() {
  const { authToken } = useProfile()
  const signal = useContext(SessionQuerySignal)
  return useQuery({
    queryKey: latestQuestionsKey,
    queryFn: async () => {
      if (authToken) assertActiveSession(authToken)
      const { data } = await getLatestQuestions(signal)
      if (!Array.isArray(data)) throw new Error('Invalid questions response')
      return data.filter(isListedQuestion).slice(0, 10)
    },
    staleTime: 30_000,
    retry: false,
  })
}

function QuestionList({ query, listId, selectedThreadId, questions }) {
  const [searchParams] = useSearchParams()
  return (
    <>
      {query.isPending && <p className="knkt-question-state" role="status">Loading questions…</p>}
      {query.isError && (
        <p className="knkt-question-state" role="alert">
          Questions are unavailable.{' '}
          <button type="button" className="knkt-question-action" onClick={() => void query.refetch()}>Retry</button>
        </p>
      )}
      {query.isSuccess && !questions.length && (
        <p className="knkt-question-state">No questions to show yet.</p>
      )}
      {questions.length > 0 && (
        <ul id={listId} className="knkt-question-list" aria-label="Questions">
          {questions.map(thread => {
            const id = String(thread._id || thread.id)
            const params = new URLSearchParams(searchParams)
            params.set('threadId', id)
            return (
              <li key={id}>
                <Link className="knkt-question-preview" to={{ search: params.toString() }}
                  state={{ fromQuestionPanel: true }} aria-current={id === selectedThreadId ? 'true' : undefined}>
                  <span>{thread.question.trim()}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function isListedQuestion(thread) {
  return Boolean((thread?._id || thread?.id) &&
    typeof thread.question === 'string' && thread.question.trim())
}
