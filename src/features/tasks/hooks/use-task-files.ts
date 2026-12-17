import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { deleteTaskFile, listTaskFiles, uploadTaskFile } from '../services/task-files-service'

const filesKey = (taskId: string) => ['task-files', taskId] as const

export function useTaskFiles(taskId: string) {
  return useQuery({
    queryKey: filesKey(taskId),
    queryFn: () => listTaskFiles(taskId),
    // Ссылки на просмотр живут час.
    staleTime: 60_000,
    refetchInterval: 45 * 60_000,
  })
}

export function useTaskFileMutations(taskId: string) {
  const queryClient = useQueryClient()
  const onSettled = () => queryClient.invalidateQueries({ queryKey: filesKey(taskId) })
  return {
    upload: useMutation({ mutationFn: (file: File) => uploadTaskFile(taskId, file), onSettled }),
    remove: useMutation({ mutationFn: deleteTaskFile, onSettled }),
  }
}
