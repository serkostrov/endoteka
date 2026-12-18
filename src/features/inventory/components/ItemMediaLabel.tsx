import { useCallback, useEffect, useMemo, useState } from 'react'
import QRCode from 'qrcode'
import { toast } from 'sonner'

import { EntityPhotoStrip } from '@/components/shared/EntityPhotoStrip'
import { ImageLightbox, ImageGalleryGrid, type ImageLightboxItem } from '@/components/shared/ImageLightbox'
import { PhotoGallery } from '@/components/shared/PhotoGallery'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { TemplateRenderer } from '@/features/documents/components/TemplateRenderer'
import { useDocumentTemplate, useDocumentTemplates } from '@/features/documents/hooks/use-documents'
import {
  isBarcodeType,
  labelPayload,
  renderLinearBarcode,
  type BarcodeType,
} from '@/lib/constants/barcode'
import {
  DocumentKind,
  DocumentSourceType,
  sourceTypeForTemplate,
} from '@/lib/constants/documents'
import { getErrorMessage } from '@/lib/errors'
import { pickImageFiles } from '@/lib/pick-image-files'

import {
  useDeleteInventoryItemPhoto,
  useInventoryItemPhotos,
  useSetInventoryItemPhotoCover,
  useUploadInventoryItemPhoto,
} from '../hooks/use-inventory'
import { useItemLabelPrint, useRegisterItemLabelSnapshot } from '../lib/item-label-print-context'
import {
  BUILTIN_ITEM_LABEL_TEMPLATE_ID,
  isBuiltinItemLabelTemplate,
} from '../lib/item-label-template-preference'
import {
  itemLabelDocumentContext,
  itemLabelMetaLine,
  toPrintableItemLabel,
  type PrintableItemLabel,
} from '../lib/print-item-labels'
import { ItemLabelPrintButton } from './ItemLabelPrintButton'
import { INVENTORY_ITEM_PHOTO_ACCEPT, type InventoryItem } from '../services/inventory-service'

/** Фото (большое и ряд маленьких) и этикетка со штрихкодом. Сам штрихкод меняется в блоке «Данные». */
export function ItemMediaSection({ item, canEdit }: { item: InventoryItem; canEdit: boolean }) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const photosQuery = useInventoryItemPhotos(item.id)
  const upload = useUploadInventoryItemPhoto(item.id)
  const removePhoto = useDeleteInventoryItemPhoto(item.id)
  const setCover = useSetInventoryItemPhotoCover(item.id)
  const uploading = upload.isPending || setCover.isPending

  const photos = photosQuery.data ?? []
  const lightboxItems: ImageLightboxItem[] = photos
    .filter((photo) => photo.signedUrl)
    .map((photo) => ({
      id: photo.id,
      src: photo.signedUrl as string,
      thumbSrc: photo.thumbUrl ?? undefined,
      alt: photo.fileName || 'Фото',
      title: photo.fileName || 'Фото',
    }))

  async function handleAddPhotos() {
    if (!canEdit || upload.isPending) {
      return
    }
    const files = await pickImageFiles({ accept: INVENTORY_ITEM_PHOTO_ACCEPT, multiple: true })
    if (!files.length) {
      return
    }
    try {
      for (const file of files) {
        await upload.mutateAsync(file)
      }
      toast.success(files.length === 1 ? 'Фото добавлено' : `Добавлено фото: ${files.length}`)
    } catch (error) {
      const message = getErrorMessage(error)
      if (/function|relation|bucket|does not exist|404|PGRST|schema cache/i.test(message)) {
        toast.error('Фото не настроены в базе. Примените миграцию inventory_item_photos_label / fix_photo_uploads.')
        return
      }
      if (/row-level security|policy|403|недостаточно прав/i.test(message)) {
        toast.error('Нет прав на загрузку фото (нужно inventory:receive).')
        return
      }
      toast.error(message)
    }
  }

  /** Кнопка «Сделать главной» на большом фото: фото встаёт первым и остаётся показанным. */
  async function handleSetMain(photoId: string) {
    try {
      await setCover.mutateAsync(photoId)
      setSelectedId(photoId)
      toast.success('Главная фотография обновлена')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <section className="rounded-xl border bg-card p-3.5">
      <div className="grid items-stretch gap-4 sm:grid-cols-[minmax(0,1fr)_15rem]">
        {lightboxItems.length > 0 ? (
          <PhotoGallery
            photos={lightboxItems}
            selectedId={selectedId}
            canEdit={canEdit}
            uploading={uploading}
            onSelect={setSelectedId}
            onOpen={setViewerIndex}
            onAdd={() => void handleAddPhotos()}
            onSetMain={(photo) => {
              if (photo.id) void handleSetMain(photo.id)
            }}
            className="h-48"
          />
        ) : (
          <EntityPhotoStrip
            canEdit={canEdit}
            photos={lightboxItems}
            uploading={uploading}
            onAdd={() => void handleAddPhotos()}
            onOpen={setViewerIndex}
          />
        )}
        <ItemLabelCard item={item} />
      </div>

      <ImageGalleryGrid
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        items={lightboxItems}
        onSelect={(index) => setViewerIndex(index)}
      />

      <ImageLightbox
        open={viewerIndex !== null}
        onOpenChange={(open) => {
          if (!open) {
            setViewerIndex(null)
          }
        }}
        items={lightboxItems}
        index={viewerIndex ?? 0}
        onIndexChange={setViewerIndex}
        onSetCover={
          canEdit
            ? async (entry) => {
                if (entry.id) {
                  // Сообщение «Главная фотография обновлена» и ошибки показывает сам просмотр.
                  await setCover.mutateAsync(entry.id)
                  setSelectedId(entry.id)
                }
              }
            : undefined
        }
        onDelete={
          canEdit
            ? async (entry) => {
                if (!entry.id) {
                  return
                }
                const photo = photos.find((row) => row.id === entry.id)
                await removePhoto.mutateAsync({ id: entry.id, filePath: photo?.filePath ?? null })
                toast.success('Фото удалено')
              }
            : undefined
        }
      />
    </section>
  )
}

function ItemLabelCard({ item }: { item: InventoryItem }) {
  const labelPrint = useItemLabelPrint()
  const templatesQuery = useDocumentTemplates(DocumentKind.Label, '')
  const snapshot = useMemo(() => toPrintableItemLabel(item), [item])
  const barcodeType: BarcodeType = isBarcodeType(snapshot.barcodeType) ? snapshot.barcodeType : 'code128'
  const payload = labelPayload(snapshot.barcode)
  const getSnapshot = useCallback(() => snapshot, [snapshot])

  useRegisterItemLabelSnapshot(getSnapshot)

  const itemLabelTemplates = useMemo(
    () =>
      (templatesQuery.data ?? []).filter(
        (template) => sourceTypeForTemplate(template.kind, template.code) === DocumentSourceType.Item,
      ),
    [templatesQuery.data],
  )
  const templateId = labelPrint?.templateId ?? BUILTIN_ITEM_LABEL_TEMPLATE_ID
  const resolvedTemplateId = useResolvedItemLabelTemplateId(templateId, itemLabelTemplates)

  useEffect(() => {
    if (labelPrint && resolvedTemplateId !== templateId) {
      labelPrint.setTemplateId(resolvedTemplateId)
    }
  }, [labelPrint, resolvedTemplateId, templateId])

  return (
    <div className="flex h-full min-h-[14rem] flex-col gap-2">
      <ItemLabelLivePreview
        templateId={resolvedTemplateId}
        snapshot={snapshot}
        barcodeType={barcodeType}
        payload={payload}
      />
      <ItemLabelTemplateSelect
        value={resolvedTemplateId}
        templates={itemLabelTemplates}
        onChange={(value) => labelPrint?.setTemplateId(value)}
      />
      <ItemLabelPrintButton fallback={snapshot} text="Печать" className="w-full" />
    </div>
  )
}

type ItemLabelTemplateOption = {
  id: string
  name: string
}

function useResolvedItemLabelTemplateId(
  templateId: string,
  templates: ItemLabelTemplateOption[],
) {
  return useMemo(() => {
    if (isBuiltinItemLabelTemplate(templateId)) {
      return BUILTIN_ITEM_LABEL_TEMPLATE_ID
    }
    if (templates.some((template) => template.id === templateId)) {
      return templateId
    }
    return BUILTIN_ITEM_LABEL_TEMPLATE_ID
  }, [templateId, templates])
}

function ItemLabelTemplateSelect({
  value,
  templates,
  onChange,
}: {
  value: string
  templates: ItemLabelTemplateOption[]
  onChange: (value: string) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <Label className="sr-only">Шаблон этикетки</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 min-w-0 flex-1 text-xs" aria-label="Шаблон этикетки">
          <SelectValue placeholder="Шаблон этикетки" />
        </SelectTrigger>
        <SelectContent searchable>
          <SelectItem value={BUILTIN_ITEM_LABEL_TEMPLATE_ID}>По умолчанию</SelectItem>
          {templates.length > 0 ? (
            <SelectGroup>
              <SelectLabel className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                Шаблоны
              </SelectLabel>
              {templates.map((template) => (
                <SelectItem key={template.id} value={template.id}>
                  {template.name}
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null}
        </SelectContent>
      </Select>
    </div>
  )
}

function ItemLabelLivePreview({
  templateId,
  snapshot,
  barcodeType,
  payload,
}: {
  templateId: string
  snapshot: PrintableItemLabel
  barcodeType: BarcodeType
  payload: string
}) {
  const builtin = isBuiltinItemLabelTemplate(templateId)
  const templateQuery = useDocumentTemplate(builtin ? undefined : templateId)
  const snapshotWithType = useMemo(
    () => ({ ...snapshot, barcodeType }),
    [snapshot, barcodeType],
  )
  const context = useMemo(() => itemLabelDocumentContext(snapshotWithType), [snapshotWithType])
  const metaLine = itemLabelMetaLine(snapshot)

  const shellClass =
    'flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-white p-2 text-black'

  if (builtin || templateQuery.isError || (!templateQuery.isLoading && !templateQuery.data)) {
    return (
      <div className={shellClass}>
        <p className="line-clamp-2 shrink-0 text-center text-[11px] font-medium leading-tight">
          {snapshot.name || '—'}
        </p>
        {metaLine ? (
          <p className="mt-0.5 shrink-0 truncate text-center text-[9px] leading-tight text-neutral-700">
            {metaLine}
          </p>
        ) : null}
        <div className="mt-1 flex min-h-0 flex-1 items-center justify-center overflow-hidden">
          <BarcodeGlyph type={barcodeType} payload={payload} />
        </div>
      </div>
    )
  }

  if (templateQuery.isLoading || !templateQuery.data) {
    return (
      <div className={`${shellClass} items-center justify-center text-[11px] text-muted-foreground`}>
        Загрузка макета…
      </div>
    )
  }

  return (
    <div className={shellClass}>
      <TemplateRenderer
        key={`${templateId}-${barcodeType}-${snapshot.barcode}`}
        blocks={templateQuery.data.body}
        context={context}
        pageSize="label"
        variant="card"
      />
    </div>
  )
}

function BarcodeGlyph({ type, payload }: { type: BarcodeType; payload: string }) {
  const [qrUrl, setQrUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    if (type !== 'qr' || !payload) {
      setQrUrl(null)
      return
    }
    void QRCode.toDataURL(payload, {
      margin: 1,
      width: 256,
      color: { dark: '#000000', light: '#ffffff' },
    }).then(
      (url) => {
        if (!cancelled) {
          setQrUrl(url)
        }
      },
      () => {
        if (!cancelled) {
          setQrUrl(null)
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [type, payload])

  if (!payload) {
    return <p className="text-[11px] text-neutral-400">Нет штрихкода</p>
  }

  if (type === 'qr') {
    if (!qrUrl) {
      return <p className="text-[11px] text-neutral-400">…</p>
    }
    return (
      <img
        src={qrUrl}
        alt={payload}
        className="max-h-full max-w-full object-contain"
      />
    )
  }

  const rendered = renderLinearBarcode(type, payload)
  if (rendered.kind === 'error') {
    return <p className="px-1 text-center text-[11px] text-red-600">{rendered.message}</p>
  }

  return (
    <div className="flex h-full w-full min-h-0 flex-col items-center justify-center gap-1 px-0.5">
      <svg
        role="img"
        aria-label={rendered.payload}
        viewBox={`0 0 ${rendered.width} ${rendered.height}`}
        className="min-h-0 w-full max-w-full flex-1"
        preserveAspectRatio="xMidYMid meet"
      >
        <path d={rendered.d} stroke="black" strokeWidth={1} fill="none" />
      </svg>
      <p className="shrink-0 truncate text-center font-mono text-[10px] leading-none tracking-normal text-black">
        {rendered.payload}
      </p>
    </div>
  )
}
