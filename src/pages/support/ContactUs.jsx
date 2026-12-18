import { useNavigate } from 'react-router-dom'
import { useRef, useState } from 'react'
import { sendSupportMessage } from '../../action/action'
import './ContactUs.css'

export function ContactUs() {
  const navigate = useNavigate()
  const pending = useRef(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [feedback, setFeedback] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (pending.current) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const name = fields.get('name').trim()
    const email = fields.get('email').trim()
    const message = fields.get('message').trim()
    if (!name || !message) {
      setFeedback({ error: true, text: 'Enter a name or username and a message.' })
      return
    }

    pending.current = true
    setIsSubmitting(true)
    setFeedback(null)
    try {
      const response = await sendSupportMessage({ name, email, message })
      if (response.status !== true) throw new Error('Unexpected support submission response')
      form.reset()
      setFeedback({ text: 'Your message was sent. Support can reply to the email you entered.' })
    } catch (error) {
      const text = error.code === 'CONTACT_RATE_LIMIT'
        ? 'Too many messages. Please try again later.'
        : 'Unable to send your message. Please try again.'
      setFeedback({ error: true, text })
    } finally {
      pending.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <main className="contact-page">
      <header className="contact-header">
        <button
          className="contact-brand"
          type="button"
          aria-label="Back to login"
          onClick={() => navigate('/')}
        >
          <img src="/assets/logo_icons/app_logo.png" alt="SocialKNKT" />
        </button>
      </header>

      <section className="contact-card" aria-labelledby="contact-title">
        <img
          className="contact-icon"
          src="/assets/logo_icons/create_password_icon.png"
          alt=""
        />
        <h1 id="contact-title">Contact Us</h1>
        <p>We’re here to help. Send us your query.</p>
        <form className="contact-form" onSubmit={submit}>
          <label htmlFor="contact-name">Name or Username</label>
          <input
            id="contact-name"
            name="name"
            type="text"
            placeholder="Name/Username"
            autoComplete="name"
            required
            readOnly={isSubmitting}
            maxLength={120}
          />

          <label htmlFor="contact-email">Email</label>
          <input
            id="contact-email"
            name="email"
            type="email"
            placeholder="Email"
            autoComplete="email"
            required
            readOnly={isSubmitting}
            maxLength={254}
          />

          <label htmlFor="contact-message">Message</label>
          <textarea
            id="contact-message"
            name="message"
            placeholder="Message"
            required
            readOnly={isSubmitting}
            maxLength={2000}
          />

          <button className="contact-submit" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Sending…' : 'Submit'}
          </button>
          {feedback && (
            <p className="contact-feedback" role={feedback.error ? 'alert' : 'status'}>
              {feedback.text}
            </p>
          )}
        </form>
      </section>
    </main>
  )
}
