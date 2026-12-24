import { fetchFile } from '@/lib/fetch-file'
import { downloadBlob } from '@/lib/download-blob'
import { getSupabase } from '@/lib/supabase/client'
import { saveFileFromUrl } from '@/lib/utils/doc-files'

/** Хранилище и путь файла из ссылки Supabase; null — файл лежит не у нас. */
export function parseStorageUrl(src: string) {
  try {
    const match = /\/storage\/v1\/object\/(sign|public)\/([^/]+)\/(.+)$/.exec(new URL(src).pathname)
    return match
      ? { isPublic: match[1] === 'public', bucket: decodeURIComponent(match[2]!), path: decodeURIComponent(match[3]!) }
      : null
  } catch {
    return null
  }
}

/**
 * Сохраняет файл, показанный на экране, на компьютер сотрудника.
 *
 * Для нашего хранилища берём свежую ссылку «на скачивание», и файл сохраняет сам браузер: так же, как
 * в технической документации. Скачивать показанное фото через fetch ненадёжно: браузер может не отдать
 * его странице («Failed to fetch»).
 */
export async function saveFile(src: string, name: string): Promise<void> {
  const file = parseStorageUrl(src)
  if (!file) {
    downloadBlob(await fetchFile(src), name)
    return
  }
  const bucket = getSupabase().storage.from(file.bucket)
  if (file.isPublic) {
    saveFileFromUrl(bucket.getPublicUrl(file.path).data.publicUrl, name)
    return
  }
  const { data, error } = await bucket.createSignedUrl(file.path, 60)
  if (error || !data?.signedUrl) {
    throw new Error('Не удалось скачать файл. Обновите страницу и попробуйте ещё раз.')
  }
  saveFileFromUrl(data.signedUrl, name)
}
