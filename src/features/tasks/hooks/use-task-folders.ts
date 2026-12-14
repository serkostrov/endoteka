import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'

import {
  createTaskFolder,
  deleteTaskFolder,
  listTaskFolderItems,
  listTaskFolders,
  listTaskPositions,
  saveTaskOrder,
  listVisibleTasks,
  setTaskFolder,
  updateTaskFolder,
} from '../services/task-folders-service'

export function useTaskFolders(enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskFolders.list,
    queryFn: listTaskFolders,
    enabled,
    retry: false,
  })
}

export function useTaskFolderItems(enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskFolders.items,
    queryFn: listTaskFolderItems,
    enabled,
    retry: false,
  })
}

export function useVisibleTasks(status: 'open' | 'completed', enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.taskFolders.visible, status],
    queryFn: () => listVisibleTasks(status),
    enabled,
    staleTime: 30_000,
  })
}

export function useCreateTaskFolder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: createTaskFolder,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.taskFolders.list }),
  })
}

export function useUpdateTaskFolder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, name, color }: { id: string; name: string; color: string }) =>
      updateTaskFolder(id, { name, color }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.taskFolders.list }),
  })
}

export function useDeleteTaskFolder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteTaskFolder,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.taskFolders.list })
      await queryClient.invalidateQueries({ queryKey: queryKeys.taskFolders.items })
    },
  })
}

export function useSetTaskFolder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, folderId }: { taskId: string; folderId: string | null }) =>
      setTaskFolder(taskId, folderId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.taskFolders.items }),
  })
}

export function useTaskPositions(enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskFolders.positions,
    queryFn: listTaskPositions,
    enabled,
    retry: false,
  })
}

/** Перетаскивание: сразу показываем новый порядок, потом сохраняем. */
export function useSaveTaskOrder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: saveTaskOrder,
    onMutate: (taskIds: string[]) => {
      const previous = queryClient.getQueryData<Map<string, number>>(queryKeys.taskFolders.positions)
      const next = new Map(previous ?? [])
      taskIds.forEach((taskId, index) => next.set(taskId, index + 1))
      queryClient.setQueryData(queryKeys.taskFolders.positions, next)
      return { previous }
    },
    onError: (_error, _ids, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.taskFolders.positions, context.previous)
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.taskFolders.positions }),
  })
}

/** Перетаскивание задачи на папку в меню: оптимистично, затем сохранение. */
export function useMoveTaskToFolder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, folderId }: { taskId: string; folderId: string | null }) =>
      setTaskFolder(taskId, folderId),
    onMutate: ({ taskId, folderId }) => {
      const previous = queryClient.getQueryData<Map<string, string>>(queryKeys.taskFolders.items)
      const next = new Map(previous ?? [])
      if (folderId) next.set(taskId, folderId)
      else next.delete(taskId)
      queryClient.setQueryData(queryKeys.taskFolders.items, next)
      return { previous }
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.taskFolders.items, context.previous)
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.taskFolders.items }),
  })
}
