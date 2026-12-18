import { createElement } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { sendSupportMessage } from '../../action/action'
import { ContactUs } from './ContactUs'

vi.mock('../../action/action', () => ({ sendSupportMessage: vi.fn() }))

it('blocks concurrent submissions and clears the form only after send succeeds', async () => {
  let finish
  const response = new Promise((resolve) => { finish = resolve })
  sendSupportMessage.mockClear().mockReturnValueOnce(response)
  render(createElement(MemoryRouter, null, createElement(ContactUs)))

  fireEvent.change(screen.getByLabelText('Name or Username'), { target: { value: ' QA ' } })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'qa@example.invalid' } })
  const message = screen.getByLabelText('Message')
  fireEvent.change(message, { target: { value: ' Keep my draft ' } })

  fireEvent.submit(message.form)
  fireEvent.submit(message.form)
  expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled()
  expect(message).toHaveValue(' Keep my draft ')
  expect(sendSupportMessage).toHaveBeenCalledTimes(1)
  expect(sendSupportMessage).toHaveBeenCalledWith({
    name: 'QA',
    email: 'qa@example.invalid',
    message: 'Keep my draft',
  })

  await act(async () => finish({ status: true }))
  expect(screen.getByRole('status')).toHaveTextContent('Your message was sent.')
  expect(message).toHaveValue('')
})
