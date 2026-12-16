import { useEffect, useRef, useState } from 'react'

import { useSheetDirty } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

/** Вид поля «текст, который можно править на месте»: фон при наведении, рамка при правке. */
export const inlineFieldClass =
  'rounded-md border border-transparent bg-transparent px-2 py-1 shadow-none transition-colors hover:bg-[#F1F3F5]'

type InlineEditFieldProps = {
  value: string
  ariaLabel: string
  /** Сохранить одно это поле. Об ошибке сообщает сам; при ошибке — throw, набранное останется в поле. */
  onSave: (value: string) => Promise<void>
  /** Как показывать, пока поле не правят (например, цена с копейками и ₽). */
  format?: (value: string) => string
  /** Enter переносит строку; сохранение — по уходу из поля. */
  multiline?: boolean
  disabled?: boolean
  placeholder?: string
  inputMode?: 'text' | 'decimal' | 'numeric'
  className?: string
}

/**
 * Поле без кнопки «Изменить»: навёл, нажал, исправил. Сохраняется по Enter или уходу из поля,
 * Esc возвращает как было. У карточки в SheetContent нужен keepSheetOnInlineEscape.
 */
export function InlineEditField({
  value,
  ariaLabel,
  onSave,
  format = (text) => text,
  multiline = false,
  disabled = false,
  placeholder = 'Не указано',
  inputMode,
  className,
}: InlineEditFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  async function commit() {
    if (draft === null) {
      return
    }
    const next = draft.trim()
    setDraft(null)
    setFailed(false)
    if (next === value) {
      return
    }
    setPending(next)
    try {
      await onSave(next)
    } catch (error) {
      setDraft(next)
      setFailed(true)
      throw error
    } finally {
      setPending(null)
    }
  }

  // Набранное не сохранилось — не даём молча закрыть карточку.
  useSheetDirty(failed && draft !== null, commit)

  // Карточку закрыли прямо во время правки, и поле не успело «потерять фокус».
  const unsaved = useRef<(() => void) | null>(null)
  useEffect(() => {
    const changed = draft !== null && !failed && draft.trim() !== value
    unsaved.current = changed ? () => void onSave(draft.trim()).catch(() => undefined) : null
  })
  const blurTimer = useRef(0)
  useEffect(
    () => () => {
      window.clearTimeout(blurTimer.current)
      unsaved.current?.()
    },
    [],
  )

  return (
    <textarea
      rows={1}
      aria-label={ariaLabel}
      aria-invalid={failed || undefined}
      data-inline-edit=""
      autoComplete="off"
      inputMode={inputMode}
      disabled={disabled}
      placeholder={placeholder}
      value={draft ?? format(pending ?? value)}
      onFocus={() => setDraft((current) => current ?? pending ?? value)}
      onChange={(event) =>
        setDraft(multiline ? event.target.value : event.target.value.replace(/\s*\n\s*/g, ' '))
      }
      onBlur={() => {
        // Не сразу: если текст поля поменяется, пока фокус на пути к соседнему полю,
        // Radix решит, что фокус потерян, и вернёт его назад — набранное уйдёт не туда.
        blurTimer.current = window.setTimeout(() => void commit().catch(() => undefined), 0)
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) {
          return
        }
        if (event.key === 'Enter' && (!multiline || event.ctrlKey)) {
          event.preventDefault()
          event.currentTarget.blur()
        }
        if (event.key === 'Escape') {
          setDraft(null)
          setFailed(false)
          // Уводим фокус после перерисовки, иначе уход из поля сохранит отменённое.
          const node = event.currentTarget
          window.setTimeout(() => node.blur(), 0)
        }
      }}
      className={cn(
        inlineFieldClass,
        'block field-sizing-content w-full min-w-0 cursor-text resize-none leading-5 break-words outline-none',
        'placeholder:text-muted-foreground/70 focus:border-[#9DBCE8] focus:bg-card',
        'disabled:cursor-default disabled:hover:bg-transparent aria-invalid:border-destructive',
        className,
      )}
    />
  )
}

/** Для SheetContent: Esc в поле отменяет правку, а не закрывает карточку. */
export function keepSheetOnInlineEscape(event: KeyboardEvent) {
  const node = document.activeElement
  if (node instanceof HTMLElement && node.dataset.inlineEdit !== undefined) {
    event.preventDefault()
  }
}
