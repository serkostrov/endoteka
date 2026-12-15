import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'

/** Какой журнал: история заказа или история сборки. */
export type CommentJournal = 'order' | 'assembly'

export type CommentDeletion = {
  eventId: string
  deletedBy: string | null
  deletedByName: string
  deletedAt: string
}

/** Отметки «комментарий удалён» для ленты: кто и когда. */
export async function listCommentDeletions(journal: CommentJournal, orderId: string): Promise<CommentDeletion[]> {
  const { data, error } = await getSupabase().rpc('list_journal_comment_deletions', {
    p_journal: journal,
    p_order_id: orderId,
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить удалённые комментарии.')
  }

  return (data ?? []).map((row) => ({
    eventId: row.event_id,
    deletedBy: row.deleted_by,
    deletedByName: row.deleted_by_name,
    deletedAt: row.deleted_at,
  }))
}

/** Удалить комментарий: в истории он останется зачёркнутым. */
export async function deleteJournalComment(journal: CommentJournal, eventId: string): Promise<void> {
  const { error } = await getSupabase().rpc('delete_journal_comment', {
    p_journal: journal,
    p_event_id: eventId,
  })

  if (error) {
    throw toAppError(error, 'Не удалось удалить комментарий.')
  }
}

/** Отменить удаление (в течение 30 секунд после удаления). */
export async function restoreJournalComment(journal: CommentJournal, eventId: string): Promise<void> {
  const { error } = await getSupabase().rpc('restore_journal_comment', {
    p_journal: journal,
    p_event_id: eventId,
  })

  if (error) {
    throw toAppError(error, 'Не удалось восстановить комментарий.')
  }
}
