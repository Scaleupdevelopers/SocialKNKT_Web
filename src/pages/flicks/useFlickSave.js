import { useContext } from 'react'
import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query'
import { toast } from 'react-toastify'
import { savePost } from '../../action/action'
import { SessionQuerySignal } from '../../context/sessionQuerySignal'
import { syncFlickSave } from '../../utils/feedQueries'
import { readAuth } from '../../utils/helper'

const mutationKey = ['save-flick']

export function useFlickSave() {
  const client = useQueryClient()
  const signal = useContext(SessionQuerySignal)
  const token = readAuth()?.token
  const isCurrentSession = () => Boolean(token) && token === readAuth()?.token && !signal?.aborted
  const { mutate } = useMutation({
    mutationKey,
    mutationFn: ({ id, isSaved }) => {
      if (!isCurrentSession()) throw new Error('Session changed')
      return savePost(id, isSaved)
    },
    onSuccess: (_, { id, isSaved }) => {
      if (isCurrentSession()) syncFlickSave(client, id, isSaved)
    },
    onError: (_, { isSaved }) => {
      if (isCurrentSession()) toast.error(`Unable to ${isSaved ? 'save' : 'unsave'} flick. Please try again.`)
    },
  })
  const pending = useMutationState({
    filters: { mutationKey, exact: true, status: 'pending' },
    select: mutation => mutation.state.variables,
  })

  function setSaved(id, isSaved, onUpdated) {
    if (!id || !isCurrentSession()) return
    if (client.isMutating({ mutationKey, exact: true, predicate: mutation => mutation.state.variables?.id === id })) return
    mutate({ id, isSaved }, {
      onSuccess: () => { if (isCurrentSession()) onUpdated?.() },
    })
  }

  return { setSaved, pending: new Map(pending.map(({ id, isSaved }) => [id, isSaved])) }
}
