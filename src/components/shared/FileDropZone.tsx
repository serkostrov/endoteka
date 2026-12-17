import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Upload } from 'lucide-react'

import { cn } from '@/lib/utils'

const hasFiles = (transfer: DataTransfer | null) => Boolean(transfer?.types.includes('Files'))

/**
 * Область, куда можно перетащить файлы с компьютера. Как только файл оказался над окном CRM,
 * поверх области появляется подсказка; бросили — файлы уходят в onFiles (проверяет их получатель).
 */
export function FileDropZone({
  enabled = true,
  className,
  onFiles,
  children,
}: {
  enabled?: boolean
  className?: string
  onFiles: (files: File[]) => void
  children: ReactNode
}) {
  const [dragging, setDragging] = useState(false)
  const [over, setOver] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!enabled) return
    const stop = () => {
      window.clearTimeout(timer.current)
      setDragging(false)
      setOver(false)
    }
    const onDragOver = (event: globalThis.DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return
      // Иначе промах мимо области открыл бы файл вместо CRM.
      event.preventDefault()
      setDragging(true)
      // dragleave у окна ненадёжен: считаем, что файл унесли, если событий больше нет.
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(stop, 600)
    }
    const onDrop = (event: globalThis.DragEvent) => {
      if (hasFiles(event.dataTransfer)) event.preventDefault()
      // После обработки броска: иначе подсказка исчезнет раньше, чем примет файл.
      window.setTimeout(stop, 0)
    }
    window.addEventListener('dragover', onDragOver)
    // capture: область под курсором может остановить всплытие, а подсказку убрать надо всегда.
    window.addEventListener('drop', onDrop, true)
    return () => {
      window.clearTimeout(timer.current)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop, true)
    }
  }, [enabled])

  function handleDrop(event: DragEvent) {
    event.preventDefault()
    event.stopPropagation()
    const files = Array.from(event.dataTransfer.files)
    if (files.length > 0) onFiles(files)
  }

  return (
    <div className={cn('relative', className)}>
      {children}
      {enabled && dragging ? (
        <div
          className={cn(
            'absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary p-4 text-center text-[15px] font-semibold text-[#174EA6]',
            over ? 'bg-[#DCE9FB]/95' : 'bg-[#F0F6FF]/90',
          )}
          onDragEnter={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDrop={handleDrop}
        >
          <Upload className="pointer-events-none size-6" aria-hidden="true" />
          <span className="pointer-events-none">{over ? 'Отпустите, чтобы прикрепить' : 'Перетащите сюда файл'}</span>
        </div>
      ) : null}
    </div>
  )
}
