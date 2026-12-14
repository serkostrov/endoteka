import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'

import { listTasks, type TaskListItem } from './tasks-service'

/** Личная папка задач сотрудника (видит только владелец). */
export type TaskFolder = {
  id: string
  name: string
  color: string
  sortOrder: number
}

/** Приглушённые цвета папок: без ярких оттенков, чтобы не спорить с цветами статусов. */
export const TASK_FOLDER_COLORS = [
  '#5B7DB1',
  '#6E9A7E',
  '#8A76B0',
  '#C2683A',
  '#B49155',
  '#7A8794',
  '#B06A85',
  '#4F8F95',
] as const

export async function listTaskFolders(): Promise<TaskFolder[]> {
  const { data, error } = await getSupabase()
    .from('task_folders')
    .select('id, name, color, sort_order, created_at')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить папки.')
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color,
    sortOrder: row.sort_order,
  }))
}

export async function createTaskFolder(input: { name: string; color: string; sortOrder: number }) {
  const { data, error } = await getSupabase()
    .from('task_folders')
    .insert({ name: input.name.trim(), color: input.color, sort_order: input.sortOrder })
    .select('id')
    .single()

  if (error) {
    throw toAppError(error, 'Не удалось создать папку.')
  }

  return data.id
}

export async function updateTaskFolder(id: string, input: { name: string; color: string }) {
  const { error } = await getSupabase()
    .from('task_folders')
    .update({ name: input.name.trim(), color: input.color })
    .eq('id', id)

  if (error) {
    throw toAppError(error, 'Не удалось сохранить папку.')
  }
}

export async function deleteTaskFolder(id: string) {
  const { error } = await getSupabase().from('task_folders').delete().eq('id', id)

  if (error) {
    throw toAppError(error, 'Не удалось удалить папку.')
  }
}

/** Раскладка текущего сотрудника: id задачи → id папки. */
export async function listTaskFolderItems(): Promise<Map<string, string>> {
  const { data, error } = await getSupabase().from('task_folder_items').select('task_id, folder_id')

  if (error) {
    throw toAppError(error, 'Не удалось загрузить раскладку задач.')
  }

  return new Map((data ?? []).map((row) => [row.task_id, row.folder_id]))
}

/** Положить задачу в папку (или убрать из папок, если folderId = null). */
export async function setTaskFolder(taskId: string, folderId: string | null) {
  const supabase = getSupabase()
  // Сначала убираем из текущей папки: у сотрудника задача лежит максимум в одной.
  const { error: removeError } = await supabase.from('task_folder_items').delete().eq('task_id', taskId)
  if (removeError) {
    throw toAppError(removeError, 'Не удалось переложить задачу.')
  }
  if (!folderId) {
    return
  }
  const { error } = await supabase.from('task_folder_items').insert({ task_id: taskId, folder_id: folderId })
  if (error) {
    throw toAppError(error, 'Не удалось переложить задачу.')
  }
}

/** Личный порядок задач: id задачи → позиция. */
export async function listTaskPositions(): Promise<Map<string, number>> {
  const { data, error } = await getSupabase().from('task_positions').select('task_id, position')

  if (error) {
    throw toAppError(error, 'Не удалось загрузить порядок задач.')
  }

  return new Map((data ?? []).map((row) => [row.task_id, row.position]))
}

/** Сохранить порядок: позиции 1, 2, 3… для переданных задач. */
export async function saveTaskOrder(taskIds: string[]) {
  if (taskIds.length === 0) {
    return
  }
  const now = new Date().toISOString()
  const { error } = await getSupabase()
    .from('task_positions')
    .upsert(
      taskIds.map((taskId, index) => ({ task_id: taskId, position: index + 1, updated_at: now })),
      { onConflict: 'owner_id,task_id' },
    )

  if (error) {
    throw toAppError(error, 'Не удалось сохранить порядок задач.')
  }
}

const TASKS_PAGE = 100
const TASKS_MAX_PAGES = 10

/**
 * Все задачи, которые видит сотрудник (открытые или выполненные), — до 1000 штук.
 * Фильтры «Мои / Поставил я / папка / без папки» считаются на клиенте.
 */
export async function listVisibleTasks(status: 'open' | 'completed'): Promise<TaskListItem[]> {
  const result: TaskListItem[] = []
  const pages = status === 'completed' ? 1 : TASKS_MAX_PAGES
  for (let page = 1; page <= pages; page += 1) {
    const { items, total } = await listTasks({
      search: '',
      assigneeId: 'all',
      status,
      priority: 'all',
      due: 'all',
      linked: 'all',
      context: 'all',
      page,
      pageSize: TASKS_PAGE,
    })
    result.push(...items)
    if (result.length >= total || items.length < TASKS_PAGE) {
      break
    }
  }
  return result
}
