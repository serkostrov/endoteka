import { useEffect, useState } from 'react'

/** Цвет пустого места вокруг фото, пока цвет краёв не посчитан или посчитать нельзя. */
export const EDGE_COLOR_FALLBACK = '#F1F3F5'

const STORAGE_KEY = 'endoteka.edge-colors.v1'
const STORAGE_LIMIT = 1000

/** Цвета помнятся и после перезагрузки страницы: второй раз фото открывается сразу с фоном. */
const cache = new Map<string, string>(loadStored())
const pending = new Map<string, Promise<string>>()

function loadStored(): [string, string][] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed)
      ? parsed.filter(
          (entry): entry is [string, string] =>
            Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string',
        )
      : []
  } catch {
    return []
  }
}

let saveTimer: number | null = null
function saveStored() {
  if (saveTimer != null) return
  saveTimer = window.setTimeout(() => {
    saveTimer = null
    try {
      const entries = [...cache.entries()].filter(([, color]) => color !== EDGE_COLOR_FALLBACK).slice(-STORAGE_LIMIT)
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
    } catch {
      // Память браузера недоступна или переполнена — цвета просто посчитаются заново.
    }
  }, 500)
}

/** Подписанная ссылка меняется каждый час, а фото то же: ключ — адрес без параметров. */
function keyOf(src: string) {
  return src.split('?')[0] ?? src
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 241
}

/**
 * Средний (медианный) цвет по краям фото. Фото уменьшается до 24×24 точек,
 * берутся две крайние полосы с каждой стороны. Медиана не даёт одной яркой
 * детали у края перекрасить весь фон. Прозрачные точки считаются белыми.
 */
function sampleOnce(src: string): Promise<string> {
  return new Promise((resolve) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.onload = () => {
      try {
        const size = 24
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) {
          resolve(EDGE_COLOR_FALLBACK)
          return
        }
        context.drawImage(image, 0, 0, size, size)
        const data = context.getImageData(0, 0, size, size).data
        const red: number[] = []
        const green: number[] = []
        const blue: number[] = []
        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size; x += 1) {
            const inner = x > 1 && x < size - 2 && y > 1 && y < size - 2
            if (inner) continue
            const offset = (y * size + x) * 4
            const alpha = (data[offset + 3] ?? 255) / 255
            red.push(Math.round((data[offset] ?? 255) * alpha + 255 * (1 - alpha)))
            green.push(Math.round((data[offset + 1] ?? 255) * alpha + 255 * (1 - alpha)))
            blue.push(Math.round((data[offset + 2] ?? 255) * alpha + 255 * (1 - alpha)))
          }
        }
        resolve(`rgb(${median(red)}, ${median(green)}, ${median(blue)})`)
      } catch {
        // Хранилище не отдало разрешение читать точки (CORS) — остаётся серый фон.
        resolve(EDGE_COLOR_FALLBACK)
      }
    }
    image.onerror = () => resolve(EDGE_COLOR_FALLBACK)
    image.src = src
  })
}

function computeEdgeColor(src: string): Promise<string> {
  const key = keyOf(src)
  const cached = cache.get(key)
  if (cached) return Promise.resolve(cached)
  let job = pending.get(key)
  if (!job) {
    job = sampleEdgeColor(src).then((color) => {
      // Неудачу не запоминаем навсегда: в следующий раз попробуем ещё.
      if (color !== EDGE_COLOR_FALLBACK) {
        cache.set(key, color)
        saveStored()
      }
      pending.delete(key)
      return color
    })
    pending.set(key, job)
  }
  return job
}

/**
 * Если браузер уже держит эту картинку в памяти без разрешения на чтение точек (её показали
 * без crossOrigin), расчёт не выйдет. Тогда пробуем ещё раз по той же ссылке с лишним
 * параметром — браузер скачает маленькую копию заново, уже с разрешением.
 */
async function sampleEdgeColor(src: string): Promise<string> {
  const color = await sampleOnce(src)
  if (color !== EDGE_COLOR_FALLBACK) return color
  return sampleOnce(`${src}${src.includes('?') ? '&' : '?'}edge=1`)
}

/** Посчитать цвета заранее, например для всех фото карточки: переключение будет без задержки. */
export function prefetchEdgeColors(sources: (string | null | undefined)[]) {
  for (const src of sources) {
    if (src) void computeEdgeColor(src)
  }
}

/** Цвет фона под фото по его краям. Считается один раз на фото, дальше берётся из памяти. */
export function useEdgeColor(src: string | null | undefined): string {
  const key = src ? keyOf(src) : ''
  const [state, setState] = useState<{ key: string; color: string } | null>(() =>
    key && cache.has(key) ? { key, color: cache.get(key) as string } : null,
  )

  useEffect(() => {
    if (!src || !key) {
      return
    }
    if (cache.has(key)) {
      return // цвет уже посчитан — его вернёт сам хук из памяти
    }
    let alive = true
    void computeEdgeColor(src).then((color) => {
      if (alive) setState({ key, color })
    })
    return () => {
      alive = false
    }
  }, [key, src])

  return state && state.key === key ? state.color : (cache.get(key) ?? EDGE_COLOR_FALLBACK)
}
