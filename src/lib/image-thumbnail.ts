/** Уменьшенные копии фото для списков: лежат рядом с оригиналом, путь «оригинал.thumb.webp». */
export const THUMB_SUFFIX = '.thumb.webp'

/** Наибольшая сторона копии в точках. Значку 32×32 и ряду превью в карточке этого хватает с запасом. */
const THUMB_MAX_SIDE = 320

export function thumbPathFor(path: string) {
  return `${path}${THUMB_SUFFIX}`
}

/**
 * Делает уменьшенную копию фото в браузере (WebP, обычно 15–40 КБ).
 * Поворот с телефона учитывается. Если не получилось — null, а списки покажут оригинал.
 */
export async function makeImageThumbnail(source: Blob): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
    const scale = Math.min(1, THUMB_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      bitmap.close()
      return null
    }
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82))
  } catch {
    return null
  }
}

type StorageBucketApi = {
  upload: (
    path: string,
    body: Blob,
    options: { contentType: string; upsert: boolean; cacheControl: string },
  ) => Promise<{ error: unknown }>
}

/** Делает и загружает копию. Ошибки не мешают основной загрузке: без копии списки покажут оригинал. */
export async function uploadImageThumbnail(bucket: StorageBucketApi, originalPath: string, source: Blob) {
  const thumb = await makeImageThumbnail(source)
  if (!thumb) {
    return false
  }
  const contentType = thumb.type === 'image/png' ? 'image/png' : 'image/webp'
  const { error } = await bucket.upload(thumbPathFor(originalPath), thumb, {
    contentType,
    upsert: true,
    cacheControl: '86400',
  })
  return !error
}
