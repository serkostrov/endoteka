import { useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

type Box = { left: number; top: number; width: number; height: number }

/** Меньше этого сдвига — обычное нажатие, а не рамка. */
const MIN_MOVE_PX = 4
const EDGE_PX = 24

/**
 * Выделение файлов как в Windows: рамкой с пустого места, Ctrl — по одному, Shift — подряд.
 * Файлы помечены data-doc-file; за элементы с data-doc-grab тянут сам файл, рамка с них не начинается.
 */
export function useFileSelection(scroller: RefObject<HTMLDivElement | null>) {
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [box, setBox] = useState<Box | null>(null)
  const anchor = useRef<string | null>(null)
  const moved = useRef(false)

  function clear() {
    anchor.current = null
    setSelectedIds((current) => (current.size > 0 ? new Set() : current))
  }

  function select(id: string, order: string[], range: boolean) {
    const from = range && anchor.current ? order.indexOf(anchor.current) : -1
    if (from >= 0) {
      const to = order.indexOf(id)
      setSelectedIds(new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1)))
      return
    }
    anchor.current = id
    setSelectedIds((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  function startMarquee(event: ReactPointerEvent<HTMLElement>) {
    moved.current = false
    const area = scroller.current
    const target = event.target as Element
    if (
      !area ||
      event.button !== 0 ||
      event.pointerType !== 'mouse' ||
      // События из окошек и меню всплывают сюда через React, но лежат они не в этом поле.
      !event.currentTarget.contains(target) ||
      target.closest('[data-doc-grab], input, a, nav') ||
      (target.closest('button') && !target.closest('[data-doc-file]'))
    ) {
      return
    }
    const areaNode = area
    const keep = event.ctrlKey || event.metaKey || event.shiftKey ? selectedIds : new Set<string>()
    const bounds = area.getBoundingClientRect()
    // Точки считаем внутри прокручиваемого поля: при прокрутке начало рамки остаётся на месте.
    const limit = { x: area.clientWidth, y: Math.max(area.scrollHeight, area.clientHeight) }
    const point = (clientX: number, clientY: number) => ({
      x: Math.min(Math.max(clientX - bounds.left + areaNode.scrollLeft, 0), limit.x),
      y: Math.min(Math.max(clientY - bounds.top + areaNode.scrollTop, 0), limit.y),
    })
    const start = point(event.clientX, event.clientY)
    const startX = event.clientX
    const startY = event.clientY

    function onMove(move: PointerEvent) {
      if (!moved.current && Math.hypot(move.clientX - startX, move.clientY - startY) < MIN_MOVE_PX) return
      moved.current = true
      if (move.clientY > bounds.bottom - EDGE_PX) areaNode.scrollTop += 12
      else if (move.clientY < bounds.top + EDGE_PX) areaNode.scrollTop -= 12
      const end = point(move.clientX, move.clientY)
      const next = {
        left: Math.min(start.x, end.x),
        top: Math.min(start.y, end.y),
        width: Math.abs(end.x - start.x),
        height: Math.abs(end.y - start.y),
      }
      setBox(next)
      const ids = new Set(keep)
      for (const node of areaNode.querySelectorAll<HTMLElement>('[data-doc-file]')) {
        const rect = node.getBoundingClientRect()
        const left = rect.left - bounds.left + areaNode.scrollLeft
        const top = rect.top - bounds.top + areaNode.scrollTop
        const hit =
          left < next.left + next.width &&
          left + rect.width > next.left &&
          top < next.top + next.height &&
          top + rect.height > next.top
        if (hit && node.dataset.docFile) ids.add(node.dataset.docFile)
      }
      setSelectedIds(ids)
    }

    function stop() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      setBox(null)
      // Просто нажали на пустое место — снять выделение.
      if (!moved.current && !target.closest('[data-doc-file]')) clear()
      // Нажатие (click) приходит сразу после отпускания — после него отметка не нужна.
      window.setTimeout(() => {
        moved.current = false
      }, 0)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  return {
    selectedIds,
    box,
    startMarquee,
    select,
    clear,
    /** Последнее нажатие было рамкой: не считать его открытием файла. */
    wasMarquee: () => moved.current,
  }
}
