import { RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

type UndoToastOptions = {
  /** Заголовок, например «Комментарий удалён». */
  heading: string
  /** Вторая строка (текст комментария и т. п.). */
  title: string
  /** Надпись на кнопке. */
  actionLabel: string
  /** Сколько секунд даём на отмену. */
  seconds: number
  onUndo: () => Promise<void>
}

function UndoToastBody({ toastId, options }: { toastId: string | number; options: UndoToastOptions }) {
  const [left, setLeft] = useState(options.seconds)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLeft((value) => {
        if (value <= 1) {
          window.clearInterval(timer)
          toast.dismiss(toastId)
          return 0
        }
        return value - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [toastId])

  return (
    <div className="w-[360px] overflow-hidden rounded-xl bg-[#343A40] text-white shadow-[0_8px_24px_rgba(33,37,41,.25)]">
      <div className="flex items-center gap-3 px-4 py-3">
        <Trash2 className="size-5 shrink-0 text-[#FFA8A8]" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold">{options.heading}</span>
          {options.title ? <span className="truncate text-[12.5px] text-white/70">{options.title}</span> : null}
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await options.onUndo()
              toast.dismiss(toastId)
            } finally {
              setBusy(false)
            }
          }}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/12 px-3 py-1.5 text-sm font-semibold hover:bg-white/20 disabled:opacity-50"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          {options.actionLabel}
          <span className="w-5 text-right text-white/60 tabular-nums">{left}</span>
        </button>
      </div>
      <div className="h-1 bg-white/10">
        <div
          className="h-full bg-[#FFA8A8] transition-[width] duration-1000 ease-linear"
          style={{ width: `${(left / options.seconds) * 100}%` }}
        />
      </div>
    </div>
  )
}

/** Плашка внизу справа с обратным отсчётом и кнопкой отмены (как у задач). */
export function showUndoToast(options: UndoToastOptions) {
  toast.custom((id) => <UndoToastBody toastId={id} options={options} />, {
    position: 'bottom-right',
    duration: (options.seconds + 1) * 1000,
    unstyled: true,
  })
}
