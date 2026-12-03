import { getTopics } from '../action/action'

export const topicCatalogQuery = {
  queryKey: ['knkt-topics'],
  queryFn: () => getTopics(),
  staleTime: 30_000,
  retry: false,
  refetchOnWindowFocus: false,
}

export const latestQuestionsKey = ['knkt-latest-questions']

export function refreshLatestQuestions(client, removedId) {
  const filters = { queryKey: latestQuestionsKey, exact: true }
  void client.cancelQueries(filters)
  if (removedId) {
    client.setQueryData(latestQuestionsKey, rows =>
      rows?.filter(row => String(row._id || row.id) !== String(removedId)))
  }
  return client.invalidateQueries(filters)
}
