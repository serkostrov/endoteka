import { ExternalLink, FileText, Paperclip, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { IconActionButton } from '@/components/shared/IconActionButton'
import { ImageHoverPreview, ImageLightbox, type ImageLightboxItem } from '@/components/shared/ImageLightbox'
import { LoadingState } from '@/components/shared/LoadingState'
import { PdfViewer } from '@/components/shared/PdfViewer'
import { SectionCard } from '@/components/shared/SectionCard'
import { ThumbImage } from '@/components/shared/ThumbImage'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useHasPermission } from '@/features/auth'
import { ORDER_FILE_ACCEPT } from '@/lib/constants/orders'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { pickImageFiles } from '@/lib/pick-image-files'
import { formatDateTime } from '@/lib/utils/date'
import { formatFileSize } from '@/lib/utils/file'
import { cn } from '@/lib/utils'

import { useDeleteOrderAttachment, useOrderAttachments, useUploadOrderFile } from '../hooks/use-orders'
import { useCanDeleteFile } from '../hooks/use-order-rights'
import type { OrderAttachment } from '../services/orders-service'

type OrderAttachmentsTabProps = {
  orderId: string
}

export function OrderAttachmentsTab({ orderId }: OrderAttachmentsTabProps) {
  const canAddFiles = useHasPermission(Permission.OrdersComment)
  const canDeleteFile = useCanDeleteFile()
  const attachmentsQuery = useOrderAttachments(orderId)
  const upload = useUploadOrderFile(orderId)
  const remove = useDeleteOrderAttachment(orderId)
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [pdfIndex, setPdfIndex] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<OrderAttachment | null>(null)

  if (attachmentsQuery.isLoading) {
    return <LoadingState label="Загрузка вложений" />
  }

  if (attachmentsQuery.error) {
    return <ErrorState description={getErrorMessage(attachmentsQuery.error)} />
  }

  const items = attachmentsQuery.data ?? []
  const canDelete = items.some(canDeleteFile)
  const photoItems = items.filter((item) => item.kind === 'photo' && item.signedUrl)
  const photos: ImageLightboxItem[] = photoItems.map((item) => ({
    id: item.id,
    src: item.signedUrl as string,
    alt: item.fileName || item.caption || 'Фото',
    title: item.fileName || item.caption || 'Фото',
  }))

  async function handleAttach() {
    if (upload.isPending) {
      return
    }
    const files = await pickImageFiles({ accept: ORDER_FILE_ACCEPT, multiple: true })
    if (files.length === 0) {
      return
    }

    try {
      for (const file of files) {
        await upload.mutateAsync({ file, caption: '' })
      }
      toast.success(files.length === 1 ? 'Файл добавлен' : `Добавлено файлов: ${files.length}`)
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  const pdfItems = items
    .filter((item) => item.kind === 'pdf' && item.signedUrl)
    .map((item) => ({ id: item.id, src: item.signedUrl as string, title: item.fileName || item.caption || 'PDF' }))

  function openAttachment(item: OrderAttachment) {
    if (item.kind === 'photo' && item.signedUrl) {
      const index = photoItems.findIndex((entry) => entry.id === item.id)
      if (index >= 0) {
        setViewerIndex(index)
      }
      return
    }

    if (item.kind === 'pdf' && item.signedUrl) {
      const index = pdfItems.findIndex((entry) => entry.id === item.id)
      if (index >= 0) {
        setPdfIndex(index)
        return
      }
    }

    const href = item.kind === 'url' ? item.url : item.signedUrl
    if (href) {
      window.open(href, '_blank', 'noopener,noreferrer')
    }
  }

  async function deleteAttachment(item: OrderAttachment) {
    await remove.mutateAsync({ id: item.id, filePath: item.filePath ?? null })
    toast.success('Файл удалён')
  }

  async function handleDeletePhoto(item: ImageLightboxItem) {
    if (!item.id) {
      return
    }
    const attachment = items.find((entry) => entry.id === item.id)
    if (!attachment) {
      return
    }
    await deleteAttachment(attachment)
  }

  return (
    <div className="space-y-6">
      <SectionCard
        title="Файлы"
        description="Фото и PDF по этому заказу."
        flat
        actions={
          canAddFiles ? (
            <Button type="button" disabled={upload.isPending} onClick={() => void handleAttach()}>
              <Paperclip className="size-4" />
              {upload.isPending ? 'Загрузка…' : 'Прикрепить файл'}
            </Button>
          ) : null
        }
      >
        {items.length === 0 ? (
          <EmptyState title="Вложений нет" description="Добавьте фото, PDF, Word или Excel." />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Название файла</TableHead>
                  <TableHead>Загружено</TableHead>
                  {canDelete ? (
                    <TableHead className="w-[1%] whitespace-nowrap">Действия</TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow
                    key={item.id}
                    className="cursor-pointer"
                    onClick={() => openAttachment(item)}
                  >
                    <TableCell className="whitespace-normal">
                      <AttachmentRowPreview item={item} />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <p className="font-medium">{item.createdByName || '—'}</p>
                      <p className="text-xs text-muted-foreground">{formatDateTime(item.createdAt)}</p>
                    </TableCell>
                    {canDelete ? (
                      <TableCell className="w-12" onClick={(event) => event.stopPropagation()}>
                        {canDeleteFile(item) ? (
                          <IconActionButton
                            label="Удалить"
                            variant="ghost"
                            disabled={remove.isPending}
                            onClick={() => setDeleteTarget(item)}
                          >
                            <Trash2 />
                          </IconActionButton>
                        ) : null}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-muted-foreground mt-3 text-sm">Всего — {items.length}</p>
          </>
        )}
      </SectionCard>

      <ImageLightbox
        open={viewerIndex !== null}
        onOpenChange={(open) => {
          if (!open) {
            setViewerIndex(null)
          }
        }}
        items={photos}
        index={viewerIndex ?? 0}
        onIndexChange={setViewerIndex}
        onDelete={canDeleteFile(photoItems[viewerIndex ?? 0]) ? handleDeletePhoto : undefined}
      />

      <PdfViewer
        open={pdfIndex !== null}
        onOpenChange={(open) => {
          if (!open) setPdfIndex(null)
        }}
        items={pdfItems}
        index={pdfIndex ?? 0}
        onIndexChange={setPdfIndex}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Удалить файл"
        description={`«${deleteTarget?.fileName || deleteTarget?.caption || 'Вложение'}» будет удалён. Это действие необратимо.`}
        confirmLabel="Удалить"
        isPending={remove.isPending}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null)
          }
        }}
        onConfirm={async () => {
          if (!deleteTarget) {
            return
          }
          try {
            await deleteAttachment(deleteTarget)
            setDeleteTarget(null)
          } catch (error) {
            toast.error(getErrorMessage(error))
          }
        }}
      />
    </div>
  )
}

function AttachmentRowPreview({ item }: { item: OrderAttachment }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {item.kind === 'photo' && item.signedUrl ? (
        <ImageHoverPreview
          src={item.signedUrl}
          alt={item.fileName || item.caption || 'Фото'}
          className="shrink-0"
        >
          <AttachmentThumb item={item} />
        </ImageHoverPreview>
      ) : (
        <AttachmentThumb item={item} />
      )}
      <div className="min-w-0">
        <p className="truncate font-medium">{item.fileName || item.caption || item.url || 'Вложение'}</p>
        {item.fileSize ? (
          <p className="text-xs text-muted-foreground">{formatFileSize(item.fileSize)}</p>
        ) : item.kind === 'url' ? (
          <p className="truncate text-xs text-muted-foreground">{item.url}</p>
        ) : null}
      </div>
    </div>
  )
}

function AttachmentThumb({ item }: { item: OrderAttachment }) {
  if (item.kind === 'photo' && item.signedUrl) {
    return (
      <ThumbImage
        thumb={item.thumbUrl}
        full={item.signedUrl}
        className="size-12 shrink-0 rounded-md border object-cover"
      />
    )
  }

  if (item.kind === 'pdf') {
    return (
      <div className="flex size-12 shrink-0 items-center justify-center rounded-md bg-red-600 text-[10px] font-bold text-white">
        PDF
      </div>
    )
  }

  if (item.kind === 'file') {
    const name = (item.fileName ?? '').toLowerCase()
    const excel = name.endsWith('.xls') || name.endsWith('.xlsx')
    return (
      <div
        className={cn(
          'flex size-12 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white',
          excel ? 'bg-[#2F7A4D]' : 'bg-[#2B579A]',
        )}
      >
        {excel ? 'XLS' : 'DOC'}
      </div>
    )
  }

  return (
    <div className="bg-muted text-muted-foreground flex size-12 shrink-0 items-center justify-center rounded-md border">
      {item.kind === 'url' ? <ExternalLink className="size-5" /> : <FileText className="size-5" />}
    </div>
  )
}
