/** Последние шаблоны, отправленные на печать, — помнятся у каждого сотрудника в этом браузере. */
export function printTemplatesStorageKey(userId: string | undefined) {
  return `endoteka:print-templates:${userId ?? 'anon'}`
}

export function readLastTemplates(storageKey: string): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function saveLastTemplates(storageKey: string, ids: string[]) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(ids))
  } catch {
    // Хранилище браузера недоступно — выбор просто не запомнится.
  }
}
