import { useRef, useState } from 'react'
import { AskShareModal } from '../../components/modals/AskShareModal/AskShareModal'

export function KnktQuestionPanel({ threads, loading, error, onCreated }) {
  const [question, setQuestion] = useState('')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const draftInput = useRef(null)
  const questions = threads.filter(isListedQuestion)

  function startQuestion(event) {
    event.preventDefault()
    if (question.trim()) setDetailsOpen(true)
  }

  function questionCreated() {
    setQuestion('')
    onCreated()
    requestAnimationFrame(() => draftInput.current?.focus())
  }

  return (
    <section className="knkt-question-panel" aria-labelledby="knkt-question-title">
      <h2 id="knkt-question-title">Ask a question</h2>
      <QuestionList questions={questions} loading={loading} error={error} />
      <form className="knkt-question-form" onSubmit={startQuestion} aria-label="Draft a question">
        <input ref={draftInput} type="text" aria-label="Your question" placeholder="Enter your question…"
          value={question} onChange={event => setQuestion(event.target.value)} />
        <button type="submit" aria-label="Send question" aria-haspopup="dialog" disabled={!question.trim()}>
          <img src="/assets/logo_icons/send_icon.svg" alt="" />
        </button>
      </form>
      {detailsOpen && <AskShareModal initialQuestion={question.trim()}
        onClose={() => setDetailsOpen(false)} onCreated={questionCreated} />}
    </section>
  )
}

function QuestionList({ questions, loading, error }) {
  if (loading) return <p className="knkt-question-state" role="status">Loading questions…</p>
  if (error) return <p className="knkt-question-state">Questions are unavailable.</p>
  if (!questions.length) return <p className="knkt-question-state">No questions to show yet.</p>

  return <ul className="knkt-question-list" tabIndex={0} aria-label="Questions">
    {questions.map(thread => (
      <li key={thread._id || thread.id}>
        <span>{thread.question.trim()}</span>
      </li>
    ))}
  </ul>
}

function isListedQuestion(thread) {
  return Boolean(Number(thread?.type) === 1 && (thread._id || thread.id) &&
    typeof thread.question === 'string' && thread.question.trim())
}
