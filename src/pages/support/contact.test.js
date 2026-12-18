import { createElement } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ContactUs } from './ContactUs'
import { getContactDetails } from '../../action/action'
import { expect, it, vi } from 'vitest'
import { contactDetails, contactMailto } from './contact'
it('extracts support text and email without rendering remote HTML', () => {
  expect(
    contactDetails(
      '<script>bad()</script><p>Email <a href="mailto:support@example.com">Support</a></p>',
    ),
  ).toEqual({ text: 'Email Support', email: 'support@example.com' })
  expect(contactDetails('<img onerror="bad()" src="x">Hello')).toEqual({ text: 'Hello', email: '' })
})

it('uses the configured mailbox only when the API contact has no email', () => {
  expect(contactDetails('<p>Email primary@example.invalid</p>', 'fallback@example.invalid').email)
    .toBe('primary@example.invalid')
  expect(contactDetails('<a href="mailto:missing">primary@example.invalid</a>', 'fallback@example.invalid').email)
    .toBe('primary@example.invalid')
  expect(contactDetails(null, ' fallback@example.invalid ')).toEqual({
    text: 'fallback@example.invalid',
    email: 'fallback@example.invalid',
  })
  expect(contactDetails(undefined, 'fallback@example.invalid?cc=other@example.invalid')).toEqual({
    text: '',
    email: '',
  })
})
it('encodes message and reply address in an email draft', () => {
  const url = contactMailto('support@example.com', 'Test & Co', 'test@example.com', 'Help? &next=1')
  expect(url).toContain('mailto:support@example.com?subject=')
  expect(new URL(url).searchParams.get('body')).toBe(
    'Name: Test & Co\nEmail: test@example.com\n\nHelp? &next=1',
  )
})

vi.mock('../../action/action', () => ({ getContactDetails: vi.fn() }))

it('keeps email composition available when the API request fails and a mailbox is configured', async () => {
  vi.stubEnv('VITE_SUPPORT_EMAIL', 'support@example.invalid')
  try {
    getContactDetails.mockRejectedValueOnce(new Error('Unavailable'))
    render(createElement(MemoryRouter, null, createElement(ContactUs)))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open email app' })).toBeEnabled())
    expect(screen.queryByText('support@example.invalid')).not.toBeInTheDocument()
  } finally {
    vi.unstubAllEnvs()
  }
})

it('shows a contact shimmer without remounting the message draft', async () => {
  let resolveContact
  getContactDetails.mockReturnValueOnce(new Promise((resolve) => { resolveContact = resolve }))
  render(createElement(MemoryRouter, null, createElement(ContactUs)))
  const message = screen.getByLabelText('Message')
  fireEvent.change(message, { target: { value: 'Keep my message' } })
  const skeleton = screen.getByRole('status', { name: 'Loading contact details…' })
  expect(skeleton).toHaveClass('loading-skeleton-rows')
  await act(async () => resolveContact({ data: { contactHTML: 'Contact support@example.com' } }))
  expect(skeleton).not.toBeInTheDocument()
  expect(screen.getByLabelText('Message')).toBe(message)
  expect(message).toHaveValue('Keep my message')
})
