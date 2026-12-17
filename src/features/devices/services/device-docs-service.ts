import type { OrderJournalEvent } from '@/features/diagnostics/services/diagnostics-service'
import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'
import { docExtension, docKind, docMime, saveFileFromUrl, validateDocFile } from '@/lib/utils/doc-files'
import type { Json } from '@/types/database'

/*
 * Папки, файлы и история (17.12.2026). Два раздела с одинаковым устройством:
 * model — техническая документация модели: одна и та же в «Видах» и у каждого серийного номера;
 * customer — файлы организации или человека.
 */
export type DocsScope = 'model' | 'customer'

const SOURCES = {
  model: {
    bucket: 'device-docs',
    loadError: 'Не удалось загрузить техническую документацию.',
    get: 'get_device_docs',
    createFolder: 'create_device_doc_folder',
    renameFolder: 'rename_device_doc_folder',
    deleteFolder: 'delete_device_doc_folder',
    registerFile: 'register_device_doc_file',
    renameFile: 'rename_device_doc_file',
    moveFile: 'move_device_doc_file',
    deleteFile: 'delete_device_doc_file',
    addComment: 'add_device_doc_comment',
    setCommentDeleted: 'set_device_doc_comment_deleted',
    linkTask: 'link_device_doc_task',
  },
  customer: {
    bucket: 'customer-files',
    loadError: 'Не удалось загрузить файлы контакта.',
    get: 'get_customer_docs',
    createFolder: 'create_customer_doc_folder',
    renameFolder: 'rename_customer_doc_folder',
    deleteFolder: 'delete_customer_doc_folder',
    registerFile: 'register_customer_doc_file',
    renameFile: 'rename_customer_doc_file',
    moveFile: 'move_customer_doc_file',
    deleteFile: 'delete_customer_doc_file',
    addComment: 'add_customer_doc_comment',
    setCommentDeleted: 'set_customer_doc_comment_deleted',
    linkTask: 'link_customer_doc_task',
  },
} as const

const THUMB_SIZE = 192

export type DeviceDocFolder = {
  id: string
  parentId: string | null
  name: string
  createdByName: string
  createdAt: string
}

export type DeviceDocFile = {
  id: string
  folderId: string | null
  name: string
  filePath: string
  fileSize: number
  createdBy: string | null
  createdByName: string
  createdAt: string
}

export type DeviceDocEvent = OrderJournalEvent & { deletedAt: string | null; deletedByName: string }

export type DeviceDocs = {
  /** Чьи документы: контакт или модель (у модификации — её модель). */
  ownerId: string
  folders: DeviceDocFolder[]
  files: DeviceDocFile[]
  events: DeviceDocEvent[]
}

export type DeviceDocUrl = { url: string | null; thumbUrl: string | null }

type JsonRow = Record<string, Json | undefined>

const rows = (value: Json | undefined) => (Array.isArray(value) ? value : []).map((row) => (row ?? {}) as JsonRow)
const text = (value: Json | undefined) => (typeof value === 'string' ? value : '')
const textOrNull = (value: Json | undefined) => (typeof value === 'string' && value ? value : null)

export async function getDeviceDocs(scope: DocsScope, itemId: string): Promise<DeviceDocs> {
  const { data, error } = await getSupabase().rpc(SOURCES[scope].get, { p_item_id: itemId })
  if (error) {
    throw toAppError(error, SOURCES[scope].loadError)
  }
  const root = (data ?? {}) as JsonRow
  return {
    ownerId: text(root.owner_id),
    folders: rows(root.folders).map((row) => ({
      id: text(row.id),
      parentId: textOrNull(row.parent_id),
      name: text(row.name),
      createdByName: text(row.created_by_name),
      createdAt: text(row.created_at),
    })),
    files: rows(root.files).map((row) => ({
      id: text(row.id),
      folderId: textOrNull(row.folder_id),
      name: text(row.name),
      filePath: text(row.file_path),
      fileSize: Number(row.file_size ?? 0),
      createdBy: textOrNull(row.created_by),
      createdByName: text(row.created_by_name),
      createdAt: text(row.created_at),
    })),
    events: rows(root.events).map((row) => ({
      id: text(row.id),
      eventType: text(row.event_type),
      summary: text(row.summary),
      actorId: textOrNull(row.actor_id),
      actorName: text(row.actor_name),
      payload: row.payload ?? {},
      createdAt: text(row.created_at),
      changes: [],
      deletedAt: textOrNull(row.deleted_at),
      deletedByName: text(row.deleted_by_name),
    })),
  }
}

/** Ссылки на просмотр: фото и PDF. Word и Excel получают ссылку в момент скачивания. */
export async function getDeviceDocUrls(scope: DocsScope, files: DeviceDocFile[]): Promise<Record<string, DeviceDocUrl>> {
  const bucket = getSupabase().storage.from(SOURCES[scope].bucket)
  const entries = await Promise.all(
    files.map(async (file) => {
      const [full, thumb] = await Promise.all([
        bucket.createSignedUrl(file.filePath, 3600),
        docKind(file.name) === 'photo'
          ? bucket.createSignedUrl(file.filePath, 3600, {
              transform: { width: THUMB_SIZE, height: THUMB_SIZE, resize: 'cover', quality: 70 },
            })
          : null,
      ])
      return [file.id, { url: full.data?.signedUrl ?? null, thumbUrl: thumb?.data?.signedUrl ?? null }] as const
    }),
  )
  return Object.fromEntries(entries)
}

export async function downloadDeviceDoc(scope: DocsScope, file: Pick<DeviceDocFile, 'filePath' | 'name'>): Promise<void> {
  const { data, error } = await getSupabase()
    .storage.from(SOURCES[scope].bucket)
    .createSignedUrl(file.filePath, 300, { download: file.name })
  if (error) {
    throw toAppError(error, 'Не удалось скачать файл.')
  }
  saveFileFromUrl(data.signedUrl, file.name)
}

export async function uploadDeviceDoc(scope: DocsScope, ownerId: string, folderId: string | null, file: File): Promise<void> {
  validateDocFile(file)
  const extension = docExtension(file.name)
  const mime = docMime(file.name)
  const path = `${ownerId}/${crypto.randomUUID()}.${extension}`
  const supabase = getSupabase()
  const { error: uploadError } = await supabase.storage
    .from(SOURCES[scope].bucket)
    .upload(path, new File([file], file.name, { type: mime }), { contentType: mime, upsert: false, cacheControl: '3600' })
  if (uploadError) {
    throw toAppError(uploadError, 'Не удалось загрузить файл.')
  }
  const { error } = await supabase.rpc(SOURCES[scope].registerFile, {
    p_item_id: ownerId,
    p_folder_id: folderId,
    p_name: file.name,
    p_path: path,
    p_mime: mime,
    p_size: file.size,
  })
  if (error) {
    await supabase.storage.from(SOURCES[scope].bucket).remove([path])
    throw toAppError(error, 'Не удалось сохранить файл.')
  }
}

export async function createDeviceDocFolder(scope: DocsScope, ownerId: string, parentId: string | null, name: string): Promise<void> {
  const { error } = await getSupabase().rpc(SOURCES[scope].createFolder, {
    p_item_id: ownerId,
    p_parent_id: parentId,
    p_name: name,
  })
  if (error) {
    throw toAppError(error, 'Не удалось создать папку.')
  }
}

export async function renameDeviceDoc(scope: DocsScope, kind: 'folder' | 'file', id: string, name: string): Promise<void> {
  const { error } =
    kind === 'folder'
      ? await getSupabase().rpc(SOURCES[scope].renameFolder, { p_folder_id: id, p_name: name })
      : await getSupabase().rpc(SOURCES[scope].renameFile, { p_file_id: id, p_name: name })
  if (error) {
    throw toAppError(error, 'Не удалось переименовать.')
  }
}

export async function moveDeviceDoc(scope: DocsScope, fileId: string, folderId: string | null): Promise<void> {
  const { error } = await getSupabase().rpc(SOURCES[scope].moveFile, { p_file_id: fileId, p_folder_id: folderId })
  if (error) {
    throw toAppError(error, 'Не удалось переместить файл.')
  }
}

export async function deleteDeviceDoc(scope: DocsScope, kind: 'folder' | 'file', id: string): Promise<void> {
  const supabase = getSupabase()
  let paths: string[]
  if (kind === 'folder') {
    const { data, error } = await supabase.rpc(SOURCES[scope].deleteFolder, { p_folder_id: id })
    if (error) throw toAppError(error, 'Не удалось удалить папку.')
    paths = data ?? []
  } else {
    const { data, error } = await supabase.rpc(SOURCES[scope].deleteFile, { p_file_id: id })
    if (error) throw toAppError(error, 'Не удалось удалить файл.')
    paths = data ? [data] : []
  }
  await removeStoredDocs(scope, paths)
}

export async function listDocPaths(scope: DocsScope, ownerId: string): Promise<string[]> {
  return (await getDeviceDocs(scope, ownerId)).files.map((file) => file.filePath)
}

export async function removeStoredDocs(scope: DocsScope, paths: string[]): Promise<void> {
  if (paths.length > 0) {
    await getSupabase().storage.from(SOURCES[scope].bucket).remove(paths)
  }
}

export async function addDeviceDocComment(scope: DocsScope, ownerId: string, comment: string): Promise<void> {
  const { error } = await getSupabase().rpc(SOURCES[scope].addComment, { p_item_id: ownerId, p_text: comment })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить комментарий.')
  }
}

export async function setDeviceDocCommentDeleted(scope: DocsScope, eventId: string, deleted: boolean): Promise<void> {
  const { error } = await getSupabase().rpc(SOURCES[scope].setCommentDeleted, {
    p_event_id: eventId,
    p_deleted: deleted,
  })
  if (error) {
    throw toAppError(error, deleted ? 'Не удалось удалить комментарий.' : 'Не удалось восстановить комментарий.')
  }
}

export async function linkDeviceDocTask(scope: DocsScope, ownerId: string, taskId: string): Promise<void> {
  const { error } = await getSupabase().rpc(SOURCES[scope].linkTask, { p_item_id: ownerId, p_task_id: taskId })
  if (error) {
    throw toAppError(error, 'Задача создана, но не попала в историю документации.')
  }
}
