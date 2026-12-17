import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'
import { docExtension, docKind, docMime, saveFileFromUrl, validateDocFile } from '@/lib/utils/doc-files'

const BUCKET = 'task-files'

export type TaskFile = {
  id: string
  name: string
  filePath: string
  fileSize: number
  createdByName: string
  createdAt: string
  /** Ссылка для просмотра: только у фото и PDF, живёт час. */
  url: string | null
}

async function listRows(taskId: string) {
  const { data, error } = await getSupabase().rpc('list_task_files', { p_task_id: taskId })
  if (error) {
    throw toAppError(error, 'Не удалось загрузить файлы задачи.')
  }
  return data ?? []
}

export async function listTaskFiles(taskId: string): Promise<TaskFile[]> {
  const rows = await listRows(taskId)
  const bucket = getSupabase().storage.from(BUCKET)
  return Promise.all(
    rows.map(async (row) => {
      const signed = docKind(row.name) === 'file' ? null : await bucket.createSignedUrl(row.file_path, 3600)
      return {
        id: row.id,
        name: row.name,
        filePath: row.file_path,
        fileSize: Number(row.file_size),
        createdByName: row.created_by_name,
        createdAt: row.created_at,
        url: signed?.data?.signedUrl ?? null,
      }
    }),
  )
}

/** Пути файлов задачи — чтобы убрать их из хранилища вместе с задачей. */
export async function listTaskFilePaths(taskId: string): Promise<string[]> {
  return (await listRows(taskId)).map((row) => row.file_path)
}

export async function removeStoredTaskFiles(paths: string[]): Promise<void> {
  if (paths.length > 0) {
    await getSupabase().storage.from(BUCKET).remove(paths)
  }
}

export async function uploadTaskFile(taskId: string, file: File): Promise<void> {
  validateDocFile(file)
  const mime = docMime(file.name)
  const path = `${taskId}/${crypto.randomUUID()}.${docExtension(file.name)}`
  const supabase = getSupabase()
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, new File([file], file.name, { type: mime }), { contentType: mime, upsert: false })
  if (uploadError) {
    throw toAppError(uploadError, 'Не удалось загрузить файл.')
  }
  const { error } = await supabase.rpc('register_task_file', {
    p_task_id: taskId,
    p_name: file.name,
    p_path: path,
    p_mime: mime,
    p_size: file.size,
  })
  if (error) {
    await removeStoredTaskFiles([path])
    throw toAppError(error, 'Не удалось сохранить файл.')
  }
}

export async function deleteTaskFile(id: string): Promise<void> {
  const { data, error } = await getSupabase().rpc('delete_task_file', { p_file_id: id })
  if (error) {
    throw toAppError(error, 'Не удалось удалить файл.')
  }
  await removeStoredTaskFiles(data ? [data] : [])
}

export async function downloadTaskFile(file: TaskFile): Promise<void> {
  const { data, error } = await getSupabase()
    .storage.from(BUCKET)
    .createSignedUrl(file.filePath, 300, { download: file.name })
  if (error) {
    throw toAppError(error, 'Не удалось скачать файл.')
  }
  saveFileFromUrl(data.signedUrl, file.name)
}
