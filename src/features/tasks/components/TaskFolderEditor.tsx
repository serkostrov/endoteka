import { Check, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { useCreateTaskFolder, useDeleteTaskFolder, useUpdateTaskFolder } from '../hooks/use-task-folders'
import { TASK_FOLDER_COLORS, type TaskFolder } from '../services/task-folders-service'

/** Создание или правка папки: название, цвет, удаление. */
export function TaskFolderEditor({
  folder,
  nextSortOrder = 0,
  trigger,
  onDeleted,
  side = 'right',
}: {
  folder?: TaskFolder
  nextSortOrder?: number
  trigger: ReactNode
  onDeleted?: () => void
  side?: 'right' | 'bottom'
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(folder?.name ?? '')
  const [color, setColor] = useState<string>(folder?.color ?? TASK_FOLDER_COLORS[0])
  const create = useCreateTaskFolder()
  const update = useUpdateTaskFolder()
  const remove = useDeleteTaskFolder()
  const pending = create.isPending || update.isPending || remove.isPending
  const trimmed = name.trim()

  function reset(nextOpen: boolean) {
    setOpen(nextOpen)
    if (nextOpen) {
      setName(folder?.name ?? '')
      setColor(folder?.color ?? TASK_FOLDER_COLORS[0])
    }
  }

  async function save() {
    if (!trimmed) {
      return
    }
    try {
      if (folder) {
        await update.mutateAsync({ id: folder.id, name: trimmed, color })
      } else {
        await create.mutateAsync({ name: trimmed, color, sortOrder: nextSortOrder })
      }
      setOpen(false)
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  async function destroy() {
    if (!folder) {
      return
    }
    if (!window.confirm(`Удалить папку «${folder.name}»? Задачи останутся, они просто вернутся в общий список.`)) {
      return
    }
    try {
      await remove.mutateAsync(folder.id)
      setOpen(false)
      onDeleted?.()
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <Popover open={open} onOpenChange={reset}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent side={side} align={side === 'bottom' ? 'end' : 'start'} className="w-64 rounded-xl p-3">
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <p className="text-sm font-semibold">{folder ? 'Папка' : 'Новая папка'}</p>
          <Input
            autoFocus
            value={name}
            maxLength={60}
            placeholder="Название"
            aria-label="Название папки"
            onChange={(event) => setName(event.target.value)}
          />
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Цвет папки">
            {TASK_FOLDER_COLORS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={color === value}
                aria-label={`Цвет ${value}`}
                className={cn(
                  'flex size-7 items-center justify-center rounded-md ring-offset-2 transition-shadow',
                  color === value && 'ring-2 ring-[#343A40]',
                )}
                style={{ backgroundColor: value }}
                onClick={() => setColor(value)}
              >
                {color === value ? <Check className="size-3.5 text-white" aria-hidden="true" /> : null}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            {folder ? (
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-destructive hover:bg-destructive/10"
                disabled={pending}
                onClick={() => void destroy()}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Удалить
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={pending || !trimmed}
              className="rounded-lg bg-[#343A40] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {folder ? 'Сохранить' : 'Создать'}
            </button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
