import { useCallback, useEffect, useState } from 'react'

/**
 * Прокрутка колёсиком списка внутри всплывающего окна (Popover в Sheet/Dialog).
 *
 * Раньше список крутили в React-обработчике onWheel и одновременно его крутил сам браузер
 * (плавная прокрутка). Два источника прокрутки спорили — список «прыгал» вверх-вниз.
 * Здесь браузерную прокрутку отключаем (passive: false + preventDefault) и крутим только сами.
 */
export function useWheelScroll<T extends HTMLElement>() {
  const [node, setNode] = useState<T | null>(null)

  useEffect(() => {
    if (!node) {
      return
    }
    const onWheel = (event: WheelEvent) => {
      if (node.scrollHeight <= node.clientHeight) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      // deltaMode: 0 — пиксели, 1 — строки, 2 — страницы.
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1
      node.scrollTop += event.deltaY * unit
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [node])

  return useCallback((element: T | null) => setNode(element), [])
}
