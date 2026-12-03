import { getTopics } from '../action/action'

export const topicCatalogQuery = {
  queryKey: ['knkt-topics'],
  queryFn: () => getTopics(),
  staleTime: 30_000,
  retry: false,
  refetchOnWindowFocus: false,
}
