import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'

export type TaskSubtask = { id: string; title: string; done: boolean }

export type SubtaskCount = { total: number; done: number }

export async function listTaskSubtasks(taskId: string): Promise<TaskSubtask[]> {
  const { data, error } = await getSupabase().rpc('list_task_subtasks', { p_task_id: taskId })
  if (error) {
    throw toAppError(error, 'Не удалось загрузить подзадачи.')
  }
  return (data ?? []).map((row) => ({ id: row.id, title: row.title, done: row.done }))
}

export async function listTaskSubtaskCounts(): Promise<Map<string, SubtaskCount>> {
  const { data, error } = await getSupabase().rpc('list_task_subtask_counts')
  if (error) {
    throw toAppError(error, 'Не удалось загрузить подзадачи.')
  }
  return new Map((data ?? []).map((row) => [row.task_id, { total: row.total, done: row.done }]))
}

export async function addTaskSubtask(taskId: string, title: string): Promise<void> {
  const { error } = await getSupabase().rpc('add_task_subtask', { p_task_id: taskId, p_title: title })
  if (error) {
    throw toAppError(error, 'Не удалось добавить подзадачу.')
  }
}

export async function updateTaskSubtask(id: string, title: string): Promise<void> {
  const { error } = await getSupabase().rpc('update_task_subtask', { p_subtask_id: id, p_title: title })
  if (error) {
    throw toAppError(error, 'Не удалось изменить подзадачу.')
  }
}

export async function setTaskSubtaskDone(id: string, done: boolean): Promise<void> {
  const { error } = await getSupabase().rpc('set_task_subtask_done', { p_subtask_id: id, p_done: done })
  if (error) {
    throw toAppError(error, 'Не удалось отметить подзадачу.')
  }
}

export async function deleteTaskSubtask(id: string): Promise<void> {
  const { error } = await getSupabase().rpc('delete_task_subtask', { p_subtask_id: id })
  if (error) {
    throw toAppError(error, 'Не удалось удалить подзадачу.')
  }
}
