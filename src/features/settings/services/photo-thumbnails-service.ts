import { thumbPathFor, uploadImageThumbnail } from '@/lib/image-thumbnail'
import { getSupabase } from '@/lib/supabase/client'

export type ThumbnailsProgress = {
  /** Всего фото на складе и у моделей. */
  total: number
  /** Сколько уже просмотрено. */
  checked: number
  /** Сколько копий сделано сейчас. */
  created: number
  /** Сколько не получилось (битый файл, нет прав). */
  failed: number
}

type Source = { bucket: string; paths: string[] }

async function loadPaths(table: 'inventory_item_photos' | 'reference_item_photos') {
  const paths: string[] = []
  const pageSize = 1000
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await getSupabase()
      .from(table)
      .select('file_path')
      .order('created_at')
      .range(from, from + pageSize - 1)
    if (error) {
      throw error
    }
    for (const row of data ?? []) {
      if (row.file_path) paths.push(row.file_path)
    }
    if (!data || data.length < pageSize) {
      return paths
    }
  }
}

/**
 * Делает уменьшенные копии для фото, у которых их ещё нет. Фото обрабатываются по одному,
 * чтобы не нагружать ни компьютер, ни сервер. Повторный запуск пропускает готовые.
 */
export async function createMissingThumbnails(onProgress: (progress: ThumbnailsProgress) => void) {
  const sources: Source[] = [
    { bucket: 'inventory-item-photos', paths: await loadPaths('inventory_item_photos') },
    { bucket: 'reference-item-photos', paths: await loadPaths('reference_item_photos') },
  ]
  const progress: ThumbnailsProgress = {
    total: sources.reduce((sum, source) => sum + source.paths.length, 0),
    checked: 0,
    created: 0,
    failed: 0,
  }
  onProgress({ ...progress })

  for (const source of sources) {
    const bucket = getSupabase().storage.from(source.bucket)
    for (let start = 0; start < source.paths.length; start += 100) {
      const chunk = source.paths.slice(start, start + 100)
      const { data: existing } = await bucket.createSignedUrls(chunk.map(thumbPathFor), 60)
      for (const [index, path] of chunk.entries()) {
        const entry = existing?.[index]
        if (entry && entry.signedUrl && !entry.error) {
          progress.checked += 1
          continue
        }
        const { data: original, error } = await bucket.download(path)
        const ok = !error && original ? await uploadImageThumbnail(bucket, path, original) : false
        progress.checked += 1
        if (ok) progress.created += 1
        else progress.failed += 1
        onProgress({ ...progress })
      }
      onProgress({ ...progress })
    }
  }
  return progress
}
