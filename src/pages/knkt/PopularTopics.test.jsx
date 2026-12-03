import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { PopularTopics } from './PopularTopics'
import { getPopularTopics, getTopics } from '../../action/action'
import { SessionQueryProvider } from '../../context/SessionQueryProvider'


vi.mock('../../layouts/Header', () => ({ Header: () => null }))
vi.mock('../../action/action', () => ({ getPopularTopics: vi.fn(), getTopics: vi.fn() }))

function Destination() {
  return <p>{useLocation().search}</p>
}

function setup() {
  return render(
    <SessionQueryProvider>
      <MemoryRouter initialEntries={['/knkt/topics']}>
        <Routes>
          <Route path="/knkt/topics" element={<PopularTopics />} />
          <Route path="/knkt" element={<Destination />} />
        </Routes>
      </MemoryRouter>
    </SessionQueryProvider>,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  getTopics.mockResolvedValue({ data: [] })
})

it('uses the full catalog, deduplicates mixed IDs and navigates to the selected topic', async () => {
  getTopics.mockResolvedValue({
    data: [
      { _id: 'ranked', topic: 'Ranked topic' },
      { id: 'ranked', topic: 'Ranked topic' },
    ],
  })
  setup()
  expect(await screen.findAllByText('Ranked topic')).toHaveLength(1)
  fireEvent.click(screen.getByText('Ranked topic'))
  expect(await screen.findByText('?topicId=ranked')).toBeVisible()
  expect(getPopularTopics).not.toHaveBeenCalled()
})

it('offers retry after failure and displays the successful empty state', async () => {
  getTopics.mockRejectedValueOnce(new Error('private error'))
  const { container } = setup()
  expect(container.querySelector('.popular-topic-skeleton')).toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: 'Retry popular topics' }))
  expect(await screen.findByText('No popular topics available.')).toBeVisible()
  expect(getTopics).toHaveBeenCalledTimes(2)
})

it('consumes a failure after route unmount', async () => {
  let fail
  getTopics.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      fail = reject
    }),
  )
  const view = setup()
  view.unmount()
  await act(async () => fail(new Error('late failure')))
})


it('shows the complete catalog beyond the eight popular topics', async () => {
  getTopics.mockResolvedValue({ data: Array.from({ length: 75 }, (_, index) => ({
    _id: `topic-${index}`, topic: `Catalog topic ${index + 1}`,
  })) })
  const { container } = setup()
  await screen.findByText('Catalog topic 75')
  expect(container.querySelectorAll('.popular-topic')).toHaveLength(75)
  expect(getPopularTopics).not.toHaveBeenCalled()
})
