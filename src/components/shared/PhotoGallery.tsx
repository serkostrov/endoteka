import { Plus, Star } from 'lucide-react'
import { useEffect } from 'react'

import type { ImageLightboxItem } from '@/components/shared/ImageLightbox'
import { prefetchEdgeColors, useEdgeColor } from '@/lib/use-edge-color'
import { cn } from '@/lib/utils'

/**
 * Большое фото и ряд маленьких: клик по маленькому показывает его крупно, по большому — на весь экран.
 * Первое фото — главное (оно же в списках): на его миниатюре звёздочка. На других миниатюрах
 * звёздочка «Сделать главной» появляется при наведении. На большом фото ничего лишнего.
 * Пустое место вокруг большого фото заливается цветом его краёв.
 */
export function PhotoGallery({
  photos,
  selectedId,
  canEdit,
  uploading,
  onSelect,
  onOpen,
  onAdd,
  onSetMain,
  className = 'h-60',
}: {
  photos: ImageLightboxItem[]
  selectedId: string | null
  canEdit: boolean
  uploading: boolean
  onSelect: (id: string) => void
  onOpen: (index: number) => void
  onAdd: () => void
  /** Сделать показанное фото главным. Нет — кнопки нет. */
  onSetMain?: (photo: ImageLightboxItem) => void
  /** Высота большого фото. */
  className?: string
}) {
  const index = Math.max(
    0,
    photos.findIndex((photo) => photo.id === selectedId),
  )
  const current = photos[index]
  // Цвет считаем только по уменьшенной копии: оригинал второй раз не скачиваем.
  const background = useEdgeColor(current?.thumbSrc ?? null)
  const thumbKey = photos.map((photo) => photo.thumbSrc ?? '').join('|')
  // Цвета всех фото карточки считаем сразу: при переключении фон уже готов.
  useEffect(() => {
    prefetchEdgeColors(thumbKey.split('|'))
  }, [thumbKey])
  if (!current) return null

  const canSetMain = canEdit && Boolean(onSetMain)

  return (
    <div className="flex flex-col gap-2">
      <div className={cn('relative w-full overflow-hidden rounded-xl', className)}>
        <button
          type="button"
          onClick={() => onOpen(index)}
          style={{ backgroundColor: background }}
          className="block size-full transition-colors duration-150"
          aria-label="Открыть фото на весь экран"
        >
          <img src={current.src} alt={current.alt} className="size-full object-contain" />
        </button>
        {photos.length > 1 ? (
          <span className="pointer-events-none absolute right-2.5 bottom-2.5 rounded-lg bg-[#212529] px-2 py-0.5 text-xs font-semibold text-white">
            {index + 1} из {photos.length}
          </span>
        ) : null}
      </div>
      <div className="grid grid-cols-5 gap-2">
        {photos.length > 1
          ? photos.map((photo, photoIndex) => (
              <div key={photo.id ?? photo.src} className="group/thumb relative h-14">
                <button
                  type="button"
                  onClick={() => photo.id && onSelect(photo.id)}
                  aria-label={photoIndex === 0 ? 'Показать главное фото' : `Показать фото ${photoIndex + 1}`}
                  aria-current={photoIndex === index}
                  className={cn(
                    'block size-full overflow-hidden rounded-lg border-2 bg-[#F1F3F5]',
                    photoIndex === index ? 'border-primary' : 'border-transparent hover:border-[#CED4DA]',
                  )}
                >
                  {/* crossOrigin — чтобы расчёт фона брал эту же копию из кэша, а не скачивал заново. */}
                  <img
                    src={photo.thumbSrc ?? photo.src}
                    crossOrigin={photo.thumbSrc ? 'anonymous' : undefined}
                    alt=""
                    className="size-full object-cover"
                  />
                </button>
                {photoIndex === 0 ? (
                  <span
                    className="pointer-events-none absolute top-1 left-1 flex size-4 items-center justify-center rounded bg-[#212529]/80 text-white"
                    title="Главная фотография"
                  >
                    <Star className="size-2.5 fill-current" aria-hidden="true" />
                  </span>
                ) : canSetMain && photo.id ? (
                  <button
                    type="button"
                    disabled={uploading}
                    title="Сделать главной"
                    aria-label={`Сделать фото ${photoIndex + 1} главным`}
                    onClick={() => onSetMain?.(photo)}
                    className="absolute top-1 left-1 flex size-4 items-center justify-center rounded bg-white/90 text-[#495057] opacity-0 shadow-xs transition-opacity group-hover/thumb:opacity-100 hover:bg-white hover:text-[#212529] focus-visible:opacity-100 disabled:opacity-0"
                  >
                    <Star className="size-2.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ))
          : null}
        {canEdit ? (
          <button
            type="button"
            onClick={onAdd}
            disabled={uploading}
            aria-label="Добавить фото"
            title="Добавить фото"
            className="flex h-14 items-center justify-center rounded-lg border-[1.5px] border-dashed border-[#868E96] text-[#495057] hover:bg-[#F1F3F5] disabled:opacity-50"
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  )
}
