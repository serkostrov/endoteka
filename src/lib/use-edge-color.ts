import { useEffect, useState } from 'react'

/** Цвет пустого места вокруг фото, пока цвет краёв не посчитан или посчитать нельзя. */
export const EDGE_COLOR_FALLBACK = '#F1F3F5'

const cache = new Map<string, string>()
const pending = new Map<string, Promise<string>>()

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
function sampleEdgeColor(src: string): Promise<string> {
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
    let job = pending.get(key)
    if (!job) {
      job = sampleEdgeColor(src).then((color) => {
        cache.set(key, color)
        pending.delete(key)
        return color
      })
      pending.set(key, job)
    }
    void job.then((color) => {
      if (alive) setState({ key, color })
    })
    return () => {
      alive = false
    }
  }, [key, src])

  return state && state.key === key ? state.color : (cache.get(key) ?? EDGE_COLOR_FALLBACK)
}
