import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  addTaskSubtask,
  deleteTaskSubtask,
  listTaskSubtaskCounts,
  listTaskSubtasks,
  setTaskSubtaskDone,
  updateTaskSubtask,
} from '../services/subtasks-service'

const subtasksKey = (taskId: string) => ['tasks', 'subtasks', taskId] as const
const countsKey = ['tasks', 'subtask-counts'] as const

export function useTaskSubtasks(taskId: string) {
  return useQuery({ queryKey: subtasksKey(taskId), queryFn: () => listTaskSubtasks(taskId) })
}

export function useTaskSubtaskCounts() {
  return useQuery({ queryKey: countsKey, queryFn: listTaskSubtaskCounts })
}

/** Все действия с подзадачами одной задачи; после каждого обновляем список и счётчики. */
export function useSubtaskMutations(taskId: string) {
  const queryClient = useQueryClient()
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: subtasksKey(taskId) }),
      queryClient.invalidateQueries({ queryKey: countsKey }),
    ])
  }
  return {
    add: useMutation({ mutationFn: (title: string) => addTaskSubtask(taskId, title), onSuccess: refresh }),
    rename: useMutation({
      mutationFn: (input: { id: string; title: string }) => updateTaskSubtask(input.id, input.title),
      onSuccess: refresh,
    }),
    toggle: useMutation({
      mutationFn: (input: { id: string; done: boolean }) => setTaskSubtaskDone(input.id, input.done),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => deleteTaskSubtask(id), onSuccess: refresh }),
  }
}
