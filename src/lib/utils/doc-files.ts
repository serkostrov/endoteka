import { toAppError } from '@/lib/errors'

/* Файлы документации и задач: какие форматы принимаем и как их показываем. */

const MAX_BYTES = 50 * 1024 * 1024

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
}
/** Эти фото браузер показывает сам; HEIC и TIFF — только скачать. */
const VIEWABLE_PHOTOS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp']

export const DOC_FILE_ACCEPT = Object.keys(MIME_BY_EXTENSION)
  .map((extension) => `.${extension}`)
  .join(',')

export function docExtension(name: string) {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** Название без расширения: вид файла и так показан цветной меткой. */
export function docTitle(name: string) {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

export function docKind(name: string): 'photo' | 'pdf' | 'file' {
  const extension = docExtension(name)
  if (extension === 'pdf') return 'pdf'
  return VIEWABLE_PHOTOS.includes(extension) ? 'photo' : 'file'
}

export function validateDocFile(file: File): void {
  if (!MIME_BY_EXTENSION[docExtension(file.name)]) {
    const message = 'Можно добавить PDF, Word, Excel и фото.'
    throw toAppError({ message }, message)
  }
  if (file.size > MAX_BYTES) {
    const message = 'Файл больше 50 МБ.'
    throw toAppError({ message }, message)
  }
  if (file.size === 0) {
    const message = 'Файл пустой.'
    throw toAppError({ message }, message)
  }
}

export function docMime(name: string) {
  return MIME_BY_EXTENSION[docExtension(name)] ?? 'application/octet-stream'
}

/** Цвет метки: PDF — красный, Word — синий, Excel — зелёный, фото — коричневый. */
export function docColors(name: string) {
  const extension = docExtension(name)
  if (extension === 'pdf') return { badge: '#C92A2A', sheet: '#FFF5F5', border: '#FFC9C9' }
  if (extension.startsWith('doc')) return { badge: '#1C64D8', sheet: '#EDF2FF', border: '#BAC8FF' }
  if (extension.startsWith('xls')) return { badge: '#23743A', sheet: '#EBFBEE', border: '#B2F2BB' }
  return { badge: '#744700', sheet: '#F8F1E4', border: '#E3CDA4' }
}

/**
 * Сохранить файл хранилища по ссылке на компьютер сотрудника.
 * Имя добавляем в ссылку сами: библиотека Supabase кодирует его дважды, и русское имя превращается в «%D0%9A…».
 */
export function saveFileFromUrl(url: string, name: string) {
  const link = document.createElement('a')
  link.href = `${url}${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(name)}`
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
}
