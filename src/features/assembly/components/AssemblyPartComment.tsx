import { useQueryClient } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { getErrorMessage } from '@/lib/errors'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'

import type { AssemblyPartDraft } from '../lib/assembly-parts-draft'
import { setAssemblyPartComment } from '../services/assembly-service'

/**
 * Комментарий к позиции сборки.
 * В покое — одна строка. По клику открывается поле, которое растёт по мере ввода
 * (в таблице — строка увеличивается вниз). Клик мимо (или Enter) — сохранить:
 * у сохранённой позиции сразу в базу + сообщение в историю сборки,
 * у новой (ещё не сохранённой) — в черновик, как раньше.
 */
export function AssemblyPartComment({
  orderId,
  part,
  canEdit,
  floating,
  onDraftUpdate,
}: {
  orderId: string
  part: AssemblyPartDraft
  canEdit: boolean
  /** В таблице: поле сразу выше (на 3 строки) и растёт вниз. */
  floating?: boolean
  onDraftUpdate: (comment: string) => void
}) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(part.comment)
  const [saving, setSaving] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  // Высота по содержимому (до ~10 строк, дальше — прокрутка).
  useLayoutEffect(() => {
    const area = areaRef.current
    if (!area) return
    area.style.height = 'auto'
    area.style.height = `${Math.min(area.scrollHeight, 220)}px`
  }, [value, editing])

  if (!canEdit) {
    return (
      <span className="block text-sm whitespace-pre-wrap text-muted-foreground">{part.comment || '—'}</span>
    )
  }

  async function commit() {
    const next = value.trim()
    setEditing(false)
    if (next === part.comment) {
      setValue(part.comment)
      return
    }
    onDraftUpdate(next)
    if (!part.serverId) {
      return
    }
    setSaving(true)
    try {
      await setAssemblyPartComment(part.serverId, next)
      void queryClient.invalidateQueries({ queryKey: queryKeys.assemblies.journal(orderId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.assemblies.detail(orderId) })
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setValue(part.comment)
          setEditing(true)
        }}
        className={cn(
          'block w-full truncate rounded-md border border-transparent px-1.5 py-1 text-left text-sm hover:border-border hover:bg-background',
          part.comment ? 'text-foreground' : 'text-muted-foreground',
          saving && 'opacity-60',
        )}
        title={part.comment || 'Добавить комментарий'}
        aria-label={part.comment ? `Комментарий: ${part.comment}` : 'Добавить комментарий'}
      >
        {part.comment || '—'}
      </button>
    )
  }

  return (
    <div>
      <textarea
        ref={areaRef}
        autoFocus
        rows={1}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            event.currentTarget.blur()
          }
          if (event.key === 'Escape') {
            setValue(part.comment)
            setEditing(false)
          }
        }}
        placeholder="Комментарий к позиции…"
        aria-label="Комментарий к позиции"
        className={cn(
          // Растёт вниз прямо в строке таблицы (не всплывает — таблица обрезала бы края).
          'block min-h-9 w-full resize-none rounded-lg border border-[#9DBCE8] bg-card px-2 py-1.5 text-sm leading-snug outline-none',
          floating && 'min-h-16',
        )}
      />
    </div>
  )
}
