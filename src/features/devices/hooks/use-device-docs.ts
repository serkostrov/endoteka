import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'
import { docKind } from '@/lib/utils/doc-files'

import {
  addDeviceDocComment,
  createDeviceDocFolder,
  deleteDeviceDoc,
  getDeviceDocUrls,
  getDeviceDocs,
  linkDeviceDocTask,
  moveDeviceDoc,
  renameDeviceDoc,
  setDeviceDocCommentDeleted,
  uploadDeviceDoc,
  type DeviceDocFile,
  type DocsScope,
} from '../services/device-docs-service'

const docsKey = ['device-docs'] as const

/** live — вкладка открыта: подтягиваем чужие файлы и комментарии сами. */
export function useDeviceDocs(scope: DocsScope, itemId: string | null | undefined, live = false) {
  return useQuery({
    queryKey: [...docsKey, scope, itemId ?? ''],
    queryFn: () => getDeviceDocs(scope, itemId ?? ''),
    enabled: Boolean(itemId),
    refetchInterval: live ? 15_000 : false,
  })
}

const LINK_LIFE_MS = 45 * 60_000

export function useDeviceDocUrls(scope: DocsScope, files: DeviceDocFile[] | undefined) {
  const viewable = useMemo(() => (files ?? []).filter((file) => docKind(file.name) !== 'file'), [files])
  return useQuery({
    // Ссылки живут час; новые берём, только когда изменился набор файлов или прошло 45 минут.
    queryKey: [...docsKey, 'urls', viewable.map((file) => file.id).sort().join(',')],
    queryFn: () => getDeviceDocUrls(scope, viewable),
    enabled: viewable.length > 0,
    staleTime: LINK_LIFE_MS,
    refetchInterval: LINK_LIFE_MS,
    placeholderData: (previous) => previous,
  })
}

export function useDeviceDocMutations(scope: DocsScope, ownerId: string) {
  const queryClient = useQueryClient()
  const onSettled = () => queryClient.invalidateQueries({ queryKey: [...docsKey, scope] })
  return {
    upload: useMutation({
      mutationFn: (input: { file: File; folderId: string | null }) =>
        uploadDeviceDoc(scope, ownerId, input.folderId, input.file),
      onSettled,
    }),
    createFolder: useMutation({
      mutationFn: (input: { parentId: string | null; name: string }) =>
        createDeviceDocFolder(scope, ownerId, input.parentId, input.name),
      onSettled,
    }),
    rename: useMutation({
      mutationFn: (input: { kind: 'folder' | 'file'; id: string; name: string }) =>
        renameDeviceDoc(scope, input.kind, input.id, input.name),
      onSettled,
    }),
    move: useMutation({
      mutationFn: (input: { fileId: string; folderId: string | null }) => moveDeviceDoc(scope, input.fileId, input.folderId),
      onSettled,
    }),
    remove: useMutation({
      mutationFn: (input: { kind: 'folder' | 'file'; id: string }) => deleteDeviceDoc(scope, input.kind, input.id),
      onSettled,
    }),
    comment: useMutation({ mutationFn: (comment: string) => addDeviceDocComment(scope, ownerId, comment), onSettled }),
    setCommentDeleted: useMutation({
      mutationFn: (input: { eventId: string; deleted: boolean }) =>
        setDeviceDocCommentDeleted(scope, input.eventId, input.deleted),
      onSettled,
    }),
    linkTask: useMutation({
      mutationFn: (taskId: string) => linkDeviceDocTask(scope, ownerId, taskId),
      // Задача теперь помнит модель или контакт — обновляем и список задач.
      onSettled: () => Promise.all([onSettled(), queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all })]),
    }),
  }
}
