import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'

import {
  countOpenTasks,
  createTask,
  deleteTask,
  getTask,
  listTasks,
  patchTask,
  setTaskCompleted,
  setTaskOrders,
  updateTask,
  type CreateTaskInput,
  type TaskListFilters,
  type UpdateTaskInput,
} from '../services/tasks-service'

export function useTasks(filters: TaskListFilters, enabled = true) {
  return useQuery({
    queryKey: queryKeys.tasks.list(filters),
    queryFn: () => listTasks(filters),
    placeholderData: keepPreviousData,
    enabled,
  })
}

export function useTask(id: string | undefined) {
  return useQuery({
    queryKey: id ? queryKeys.tasks.detail(id) : queryKeys.tasks.all,
    queryFn: () => getTask(id ?? ''),
    enabled: Boolean(id),
  })
}

export function useOpenTaskCount(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.tasks.openCount,
    queryFn: countOpenTasks,
    enabled,
    refetchInterval: 60_000,
  })
}

/** История заказов и сборок: у задачи может быть несколько заказов, поэтому обновляем открытые целиком. */
function invalidateOrderJournals(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['orders', 'history'] }),
    queryClient.invalidateQueries({ queryKey: ['assemblies', 'journal'] }),
  ])
}

function invalidateTasks(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all }),
    invalidateOrderJournals(queryClient),
  ])
}

function refreshTasksAfterDelete(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: queryKeys.tasks.all,
      predicate: (query) => query.queryKey[1] !== 'detail',
    }),
    invalidateOrderJournals(queryClient),
  ])
}

export function useCreateTask() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: CreateTaskInput) => createTask(input),
    onSuccess: async () => {
      await invalidateTasks(queryClient)
    },
  })
}

export function useUpdateTask(taskId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: UpdateTaskInput) => updateTask(taskId, input),
    onSuccess: async () => {
      await invalidateTasks(queryClient)
    },
  })
}

export function usePatchTask(taskId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (patch: Partial<UpdateTaskInput>) => patchTask(taskId, patch),
    onSuccess: async () => {
      await invalidateTasks(queryClient)
    },
  })
}

export function useSetTaskOrders(taskId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (orderIds: string[]) => setTaskOrders(taskId, orderIds),
    onSuccess: async () => {
      await invalidateTasks(queryClient)
    },
  })
}

export function useDeleteTask() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { id: string; orderId?: string | null }) => deleteTask(input.id),
    onSuccess: async () => {
      await refreshTasksAfterDelete(queryClient)
    },
  })
}

export function useSetTaskCompleted() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { id: string; completed: boolean; orderId?: string | null }) =>
      setTaskCompleted(input.id, input.completed),
    onSuccess: async () => {
      await invalidateTasks(queryClient)
    },
  })
}
