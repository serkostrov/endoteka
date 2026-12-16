import { Plus } from 'lucide-react'

import type { ImageLightboxItem } from '@/components/shared/ImageLightbox'
import { cn } from '@/lib/utils'

/** Большое фото и ряд маленьких: клик по маленькому показывает его крупно, по большому — на весь экран. */
export function PhotoGallery({
  photos,
  selectedId,
  canEdit,
  uploading,
  onSelect,
  onOpen,
  onAdd,
  className = 'h-60',
}: {
  photos: ImageLightboxItem[]
  selectedId: string | null
  canEdit: boolean
  uploading: boolean
  onSelect: (id: string) => void
  onOpen: (index: number) => void
  onAdd: () => void
  /** Высота большого фото. */
  className?: string
}) {
  const index = Math.max(
    0,
    photos.findIndex((photo) => photo.id === selectedId),
  )
  const current = photos[index]
  if (!current) return null

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => onOpen(index)}
        className={cn('relative block w-full overflow-hidden rounded-xl bg-[#F1F3F5]', className)}
        aria-label="Открыть фото на весь экран"
      >
        <img src={current.src} alt={current.alt} className="size-full object-contain" />
        {photos.length > 1 ? (
          <span className="absolute right-2.5 bottom-2.5 rounded-lg bg-[#212529] px-2 py-0.5 text-xs font-semibold text-white">
            {index + 1} из {photos.length}
          </span>
        ) : null}
      </button>
      <div className="grid grid-cols-5 gap-2">
        {photos.length > 1
          ? photos.map((photo, photoIndex) => (
              <button
                key={photo.id ?? photo.src}
                type="button"
                onClick={() => photo.id && onSelect(photo.id)}
                aria-label={`Показать фото ${photoIndex + 1}`}
                aria-current={photoIndex === index}
                className={cn(
                  'h-14 overflow-hidden rounded-lg border-2 bg-[#F1F3F5]',
                  photoIndex === index ? 'border-primary' : 'border-transparent hover:border-[#CED4DA]',
                )}
              >
                <img src={photo.src} alt="" className="size-full object-cover" />
              </button>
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
