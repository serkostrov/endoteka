import { CheckCircle2, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

/** Сколько секунд даём, чтобы вернуть выполненную задачу. */
const UNDO_SECONDS = 15

function UndoToastBody({
  toastId,
  title,
  onUndo,
}: {
  toastId: string | number
  title: string
  onUndo: () => Promise<void>
}) {
  const [left, setLeft] = useState(UNDO_SECONDS)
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
        <CheckCircle2 className="size-5 shrink-0 text-[#8CE99A]" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold">Задача выполнена</span>
          <span className="truncate text-[12.5px] text-white/70">{title}</span>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await onUndo()
              toast.dismiss(toastId)
            } finally {
              setBusy(false)
            }
          }}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/12 px-3 py-1.5 text-sm font-semibold hover:bg-white/20 disabled:opacity-50"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          Вернуть
          <span className="w-5 text-right text-white/60 tabular-nums">{left}</span>
        </button>
      </div>
      <div className="h-1 bg-white/10">
        <div
          className="h-full bg-[#8CE99A] transition-[width] duration-1000 ease-linear"
          style={{ width: `${(left / UNDO_SECONDS) * 100}%` }}
        />
      </div>
    </div>
  )
}

/** Плашка в правом нижнем углу с обратным отсчётом и кнопкой «Вернуть». */
export function showTaskUndoToast(title: string, onUndo: () => Promise<void>) {
  toast.custom((id) => <UndoToastBody toastId={id} title={title} onUndo={onUndo} />, {
    position: 'bottom-right',
    duration: (UNDO_SECONDS + 1) * 1000,
    unstyled: true,
  })
}
