import { useState } from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { ImageHoverPreview, ImageLightbox } from '@/components/shared/ImageLightbox'
import { PdfViewer } from '@/components/shared/PdfViewer'
import { getErrorMessage } from '@/lib/errors'
import { docColors, docExtension, docKind, docTitle, validateDocFile } from '@/lib/utils/doc-files'
import { formatFileSize } from '@/lib/utils/file'

import { useTaskFileMutations, useTaskFiles } from '../hooks/use-task-files'
import { downloadTaskFile, type TaskFile } from '../services/task-files-service'

/** Добавление файлов к задаче: по одному, с проверкой формата. */
export function useAddTaskFiles(taskId: string) {
  const { upload } = useTaskFileMutations(taskId)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  async function add(files: File[]) {
    const valid = files.filter((file) => {
      try {
        validateDocFile(file)
        return true
      } catch (error) {
        toast.error(`${file.name}: ${getErrorMessage(error)}`)
        return false
      }
    })
    if (valid.length === 0) return
    let added = 0
    setProgress({ done: 0, total: valid.length })
    for (const [index, file] of valid.entries()) {
      try {
        await upload.mutateAsync(file)
        added += 1
      } catch (error) {
        toast.error(`${file.name}: ${getErrorMessage(error)}`)
      }
      setProgress({ done: index + 1, total: valid.length })
    }
    setProgress(null)
    if (added > 0) toast.success(added === 1 ? 'Файл добавлен к задаче' : `Файлов добавлено: ${added}`)
  }

  return { add, progress }
}

/** Файлы задачи плашками; пустого раздела нет — добавляют кнопкой внизу или перетаскиванием. */
export function TaskFilesList({ taskId, canEdit }: { taskId: string; canEdit: boolean }) {
  const { data, error } = useTaskFiles(taskId)
  const { remove } = useTaskFileMutations(taskId)
  const [photoId, setPhotoId] = useState<string | null>(null)
  const [pdfId, setPdfId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<TaskFile | null>(null)
  const files = data ?? []

  if (error) {
    return <p className="text-sm text-destructive">{getErrorMessage(error)}</p>
  }
  if (files.length === 0) {
    return null
  }

  const photos = files.flatMap((file) =>
    docKind(file.name) === 'photo' && file.url ? [{ id: file.id, src: file.url, alt: file.name, title: file.name }] : [],
  )
  const pdfs = files.flatMap((file) =>
    docKind(file.name) === 'pdf' && file.url ? [{ id: file.id, src: file.url, title: file.name }] : [],
  )

  async function open(file: TaskFile) {
    if (photos.some((item) => item.id === file.id)) {
      setPhotoId(file.id)
      return
    }
    if (pdfs.some((item) => item.id === file.id)) {
      setPdfId(file.id)
      return
    }
    try {
      await downloadTaskFile(file)
    } catch (downloadError) {
      toast.error(getErrorMessage(downloadError))
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
        Файлы ({files.length})
      </span>
      <ul className="flex flex-wrap gap-2">
        {files.map((file) => {
          const colors = docColors(file.name)
          const plaque = (
            <button
              type="button"
              title={`${file.name}, ${formatFileSize(file.fileSize)}. Добавил ${file.createdByName || '—'}`}
              className="flex h-[30px] max-w-full items-stretch overflow-hidden rounded-[7px] border text-left text-[13px] font-medium hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              style={{ borderColor: colors.border, backgroundColor: colors.sheet }}
              onClick={() => void open(file)}
            >
              <span
                className="flex shrink-0 items-center px-2 text-[10px] font-bold text-white"
                style={{ backgroundColor: colors.badge }}
              >
                {docExtension(file.name).toUpperCase()}
              </span>
              <span className="flex min-w-0 items-center px-2.5">
                <span className="max-w-60 truncate">{docTitle(file.name)}</span>
              </span>
            </button>
          )
          return (
            <li key={file.id} className="group relative max-w-full">
              {docKind(file.name) === 'photo' && file.url ? (
                <ImageHoverPreview src={file.url} alt={file.name}>
                  {plaque}
                </ImageHoverPreview>
              ) : (
                plaque
              )}
              {canEdit ? (
                <button
                  type="button"
                  aria-label={`Удалить «${file.name}»`}
                  title="Удалить файл"
                  className="absolute -top-1.5 -right-1.5 z-[1] flex size-[18px] items-center justify-center rounded-full border bg-card text-destructive shadow-sm focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                  onClick={() => setDeleteTarget(file)}
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </li>
          )
        })}
      </ul>
      <ImageLightbox
        open={photoId !== null}
        onOpenChange={(next) => (next ? undefined : setPhotoId(null))}
        items={photos}
        index={Math.max(0, photos.findIndex((item) => item.id === photoId))}
        onIndexChange={(index) => setPhotoId(photos[index]?.id ?? null)}
      />
      <PdfViewer
        open={pdfId !== null}
        onOpenChange={(next) => (next ? undefined : setPdfId(null))}
        items={pdfs}
        index={Math.max(0, pdfs.findIndex((item) => item.id === pdfId))}
        onIndexChange={(index) => setPdfId(pdfs[index]?.id ?? null)}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Удалить файл"
        description={deleteTarget ? `«${deleteTarget.name}» будет удалён из задачи. Вернуть его нельзя.` : ''}
        confirmLabel="Удалить"
        isPending={remove.isPending}
        onOpenChange={(next) => (next ? undefined : setDeleteTarget(null))}
        onConfirm={async () => {
          if (!deleteTarget) return
          try {
            await remove.mutateAsync(deleteTarget.id)
            toast.success('Файл удалён')
            setDeleteTarget(null)
          } catch (removeError) {
            toast.error(getErrorMessage(removeError))
          }
        }}
      />
    </div>
  )
}
