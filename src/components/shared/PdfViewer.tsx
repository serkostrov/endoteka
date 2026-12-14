import { ChevronLeft, ChevronRight, Loader2, Printer, SquareArrowOutUpRight, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

export type PdfViewerItem = {
  id: string
  src: string
  title: string
}

type PdfViewerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: PdfViewerItem[]
  index: number
  onIndexChange: (index: number) => void
}

/**
 * Просмотр PDF внутри CRM на весь экран: печать, закрыть, листать между PDF заказа.
 * Файл скачивается в память браузера (blob), поэтому печать работает без новой вкладки.
 */
export function PdfViewer({ open, onOpenChange, items, index, onIndexChange }: PdfViewerProps) {
  const active = items[Math.min(Math.max(index, 0), Math.max(items.length - 1, 0))]
  const iframeRef = useRef<HTMLIFrameElement>(null)
  // Загруженный файл привязан к адресу: при листании старый не показывается.
  const [loaded, setLoaded] = useState<{ src: string; url: string | null; failed: boolean } | null>(null)
  const activeSrc = active?.src
  const blobUrl = loaded && loaded.src === activeSrc ? loaded.url : null
  // Если скачать файл в память не вышло (сервер хранилища не разрешает),
  // показываем PDF по прямой ссылке — так он открывается всегда.
  const directUrl = loaded && loaded.src === activeSrc && loaded.failed ? activeSrc : null
  const frameUrl = blobUrl ?? directUrl

  useEffect(() => {
    if (!open || !activeSrc) {
      return
    }
    let cancelled = false
    let created: string | null = null
    fetch(activeSrc)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status))
        return response.blob()
      })
      .then((blob) => {
        if (cancelled) return
        created = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }))
        setLoaded({ src: activeSrc, url: created, failed: false })
      })
      .catch((error) => {
        console.warn('PdfViewer: не удалось скачать PDF в память, показываю по прямой ссылке.', error)
        if (!cancelled) setLoaded({ src: activeSrc, url: null, failed: true })
      })
    return () => {
      cancelled = true
      if (created) URL.revokeObjectURL(created)
    }
  }, [open, activeSrc])

  const hasPrev = index > 0
  const hasNext = index < items.length - 1

  function print() {
    if (!blobUrl) {
      // По прямой ссылке браузер не даёт печатать из окошка — открываем во вкладке, там Ctrl+P.
      if (directUrl) window.open(directUrl, '_blank', 'noopener,noreferrer')
      return
    }
    const frame = iframeRef.current?.contentWindow
    if (frame) {
      frame.focus()
      frame.print()
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-black/80"
        className="fixed inset-0 top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 items-center justify-center border-0 bg-transparent p-0 shadow-none sm:max-w-none"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' && hasPrev) onIndexChange(index - 1)
          if (event.key === 'ArrowRight' && hasNext) onIndexChange(index + 1)
        }}
      >
        <DialogTitle className="sr-only">{active?.title ?? 'PDF'}</DialogTitle>
        <DialogDescription className="sr-only">
          Просмотр PDF-файла заказа. Клик по пустому месту или Escape — закрыть.
        </DialogDescription>

        {/* Пустое место вокруг файла: клик закрывает просмотр. */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className="absolute inset-0 cursor-default"
          onClick={() => onOpenChange(false)}
        />

        <div className="relative z-10 flex h-[94dvh] w-[min(92vw,62rem)] flex-col overflow-hidden rounded-xl bg-[#2B3035] shadow-[0_20px_60px_rgba(0,0,0,.45)]">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-white/10 px-3 text-white">
          <div className="flex items-center gap-1">
            <ToolbarButton label="Предыдущий PDF" disabled={!hasPrev} onClick={() => onIndexChange(index - 1)}>
              <ChevronLeft className="size-5" />
            </ToolbarButton>
            <ToolbarButton label="Следующий PDF" disabled={!hasNext} onClick={() => onIndexChange(index + 1)}>
              <ChevronRight className="size-5" />
            </ToolbarButton>
          </div>
          <div className="flex min-w-0 flex-1 items-baseline gap-2 px-2">
            <span className="truncate text-sm font-semibold">{active?.title}</span>
            {items.length > 1 ? (
              <span className="shrink-0 text-xs text-white/60 tabular-nums">
                {index + 1} из {items.length}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1">
            <ToolbarButton label="Печать" disabled={!frameUrl} onClick={print}>
              <Printer className="size-[18px]" />
            </ToolbarButton>
            <ToolbarButton
              label="Открыть в новой вкладке"
              disabled={!active}
              onClick={() => active && window.open(blobUrl ?? active.src, '_blank', 'noopener,noreferrer')}
            >
              <SquareArrowOutUpRight className="size-[18px]" />
            </ToolbarButton>
            <ToolbarButton label="Закрыть" onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </ToolbarButton>
          </div>
        </div>

        <div className="relative min-h-0 flex-1">
          {frameUrl ? (
            <iframe
              ref={iframeRef}
              key={frameUrl}
              src={frameUrl}
              title={active?.title ?? 'PDF'}
              className="size-full border-0 bg-white"
            />
          ) : (
            <div className="flex size-full items-center justify-center text-sm text-white/70">
              <span className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Загрузка PDF…
              </span>
            </div>
          )}
        </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function ToolbarButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex size-10 items-center justify-center rounded-lg text-white transition-colors hover:bg-white/10',
        'disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent',
      )}
    >
      {children}
    </button>
  )
}
