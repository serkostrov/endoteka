import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  deleteJournalComment,
  listCommentDeletions,
  restoreJournalComment,
  type CommentJournal,
} from '../services/comment-deletions-service'

const commentDeletionsKey = (journal: CommentJournal, orderId: string) =>
  ['journal-comment-deletions', journal, orderId] as const

export function useCommentDeletions(journal: CommentJournal, orderId: string | undefined) {
  return useQuery({
    queryKey: commentDeletionsKey(journal, orderId ?? ''),
    queryFn: () => listCommentDeletions(journal, orderId ?? ''),
    enabled: Boolean(orderId),
    refetchOnWindowFocus: true,
    // Как у самой ленты: видно, если комментарий удалил другой сотрудник.
    refetchInterval: 12_000,
  })
}

export function useDeleteJournalComment(journal: CommentJournal, orderId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (eventId: string) => deleteJournalComment(journal, eventId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: commentDeletionsKey(journal, orderId) })
    },
  })
}

export function useRestoreJournalComment(journal: CommentJournal, orderId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (eventId: string) => restoreJournalComment(journal, eventId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: commentDeletionsKey(journal, orderId) })
    },
  })
}
