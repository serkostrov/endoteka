import { isTaskPriority, type TaskPriority } from '@/lib/constants/tasks'
import { toAppError } from '@/lib/errors'
import { formatDate, formatDateTime, localDateTimeToIso, toDate, toLocalDateTimeValue } from '@/lib/utils/date'
import { getSupabase } from '@/lib/supabase/client'
import type { Json } from '@/types/database'

import { listTaskFilePaths, removeStoredTaskFiles } from './task-files-service'

export type TaskContext = 'order' | 'assembly'

/** Заказ, с которым связана задача. */
export type TaskOrderRef = {
  id: string
  number: string
  customerName: string
}

/** Откуда поставлена задача: техническая документация модели или файлы контакта. */
export type TaskDocsRef = { sheet: 'model' | 'customer-files'; id: string; name: string }

export const taskDocsTitle: Record<TaskDocsRef['sheet'], string> = {
  model: 'Техническая документация',
  'customer-files': 'Файлы контакта',
}

/** Коротко, для строки списка: «Документация Olympus GIF-H180», «Файлы ООО «Клиника»». */
export function taskDocsLabel(docs: TaskDocsRef) {
  return `${docs.sheet === 'model' ? 'Документация' : 'Файлы'} ${docs.name}`
}

export type TaskListItem = {
  id: string
  title: string
  body: string
  assigneeId: string | null
  assigneeName: string
  dueDate: string | null
  priority: TaskPriority
  completed: boolean
  /** Первый заказ задачи; все заказы — в orders. */
  orderId: string | null
  orderNumber: string
  customerName: string
  orders: TaskOrderRef[]
  docs: TaskDocsRef | null
  context: TaskContext
  createdBy: string | null
  createdByName: string
  createdAt: string
  completedAt: string | null
}

export type Task = TaskListItem

export type TaskListFilters = {
  search: string
  assigneeId: string
  status: string
  priority: string
  due: string
  linked: string
  orderId?: string | null
  context?: string
  page: number
  pageSize: number
}

export type CreateTaskInput = {
  title: string
  body: string
  assigneeId: string | null
  dueDate: string | null
  priority: TaskPriority
  orderIds: string[]
  context?: TaskContext
}

export type UpdateTaskInput = {
  title: string
  body: string
  assigneeId: string | null
  dueDate: string | null
  priority: TaskPriority
}

function asRecord(value: Json | null | undefined): Record<string, Json | undefined> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  return value
}

function asString(value: Json | undefined, fallback = '') {
  return typeof value === 'string' ? value : fallback
}

function asBoolean(value: Json | undefined) {
  return value === true
}

function mapPriority(value: string): TaskPriority {
  return isTaskPriority(value) ? value : 'normal'
}

function mapDueDate(value: string | null | undefined) {
  if (!value) {
    return null
  }
  const date = toDate(value)
  return date ? toLocalDateTimeValue(date) : null
}

function mapContext(value: string | undefined): TaskContext {
  return value === 'assembly' ? 'assembly' : 'order'
}

function mapOrderRefs(value: Json | undefined): TaskOrderRef[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.flatMap((item) => {
    const row = asRecord(item)
    return row && typeof row.id === 'string'
      ? [{ id: row.id, number: asString(row.number), customerName: asString(row.customer_name) }]
      : []
  })
}

function mapListItem(row: {
  id: string
  title: string
  body?: string
  assignee_id: string | null
  assignee_name: string
  due_date: string | null
  priority: string
  completed: boolean
  order_id: string | null
  order_number: string
  customer_name?: string
  context?: string
  created_by: string | null
  created_by_name: string
  created_at: string
  completed_at: string | null
}, linked: TaskOrderRef[], docs: TaskDocsRef | null): TaskListItem {
  const main = linked[0]
  return {
    id: row.id,
    title: row.title,
    body: row.body ?? '',
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name,
    dueDate: mapDueDate(row.due_date),
    priority: mapPriority(row.priority),
    completed: row.completed,
    orderId: main?.id ?? row.order_id,
    orderNumber: main?.number ?? row.order_number,
    customerName: main?.customerName ?? row.customer_name ?? '',
    orders: linked,
    docs,
    context: mapContext(row.context),
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  }
}

function mapTask(row: Record<string, Json | undefined>, docs: TaskDocsRef | null): Task {
  const orders = mapOrderRefs(row.orders)
  const main = orders[0]
  return {
    id: asString(row.id),
    title: asString(row.title),
    body: asString(row.body),
    assigneeId: typeof row.assignee_id === 'string' ? row.assignee_id : null,
    assigneeName: asString(row.assignee_name),
    dueDate: mapDueDate(typeof row.due_date === 'string' ? row.due_date : null),
    priority: mapPriority(asString(row.priority, 'normal')),
    completed: asBoolean(row.completed),
    orderId: main?.id ?? (typeof row.order_id === 'string' ? row.order_id : null),
    orderNumber: main?.number ?? asString(row.order_number),
    customerName: main?.customerName ?? asString(row.customer_name),
    orders,
    docs,
    context: mapContext(asString(row.context, 'order')),
    createdBy: typeof row.created_by === 'string' ? row.created_by : null,
    createdByName: asString(row.created_by_name),
    createdAt: asString(row.created_at),
    completedAt: typeof row.completed_at === 'string' ? row.completed_at : null,
  }
}

export async function listTasks(filters: TaskListFilters) {
  const { data, error } = await getSupabase().rpc('list_tasks', {
    search_query: filters.search,
    assignee_filter: filters.assigneeId,
    status_filter: filters.status,
    priority_filter: filters.priority,
    due_filter: filters.due,
    linked_filter: filters.linked,
    order_id_filter: filters.orderId ?? null,
    page_number: filters.page,
    page_size: filters.pageSize,
    context_filter: filters.context ?? 'all',
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить задачи.')
  }

  const rows = data ?? []
  const ids = rows.map((row) => row.id)
  const [ordersByTask, docsByTask] = await Promise.all([listTaskOrders(ids), listTaskDocs(ids)])
  return {
    items: rows.map((row) => mapListItem(row, ordersByTask.get(row.id) ?? [], docsByTask.get(row.id) ?? null)),
    total: Number(rows[0]?.total_count ?? 0),
  }
}

async function listTaskOrders(taskIds: string[]): Promise<Map<string, TaskOrderRef[]>> {
  if (taskIds.length === 0) {
    return new Map()
  }
  const { data, error } = await getSupabase().rpc('list_task_orders', { p_task_ids: taskIds })
  if (error) {
    throw toAppError(error, 'Не удалось загрузить заказы задач.')
  }
  return new Map((data ?? []).map((row) => [row.task_id, mapOrderRefs(row.orders)]))
}

async function listTaskDocs(taskIds: string[]): Promise<Map<string, TaskDocsRef>> {
  if (taskIds.length === 0) {
    return new Map()
  }
  const supabase = getSupabase()
  const [models, customers] = await Promise.all([
    supabase.rpc('list_task_models', { p_task_ids: taskIds }),
    supabase.rpc('list_task_customers', { p_task_ids: taskIds }),
  ])
  if (models.error || customers.error) {
    // Это только подпись: из-за неё список задач пропадать не должен.
    console.warn('Не удалось загрузить, к чему относятся задачи.', models.error ?? customers.error)
  }
  return new Map<string, TaskDocsRef>([
    ...(models.data ?? []).map(
      (row) => [row.task_id, { sheet: 'model', id: row.model_id, name: row.model_name }] as [string, TaskDocsRef],
    ),
    ...(customers.data ?? []).map(
      (row) =>
        [row.task_id, { sheet: 'customer-files', id: row.customer_id, name: row.customer_name }] as [string, TaskDocsRef],
    ),
  ])
}

export async function getTask(id: string): Promise<Task> {
  const [{ data, error }, docs] = await Promise.all([
    getSupabase().rpc('get_task', { target_task_id: id }),
    listTaskDocs([id]),
  ])

  if (error) {
    throw toAppError(error, 'Не удалось загрузить задачу.')
  }

  const row = asRecord(data)
  if (!row || typeof row.id !== 'string') {
    throw toAppError(new Error('Задача не найдена.'), 'Задача не найдена.')
  }

  return mapTask(row, docs.get(id) ?? null)
}

export async function countOpenTasks(): Promise<number> {
  const { data, error } = await getSupabase().rpc('count_open_tasks')

  if (error) {
    throw toAppError(error, 'Не удалось загрузить число задач.')
  }

  return Number(data ?? 0)
}

export async function createTask(input: CreateTaskInput): Promise<string> {
  if (input.orderIds.length > 1) {
    const { data, error } = await getSupabase().rpc('create_task_with_orders', {
      p_title: input.title,
      p_body: input.body,
      p_assignee_id: input.assigneeId,
      p_due_date: input.dueDate,
      p_priority: input.priority,
      p_order_ids: input.orderIds,
    })
    if (error) {
      throw toAppError(error, 'Не удалось создать задачу.')
    }
    return data
  }

  const { data, error } = await getSupabase().rpc('create_task', {
    p_title: input.title,
    p_body: input.body,
    p_assignee_id: input.assigneeId,
    p_due_date: input.dueDate,
    p_priority: input.priority,
    p_order_id: input.orderIds[0] ?? null,
    p_context: input.context ?? 'order',
  })

  if (error) {
    throw toAppError(error, 'Не удалось создать задачу.')
  }

  return data
}

export async function updateTask(id: string, input: UpdateTaskInput): Promise<void> {
  const { error } = await getSupabase().rpc('update_task', {
    target_task_id: id,
    p_title: input.title,
    p_body: input.body,
    p_assignee_id: input.assigneeId,
    p_due_date: input.dueDate,
    p_priority: input.priority,
  })

  if (error) {
    throw toAppError(error, 'Не удалось сохранить задачу.')
  }
}

/** Полный список заказов задачи, по порядку; пустой — задача без заказа. */
export async function setTaskOrders(id: string, orderIds: string[]): Promise<void> {
  const { error } = await getSupabase().rpc('set_task_orders', { p_task_id: id, p_order_ids: orderIds })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить заказы задачи.')
  }
}

/** Изменить одно поле: остальные берём свежими с сервера, чтобы не затереть чужую правку. */
export async function patchTask(id: string, patch: Partial<UpdateTaskInput>): Promise<void> {
  const task = await getTask(id)
  await updateTask(id, {
    title: task.title,
    body: task.body,
    assigneeId: task.assigneeId,
    dueDate: task.dueDate ? localDateTimeToIso(task.dueDate) : null,
    priority: task.priority,
    ...patch,
  })
}

export async function deleteTask(id: string): Promise<void> {
  // Без списка файлов задачу всё равно удаляем: файлы просто останутся в хранилище.
  const filePaths = await listTaskFilePaths(id).catch(() => [])
  const { error } = await getSupabase().rpc('delete_task', {
    target_task_id: id,
  })

  if (error) {
    throw toAppError(error, 'Не удалось удалить задачу.')
  }
  await removeStoredTaskFiles(filePaths)
}

export async function setTaskCompleted(id: string, completed: boolean): Promise<void> {
  const { error } = await getSupabase().rpc('set_task_completed', {
    target_task_id: id,
    p_completed: completed,
  })

  if (error) {
    throw toAppError(error, 'Не удалось изменить статус задачи.')
  }
}

export function formatTaskDueDate(value: string) {
  const date = toDate(value)
  if (!date) {
    return '—'
  }
  if (date.getHours() === 0 && date.getMinutes() === 0 && !value.includes('T') && value.length <= 10) {
    return formatDate(date)
  }
  return formatDateTime(date)
}

export function isTaskOverdue(dueDate: string | null, completed: boolean) {
  if (!dueDate || completed) {
    return false
  }
  const date = toDate(dueDate)
  return Boolean(date && date.getTime() < Date.now())
}

export function isTaskDueToday(dueDate: string | null, completed: boolean) {
  if (!dueDate || completed) {
    return false
  }
  const date = toDate(dueDate)
  if (!date) {
    return false
  }
  const today = new Date()
  return (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  )
}

export function taskDueHint(dueDate: string | null, completed: boolean) {
  if (!dueDate) {
    return null
  }

  const date = toDate(dueDate)
  if (!date) {
    return null
  }

  const label = formatTaskDueDate(dueDate)
  const days = calendarDayDiff(date, new Date())

  if (completed) {
    return { label, tone: 'muted' as const }
  }

  if (isTaskOverdue(dueDate, false) && days < 0) {
    return { label: `${label} (−${Math.abs(days)} дн.)`, tone: 'danger' as const }
  }

  if (isTaskOverdue(dueDate, false)) {
    return { label: `${label}, просрочено`, tone: 'danger' as const }
  }

  if (days === 0) {
    return { label: `${label}, сегодня`, tone: 'warning' as const }
  }

  return { label, tone: 'muted' as const }
}

function calendarDayDiff(left: Date, right: Date) {
  const start = Date.UTC(left.getFullYear(), left.getMonth(), left.getDate())
  const end = Date.UTC(right.getFullYear(), right.getMonth(), right.getDate())
  return Math.round((start - end) / 86_400_000)
}
