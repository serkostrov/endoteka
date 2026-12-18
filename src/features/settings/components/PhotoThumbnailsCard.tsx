import { Images } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { getErrorMessage } from '@/lib/errors'

import { createMissingThumbnails, type ThumbnailsProgress } from '../services/photo-thumbnails-service'

/** Один раз сделать уменьшенные копии для старых фото склада и моделей, чтобы списки грузились быстрее. */
export function PhotoThumbnailsCard() {
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<ThumbnailsProgress | null>(null)

  async function run() {
    setRunning(true)
    try {
      const result = await createMissingThumbnails(setProgress)
      if (result.failed > 0) {
        toast.warning(`Готово. Сделано копий (${result.created}), не получилось (${result.failed}).`)
      } else {
        toast.success(`Готово. Сделано копий (${result.created}).`)
      }
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setRunning(false)
    }
  }

  return (
    <section className="flex items-start gap-3 rounded-xl border bg-card p-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Images className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="font-medium leading-none text-foreground">Уменьшенные копии фото</p>
          <p className="mt-1.5 text-sm leading-snug text-muted-foreground">
            Для фото, загруженных раньше. Списки склада и подходящих запчастей будут грузиться быстрее.
            Новые фото получают копию сами. Не закрывайте вкладку, пока идёт работа.
          </p>
        </div>
        {progress ? (
          <p className="text-sm text-muted-foreground tabular-nums">
            Просмотрено {progress.checked} из {progress.total}, сделано ({progress.created})
            {progress.failed > 0 ? `, не получилось (${progress.failed})` : ''}
          </p>
        ) : null}
        <Button type="button" size="sm" variant="outline" disabled={running} onClick={() => void run()}>
          {running ? 'Идёт работа…' : 'Сделать копии'}
        </Button>
      </div>
    </section>
  )
}
