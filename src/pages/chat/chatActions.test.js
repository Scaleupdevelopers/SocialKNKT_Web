import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createChatRoom,
  deleteChat,
  getChatMessages,
  getChatRooms,
  searchChatUsers,
  setChatFavorite,
  getChatCount,
} from '../../action/action'
import { getRequest, request, deleteRequest, putRequest } from '../../utils/helper'
vi.mock('../../utils/helper', () => ({
  getRequest: vi.fn(),
  request: vi.fn(),
  putRequest: vi.fn(),
  deleteRequest: vi.fn(),
}))
beforeEach(() => vi.clearAllMocks())
describe('verified backend chat contracts', () => {
  it('uses zero-based paginated reads and the non-paginated room endpoint', () => {
    getChatRooms()
    getChatMessages('room', 2)
    searchChatUsers('Alice', 3)
    expect(getRequest.mock.calls).toEqual([
      ['user/chat/room'],
      ['user/chat/messages', { roomId: 'room', page: 2, limit: 20 }],
      ['user/chat/search', { q: 'Alice', page: 3, limit: 20 }],
    ])
  })
  it('reuses an existing room and passes favorite and delete requests', async () => {
    request.mockResolvedValue({ status: false, message: 'Room already exists', data: { id: 'room' } })
    await expect(createChatRoom('person')).resolves.toMatchObject({ data: { id: 'room' } })
    setChatFavorite('room', true)
    getChatCount()
    deleteChat('room', 'person')
    expect(request).toHaveBeenCalledWith('user/chat/room', { userId: 'person' }, 'POST', true)
    expect(putRequest).toHaveBeenCalledWith('user/chat/room/favorite', { roomId: 'room', isFavorite: true })
    expect(getRequest).toHaveBeenCalledWith('user/chat/count')
    expect(deleteRequest).toHaveBeenCalledWith('user/chat/delete', {
      roomId: 'room',
      userId: 'person',
    })
  })
})
