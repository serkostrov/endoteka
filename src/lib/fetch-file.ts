/**
 * Скачивает файл из хранилища в память.
 *
 * Фото, уже показанное на экране, браузер держит в памяти без разрешения отдать его странице,
 * и обычный fetch той же ссылки падает с «Failed to fetch». Поэтому всегда берём файл с сервера заново.
 */
export async function fetchFile(src: string): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(src, { cache: 'reload' })
  } catch {
    throw new Error('Не удалось скачать файл. Проверьте интернет и попробуйте ещё раз.')
  }
  if (!response.ok) {
    throw new Error('Не удалось скачать файл. Обновите страницу и попробуйте ещё раз.')
  }
  return response.blob()
}
