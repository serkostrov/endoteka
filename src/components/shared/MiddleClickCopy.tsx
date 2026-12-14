import { useEffect } from 'react'
import { toast } from 'sonner'

const MAX_COPY_LENGTH = 2000

/** Текст поля под курсором: значение ввода, выбранный пункт списка или текст элемента. */
function textUnderCursor(target: Element): string {
  const field = target.closest('input, textarea, select')
  if (field instanceof HTMLInputElement) {
    if (field.type === 'password' || field.type === 'checkbox' || field.type === 'radio') return ''
    return field.value
  }
  if (field instanceof HTMLTextAreaElement) return field.value
  if (field instanceof HTMLSelectElement) return field.selectedOptions[0]?.text ?? ''
  if (target instanceof HTMLElement) return target.innerText
  return target.textContent ?? ''
}

/**
 * Нажатие колёсиком (средней кнопкой) копирует поле под курсором.
 * Ссылки не трогаем: там колёсико по-прежнему открывает новую вкладку.
 */
export function MiddleClickCopy() {
  useEffect(() => {
    function isCopyTarget(event: MouseEvent): event is MouseEvent & { target: Element } {
      return event.button === 1 && event.target instanceof Element && !event.target.closest('a[href]')
    }

    // Без этого браузер включает «автопрокрутку» колёсиком.
    function onMouseDown(event: MouseEvent) {
      if (isCopyTarget(event)) event.preventDefault()
    }

    function onAuxClick(event: MouseEvent) {
      if (!isCopyTarget(event)) return
      event.preventDefault()
      const text = textUnderCursor(event.target).replace(/\s+\n/g, '\n').trim()
      if (!text || text.length > MAX_COPY_LENGTH) return
      void navigator.clipboard
        .writeText(text)
        .then(() => {
          const preview = text.length > 60 ? `${text.slice(0, 60)}…` : text
          toast.success(`Скопировано: ${preview}`, { duration: 1500 })
        })
        .catch(() => toast.error('Браузер не дал скопировать текст.'))
    }

    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('auxclick', onAuxClick)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('auxclick', onAuxClick)
    }
  }, [])

  return null
}
