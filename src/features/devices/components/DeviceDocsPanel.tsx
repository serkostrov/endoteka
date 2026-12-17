import { useMemo, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useQueries } from '@tanstack/react-query'
import {
  ChevronRight,
  Download,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  Pencil,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { ErrorState } from '@/components/shared/ErrorState'
import { ImageLightbox } from '@/components/shared/ImageLightbox'
import { LoadingState } from '@/components/shared/LoadingState'
import { PdfViewer } from '@/components/shared/PdfViewer'
import { SearchInput } from '@/components/shared/SearchInput'
import { ThumbImage } from '@/components/shared/ThumbImage'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCurrentUser, useHasPermission } from '@/features/auth'
import { ActivityFeedView, type FeedAttachment } from '@/features/orders/components/OrderActivityFeed'
import { getTask, type TaskListItem } from '@/features/tasks/services/tasks-service'
import { Permission } from '@/lib/constants/permissions'
import { TaskJournalEvent } from '@/lib/constants/tasks'
import { getErrorMessage } from '@/lib/errors'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/utils/date'
import {
  DOC_FILE_ACCEPT,
  docColors,
  docExtension,
  docKind,
  docTitle,
  validateDocFile,
} from '@/lib/utils/doc-files'
import { formatFileSize } from '@/lib/utils/file'

import { useFileSelection } from '../hooks/use-file-selection'
import { useDeviceDocMutations, useDeviceDocUrls, useDeviceDocs } from '../hooks/use-device-docs'
import {
  downloadDeviceDoc,
  type DeviceDocFile,
  type DeviceDocFolder,
  type DeviceDocUrl,
  type DeviceDocs,
  type DocsScope,
} from '../services/device-docs-service'

type DocsView = 'icons' | 'list'
type Entry = { kind: 'folder'; folder: DeviceDocFolder } | { kind: 'file'; file: DeviceDocFile }
type MenuState = { x: number; y: number; entry: Entry | null }
type NameDialog = { mode: 'create' } | { mode: 'rename'; entry: Entry }

/** Метка «тащим файл внутри окна» — чтобы отличить от файла с компьютера. */
const INNER_DRAG = 'application/x-endoteka-doc'
const ROOT = 'root'

/** Права и слова двух разделов: документация модели и файлы контакта. */
const SCOPES = {
  model: {
    editPermission: Permission.DevicesEditModels,
    taskTarget: (name: string) => `К технической документации ${name}`,
    deleteScope: ' у всех приборов этой модели',
  },
  customer: {
    editPermission: Permission.CustomersUpdate,
    taskTarget: (name: string) => `К файлам ${name}`,
    deleteScope: '',
  },
} as const

/** Техническая документация модели или файлы контакта: слева файлы и папки, справа история. */
export function DeviceDocsPanel({
  scope = 'model',
  itemId,
  name,
  active,
  className,
}: {
  scope?: DocsScope
  itemId: string
  /** Название модели или контакта — для подписи задач. */
  name: string
  /** Высота, если шапка окна выше обычной. */
  className?: string
  active: boolean
}) {
  const docsQuery = useDeviceDocs(scope, itemId, active)
  const docs = docsQuery.data
  const urlsQuery = useDeviceDocUrls(scope, active ? docs?.files : undefined)

  if (docsQuery.isLoading) {
    return <LoadingState label="Загрузка документации" className="min-h-40" />
  }
  if (!docs) {
    return <ErrorState description={getErrorMessage(docsQuery.error)} />
  }
  const urls = urlsQuery.data ?? {}

  return (
    // -mr-9: правый край — на линии крестика и корзины, поле файлов шире.
    <div
      className={cn(
        '-mr-9 grid gap-4 lg:h-[calc(100dvh-10.25rem)] lg:min-h-[30rem] lg:grid-cols-[minmax(0,1fr)_22.5rem]',
        className,
      )}
    >
      <DocsFiles key={docs.ownerId} scope={scope} docs={docs} urls={urls} />
      <div className="h-[32rem] min-h-0 overflow-hidden rounded-xl border lg:h-auto">
        <DocsHistory scope={scope} docs={docs} urls={urls} name={name} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Файлы и папки
// ---------------------------------------------------------------------------

function DocsFiles({
  scope,
  docs,
  urls,
}: {
  scope: DocsScope
  docs: DeviceDocs
  urls: Record<string, DeviceDocUrl>
}) {
  const canEdit = useHasPermission(SCOPES[scope].editPermission)
  const user = useCurrentUser()
  const { upload, createFolder, rename, move, remove } = useDeviceDocMutations(scope, docs.ownerId)
  const [view, setView] = useDocsView(user?.id)
  const [openedFolderId, setOpenedFolderId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [nameDialog, setNameDialog] = useState<NameDialog | null>(null)
  const [moveTargets, setMoveTargets] = useState<DeviceDocFile[] | null>(null)
  const [deleteFiles, setDeleteFiles] = useState<DeviceDocFile[] | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Entry | null>(null)
  const [photoId, setPhotoId] = useState<string | null>(null)
  const [pdfId, setPdfId] = useState<string | null>(null)
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const dragDepth = useRef(0)
  const picker = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const { selectedIds, box, startMarquee, select, clear, wasMarquee } = useFileSelection(scroller)
  const [busy, setBusy] = useState(false)

  const foldersById = useMemo(() => new Map(docs.folders.map((folder) => [folder.id, folder])), [docs.folders])
  // Открытую папку мог удалить другой сотрудник — тогда показываем корень.
  const folder = openedFolderId ? (foldersById.get(openedFolderId) ?? null) : null
  const folderId = folder?.id ?? null
  const path = folderPath(folder, foldersById)
  const query = search.trim().toLowerCase()

  const entries = useMemo<Entry[]>(() => {
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'ru', { numeric: true })
    const folders = docs.folders
      .filter((row) => (query ? row.name.toLowerCase().includes(query) : row.parentId === folderId))
      .sort(byName)
    const files = docs.files
      .filter((row) => (query ? row.name.toLowerCase().includes(query) : row.folderId === folderId))
      .sort(byName)
    return [
      ...folders.map((row) => ({ kind: 'folder' as const, folder: row })),
      ...files.map((row) => ({ kind: 'file' as const, file: row })),
    ]
  }, [docs, folderId, query])

  const shownFiles = entries.flatMap((entry) => (entry.kind === 'file' ? [entry.file] : []))
  // Выделение живёт только у видимых файлов: ушли в другую папку — оно снято.
  const selectedFiles = shownFiles.filter((file) => selectedIds.has(file.id))
  const photos = shownFiles.flatMap((file) => {
    const url = urls[file.id]?.url
    return docKind(file.name) === 'photo' && url ? [{ id: file.id, src: url, alt: file.name, title: file.name }] : []
  })
  const pdfs = shownFiles.flatMap((file) => {
    const url = urls[file.id]?.url
    return docKind(file.name) === 'pdf' && url ? [{ id: file.id, src: url, title: file.name }] : []
  })

  function openEntry(entry: Entry) {
    if (entry.kind === 'folder') {
      setSearch('')
      setOpenedFolderId(entry.folder.id)
      return
    }
    const { file } = entry
    if (photos.some((item) => item.id === file.id)) setPhotoId(file.id)
    else if (pdfs.some((item) => item.id === file.id)) setPdfId(file.id)
    else void download(file)
  }

  async function download(file: DeviceDocFile) {
    try {
      await downloadDeviceDoc(scope, file)
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  async function addFiles(files: File[], targetId: string | null) {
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
    setUploading({ done: 0, total: valid.length })
    for (const [index, file] of valid.entries()) {
      try {
        await upload.mutateAsync({ file, folderId: targetId })
        added += 1
      } catch (error) {
        toast.error(`${file.name}: ${getErrorMessage(error)}`)
      }
      setUploading({ done: index + 1, total: valid.length })
    }
    setUploading(null)
    if (added > 0) toast.success(added === 1 ? 'Файл добавлен' : `Добавлено: ${filesCount(added)}`)
  }

  async function moveFiles(ids: string[], targetId: string | null) {
    const files = docs.files.filter((row) => ids.includes(row.id) && row.folderId !== targetId)
    const moved = await forEachFile(files, (file) => move.mutateAsync({ fileId: file.id, folderId: targetId }))
    setMoveTargets(null)
    if (moved === 0) return
    const name = targetId ? foldersById.get(targetId)?.name : null
    const what = moved === 1 ? 'Файл перемещён' : `Перемещено: ${filesCount(moved)}`
    toast.success(`${what} ${name ? `в папку «${name}»` : 'из папки'}`)
  }

  async function removeFiles(files: DeviceDocFile[]) {
    const removed = await forEachFile(files, (file) => remove.mutateAsync({ kind: 'file', id: file.id }))
    setDeleteFiles(null)
    if (removed > 0) toast.success(`Удалено: ${filesCount(removed)}`)
  }

  /** Действие по очереди для каждого файла; возвращает, сколько получилось. */
  async function forEachFile(files: DeviceDocFile[], action: (file: DeviceDocFile) => Promise<unknown>) {
    let done = 0
    setBusy(true)
    for (const file of files) {
      try {
        await action(file)
        done += 1
      } catch (error) {
        toast.error(`${file.name}: ${getErrorMessage(error)}`)
      }
    }
    setBusy(false)
    clear()
    return done
  }

  /** Бросили на поле или на папку: файлы с компьютера добавляем, свои — перемещаем. */
  function handleDrop(event: DragEvent, targetId: string | null) {
    event.preventDefault()
    event.stopPropagation()
    dragDepth.current = 0
    setDragOver(false)
    if (!canEdit) return
    const inner = event.dataTransfer.getData(INNER_DRAG)
    if (inner) {
      void moveFiles(inner.split(','), targetId)
      return
    }
    const files = Array.from(event.dataTransfer.files)
    if (files.length > 0) void addFiles(files, targetId)
  }

  function openMenu(event: MouseEvent, entry: Entry | null) {
    event.preventDefault()
    event.stopPropagation()
    // Пустое место у того, кто только смотрит: показывать нечего.
    if (!entry && !canEdit) return
    // Правая кнопка по невыделенному — как в Windows: прежнее выделение снимается.
    if (entry?.kind !== 'file' || !selectedIds.has(entry.file.id)) clear()
    setMenu({ x: event.clientX, y: event.clientY, entry })
  }

  /** Обычное нажатие открывает; с Ctrl или Shift — выделяет. */
  function clickEntry(event: MouseEvent, entry: Entry) {
    if (wasMarquee()) return
    if (entry.kind === 'file' && (event.ctrlKey || event.metaKey || event.shiftKey)) {
      select(entry.file.id, shownFiles.map((file) => file.id), event.shiftKey)
      return
    }
    clear()
    openEntry(entry)
  }

  /** Тянут выделенный файл — едут все выделенные, иначе только он. */
  function dragFiles(entry: Entry) {
    if (entry.kind !== 'file') return []
    return selectedIds.has(entry.file.id) ? selectedFiles : [entry.file]
  }

  const entryProps = (entry: Entry) => ({
    entry,
    url: entry.kind === 'file' ? urls[entry.file.id] : undefined,
    count: entry.kind === 'folder' ? folderFiles(entry.folder.id, docs).length : 0,
    place: query ? entryPlace(entry, foldersById) : '',
    canEdit,
    selected:
      (entry.kind === 'file' && selectedIds.has(entry.file.id)) ||
      (menu?.entry ? entryId(menu.entry) === entryId(entry) : false),
    dragFiles: dragFiles(entry),
    onOpen: (event: MouseEvent) => clickEntry(event, entry),
    onMenu: (event: MouseEvent) => openMenu(event, entry),
    onDropInto: entry.kind === 'folder' ? (event: DragEvent) => handleDrop(event, entry.folder.id) : undefined,
  })

  const menuEntry = menu?.entry ?? null
  const menuFiles = menuEntry?.kind === 'file' && selectedIds.has(menuEntry.file.id) ? selectedFiles : []

  return (
    <section
      aria-label="Файлы"
      className={cn(
        'relative flex min-h-[26rem] min-w-0 flex-col gap-4 rounded-xl border bg-card p-4 lg:min-h-0',
        dragOver && 'border-primary bg-[#F0F6FF] outline-2 outline-primary outline-dashed',
      )}
      onPointerDown={startMarquee}
      onContextMenu={(event) => openMenu(event, null)}
      onDragEnter={(event) => {
        if (!canEdit || !event.dataTransfer.types.includes('Files')) return
        dragDepth.current += 1
        setDragOver(true)
      }}
      onDragLeave={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragOver(false)
      }}
      onDragOver={(event) => {
        // Без этого браузер откроет брошенный файл вместо CRM.
        if (event.dataTransfer.types.includes('Files')) event.preventDefault()
      }}
      onDrop={(event) => handleDrop(event, folderId)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          label="Найти файл"
          placeholder="Найти файл"
          className="mr-auto w-auto max-w-52 min-w-36 flex-1 basis-36"
        />
        <div className="flex rounded-lg bg-[#E9ECEF] p-0.5" role="group" aria-label="Вид">
          <ViewButton active={view === 'icons'} icon={<LayoutGrid className="size-4" />} onClick={() => setView('icons')}>
            Значки
          </ViewButton>
          <ViewButton active={view === 'list'} icon={<List className="size-4" />} onClick={() => setView('list')}>
            Список
          </ViewButton>
        </div>
        {canEdit ? (
          <>
            <Button type="button" variant="outline" onClick={() => setNameDialog({ mode: 'create' })}>
              <FolderPlus className="size-4" />
              Создать папку
            </Button>
            <Button type="button" disabled={Boolean(uploading)} onClick={() => picker.current?.click()}>
              <Upload className="size-4" />
              {uploading ? `Загрузка ${uploading.done} из ${uploading.total}` : 'Добавить файлы'}
            </Button>
            <input
              ref={picker}
              type="file"
              multiple
              accept={DOC_FILE_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-label="Добавить файлы"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? [])
                event.target.value = ''
                void addFiles(files, folderId)
              }}
            />
          </>
        ) : null}
      </div>

      {path.length > 0 && !query ? (
        <nav aria-label="Путь" className="flex flex-wrap items-center gap-1 text-sm">
          <PathStep onOpen={() => setOpenedFolderId(null)} onDrop={(event) => handleDrop(event, null)}>
            Все файлы
          </PathStep>
          {path.map((step, index) => (
            <span key={step.id} className="flex items-center gap-1">
              <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
              {index === path.length - 1 ? (
                <span className="px-1 font-semibold">{step.name}</span>
              ) : (
                <PathStep onOpen={() => setOpenedFolderId(step.id)} onDrop={(event) => handleDrop(event, step.id)}>
                  {step.name}
                </PathStep>
              )}
            </span>
          ))}
        </nav>
      ) : null}

      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto select-none">
        {box ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-10 rounded-[3px] border border-primary bg-primary/10"
            style={box}
          />
        ) : null}
        {entries.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {query
              ? 'Ничего не найдено'
              : canEdit
                ? 'Здесь пусто. Перетащите файлы сюда или нажмите «Добавить файлы».'
                : 'Документов пока нет'}
          </p>
        ) : view === 'icons' ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-x-3 gap-y-4">
            {entries.map((entry) => (
              <EntryIcon key={entryId(entry)} {...entryProps(entry)} />
            ))}
          </ul>
        ) : (
          <table className="w-full table-fixed text-sm">
            <colgroup>
              <col />
              <col className="w-24" />
              <col className="hidden w-40 sm:table-column" />
              <col className="w-20" />
            </colgroup>
            <thead>
              <tr className="border-b text-left text-xs font-semibold text-[#495057]">
                <th className="px-2 py-2 font-semibold">Название</th>
                <th className="px-2 py-2 font-semibold">Размер</th>
                <th className="hidden px-2 py-2 font-semibold sm:table-cell">Добавил</th>
                <th className="px-2 py-2 text-right font-semibold">Дата</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <EntryRow key={entryId(entry)} {...entryProps(entry)} />
              ))}
            </tbody>
          </table>
        )}
      </div>

      {dragOver ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-8 text-center text-[15px] font-semibold text-[#174EA6]">
          Отпустите, чтобы добавить{folder && !query ? ` в папку «${folder.name}»` : ''}
        </p>
      ) : null}

      {/* Меню правой кнопки: якорь — точка под курсором. */}
      <DropdownMenu open={Boolean(menu)} onOpenChange={(open) => (open ? undefined : setMenu(null))}>
        {menu
          ? createPortal(
              <DropdownMenuTrigger asChild>
                <span aria-hidden="true" className="pointer-events-none fixed size-0" style={{ left: menu.x, top: menu.y }} />
              </DropdownMenuTrigger>,
              document.body,
            )
          : null}
        <DropdownMenuContent align="start" sideOffset={2} className="w-60" onContextMenu={(event) => event.preventDefault()}>
          {menuFiles.length > 1 ? (
            <>
              <DropdownMenuItem onSelect={() => void forEachFile(menuFiles, (file) => downloadDeviceDoc(scope, file))}>
                <Download />
                Скачать ({filesCount(menuFiles.length)})
              </DropdownMenuItem>
              {canEdit && docs.folders.length > 0 ? (
                <DropdownMenuItem onSelect={() => setMoveTargets(menuFiles)}>
                  <FolderInput />
                  Переместить ({filesCount(menuFiles.length)})
                </DropdownMenuItem>
              ) : null}
              {canEdit ? (
                <DropdownMenuItem variant="destructive" onSelect={() => setDeleteFiles(menuFiles)}>
                  <Trash2 />
                  Удалить ({filesCount(menuFiles.length)})
                </DropdownMenuItem>
              ) : null}
            </>
          ) : menuEntry ? (
            <>
              <DropdownMenuItem onSelect={() => openEntry(menuEntry)}>
                <FolderOpen />
                Открыть
              </DropdownMenuItem>
              {menuEntry.kind === 'file' ? (
                <DropdownMenuItem onSelect={() => void download(menuEntry.file)}>
                  <Download />
                  Скачать
                </DropdownMenuItem>
              ) : null}
              {canEdit ? (
                <>
                  <DropdownMenuItem onSelect={() => setNameDialog({ mode: 'rename', entry: menuEntry })}>
                    <Pencil />
                    Переименовать
                  </DropdownMenuItem>
                  {menuEntry.kind === 'file' && docs.folders.length > 0 ? (
                    <DropdownMenuItem onSelect={() => setMoveTargets([menuEntry.file])}>
                      <FolderInput />
                      Переместить
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem variant="destructive" onSelect={() => setDeleteTarget(menuEntry)}>
                    <Trash2 />
                    {menuEntry.kind === 'folder' ? 'Удалить папку' : 'Удалить'}
                  </DropdownMenuItem>
                </>
              ) : null}
            </>
          ) : (
            <>
              <DropdownMenuItem onSelect={() => setNameDialog({ mode: 'create' })}>
                <FolderPlus />
                Создать папку
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => picker.current?.click()}>
                <Upload />
                Добавить файлы
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {nameDialog ? (
        <NameDialogView
          dialog={nameDialog}
          pending={createFolder.isPending || rename.isPending}
          onClose={() => setNameDialog(null)}
          onSave={async (name) => {
            if (nameDialog.mode === 'create') {
              await createFolder.mutateAsync({ parentId: query ? null : folderId, name })
            } else {
              await rename.mutateAsync({ kind: nameDialog.entry.kind, id: entryId(nameDialog.entry), name })
            }
            setNameDialog(null)
          }}
        />
      ) : null}
      <ConfirmDialog
        open={Boolean(deleteFiles)}
        title="Удалить файлы"
        description={
          deleteFiles
            ? `Выбрано: ${filesCount(deleteFiles.length)}. Они будут удалены${SCOPES[scope].deleteScope}. Вернуть нельзя.`
            : ''
        }
        confirmLabel="Удалить"
        isPending={busy}
        onOpenChange={(open) => (open ? undefined : setDeleteFiles(null))}
        onConfirm={() => void removeFiles(deleteFiles ?? [])}
      />
      {moveTargets ? (
        <MoveDialog
          files={moveTargets}
          folders={docs.folders}
          foldersById={foldersById}
          pending={busy}
          onClose={() => setMoveTargets(null)}
          onMove={(targetId) => void moveFiles(moveTargets.map((file) => file.id), targetId)}
        />
      ) : null}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'folder' ? 'Удалить папку' : 'Удалить файл'}
        description={deleteTarget ? deleteText(deleteTarget, docs, SCOPES[scope].deleteScope) : ''}
        confirmLabel="Удалить"
        isPending={remove.isPending}
        onOpenChange={(open) => (open ? undefined : setDeleteTarget(null))}
        onConfirm={async () => {
          if (!deleteTarget) return
          try {
            await remove.mutateAsync({ kind: deleteTarget.kind, id: entryId(deleteTarget) })
            toast.success(deleteTarget.kind === 'folder' ? 'Папка удалена' : 'Файл удалён')
            setDeleteTarget(null)
          } catch (error) {
            toast.error(getErrorMessage(error))
          }
        }}
      />
      <ImageLightbox
        open={photoId !== null}
        onOpenChange={(open) => (open ? undefined : setPhotoId(null))}
        items={photos}
        index={Math.max(0, photos.findIndex((item) => item.id === photoId))}
        onIndexChange={(index) => setPhotoId(photos[index]?.id ?? null)}
      />
      <PdfViewer
        open={pdfId !== null}
        onOpenChange={(open) => (open ? undefined : setPdfId(null))}
        items={pdfs}
        index={Math.max(0, pdfs.findIndex((item) => item.id === pdfId))}
        onIndexChange={(index) => setPdfId(pdfs[index]?.id ?? null)}
      />
    </section>
  )
}

type EntryViewProps = {
  entry: Entry
  url: DeviceDocUrl | undefined
  /** Сколько файлов в папке вместе с вложенными. */
  count: number
  /** При поиске — в какой папке лежит. */
  place: string
  canEdit: boolean
  selected: boolean
  /** Какие файлы поедут, если потянуть за этот. */
  dragFiles: DeviceDocFile[]
  onOpen: (event: MouseEvent) => void
  onMenu: (event: MouseEvent) => void
  onDropInto?: (event: DragEvent) => void
}

/** Общее для значка и строки: перетаскивание файла и подсветка папки под курсором. */
function useEntryDrag({ entry, canEdit, dragFiles, onDropInto }: EntryViewProps) {
  const [over, setOver] = useState(false)
  return {
    over,
    canDrag: canEdit && entry.kind === 'file',
    drag: {
      onDragStart: (event: DragEvent) => {
        if (dragFiles.length === 0) return
        event.dataTransfer.setData(INNER_DRAG, dragFiles.map((file) => file.id).join(','))
        event.dataTransfer.effectAllowed = 'move'
        if (dragFiles.length > 1) setDragLabel(event, filesCount(dragFiles.length))
      },
      onDragOver: (event: DragEvent) => {
        if (!onDropInto || !canEdit) return
        event.preventDefault()
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: onDropInto
        ? (event: DragEvent) => {
            setOver(false)
            onDropInto(event)
          }
        : undefined,
    },
  }
}

function EntryIcon(props: EntryViewProps) {
  const { entry, url, count, place, selected, onOpen, onMenu } = props
  const { over, canDrag, drag } = useEntryDrag(props)
  const name = entry.kind === 'folder' ? entry.folder.name : docTitle(entry.file.name)
  const note = entry.kind === 'folder' ? (count ? filesCount(count) : 'Пусто') : formatFileSize(entry.file.fileSize)
  return (
    <li
      {...drag}
      draggable={canDrag}
      data-doc-grab
      data-doc-file={entry.kind === 'file' ? entry.file.id : undefined}
      onContextMenu={onMenu}
    >
      <button
        type="button"
        className={cn(
          'flex w-full flex-col items-center gap-1.5 rounded-lg p-2 text-center hover:bg-[#F1F3F5] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          (selected || over) && 'bg-[#E7F0FB] hover:bg-[#E7F0FB]',
        )}
        title={entry.kind === 'folder' ? entry.folder.name : entry.file.name}
        onClick={onOpen}
      >
        <span className="flex h-[52px] items-center justify-center">
          {entry.kind === 'folder' ? (
            <Folder className="size-12 fill-[#F3D386] text-[#A87B1F]" strokeWidth={1.25} aria-hidden="true" />
          ) : url?.url && docKind(entry.file.name) === 'photo' ? (
            <ThumbImage thumb={url.thumbUrl} full={url.url} className="h-[52px] w-16 rounded-md object-cover" />
          ) : (
            <FileSheetIcon name={entry.file.name} />
          )}
        </span>
        <span className="line-clamp-2 w-full text-[13px] leading-[18px] font-medium break-words">{name}</span>
        <span className="text-xs text-muted-foreground">{place || note}</span>
      </button>
    </li>
  )
}

function EntryRow(props: EntryViewProps) {
  const { entry, count, place, selected, onOpen, onMenu } = props
  const { over, canDrag, drag } = useEntryDrag(props)
  const row = entry.kind === 'folder' ? entry.folder : entry.file
  return (
    <tr
      {...drag}
      // Невыделенную строку тянут за название, а с остальной её части начинается рамка выделения.
      draggable={canDrag && selected}
      data-doc-grab={selected || undefined}
      data-doc-file={entry.kind === 'file' ? entry.file.id : undefined}
      className={cn('cursor-pointer border-b last:border-b-0 hover:bg-[#F8F9FA]', (selected || over) && 'bg-[#E7F0FB] hover:bg-[#E7F0FB]')}
      onClick={onOpen}
      onContextMenu={onMenu}
    >
      <td className="px-2 py-2">
        <span className="inline-flex max-w-full min-w-0 items-center gap-2.5" draggable={canDrag} data-doc-grab>
          <span className="flex w-10 shrink-0 justify-center">
            {entry.kind === 'folder' ? (
              <Folder className="size-6 fill-[#F3D386] text-[#A87B1F]" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <TypeBadge name={entry.file.name} />
            )}
          </span>
          <span className="min-w-0">
            <button
              type="button"
              className="block max-w-full truncate text-left font-semibold focus-visible:underline focus-visible:outline-none"
              title={row.name}
              onClick={(event) => {
                event.stopPropagation()
                onOpen(event)
              }}
            >
              {entry.kind === 'folder' ? row.name : docTitle(row.name)}
            </button>
            {place ? <span className="block truncate text-xs text-muted-foreground">{place}</span> : null}
          </span>
        </span>
      </td>
      <td className="px-2 py-2 whitespace-nowrap text-[#495057]">
        {entry.kind === 'folder' ? (count ? filesCount(count) : 'Пусто') : formatFileSize(entry.file.fileSize)}
      </td>
      <td className="hidden truncate px-2 py-2 text-[#495057] sm:table-cell" title={row.createdByName}>
        {row.createdByName}
      </td>
      <td className="px-2 py-2 text-right whitespace-nowrap text-[#495057] tabular-nums">{formatDate(row.createdAt)}</td>
    </tr>
  )
}

function ViewButton({
  active,
  icon,
  onClick,
  children,
}: {
  active: boolean
  icon: ReactNode
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium',
        active ? 'bg-card text-foreground shadow-xs' : 'text-[#495057] hover:text-foreground',
      )}
      onClick={onClick}
    >
      {icon}
      {children}
    </button>
  )
}

function PathStep({ onOpen, onDrop, children }: { onOpen: () => void; onDrop: (event: DragEvent) => void; children: string }) {
  return (
    <button
      type="button"
      className="rounded-md px-1 py-0.5 text-primary hover:underline"
      onClick={onOpen}
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
    >
      {children}
    </button>
  )
}

function TypeBadge({ name }: { name: string }) {
  return (
    <span
      className="rounded-[4px] px-1.5 py-0.5 text-[10px] leading-[14px] font-bold text-white"
      style={{ backgroundColor: docColors(name).badge }}
    >
      {docExtension(name).toUpperCase()}
    </span>
  )
}

function FileSheetIcon({ name }: { name: string }) {
  const colors = docColors(name)
  return (
    <span
      className="flex h-[52px] w-11 items-end justify-center rounded-md border pb-1.5"
      style={{ backgroundColor: colors.sheet, borderColor: colors.border }}
    >
      <TypeBadge name={name} />
    </span>
  )
}

// ---------------------------------------------------------------------------
// Окошки
// ---------------------------------------------------------------------------

function NameDialogView({
  dialog,
  pending,
  onClose,
  onSave,
}: {
  dialog: NameDialog
  pending: boolean
  onClose: () => void
  onSave: (name: string) => Promise<void>
}) {
  const file = dialog.mode === 'rename' && dialog.entry.kind === 'file' ? dialog.entry.file : null
  const initial =
    dialog.mode === 'create' ? '' : dialog.entry.kind === 'folder' ? dialog.entry.folder.name : docTitle(dialog.entry.file.name)
  const [name, setName] = useState(initial)
  const [error, setError] = useState('')
  const trimmed = name.trim()

  async function submit() {
    if (!trimmed) return
    if (trimmed === initial) {
      onClose()
      return
    }
    try {
      const extension = file ? docExtension(file.name) : ''
      await onSave(extension ? `${trimmed}.${extension}` : trimmed)
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            event.stopPropagation()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>{dialog.mode === 'create' ? 'Новая папка' : 'Переименовать'}</DialogTitle>
            <DialogDescription className="sr-only">Введите название</DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Название"
            placeholder="Название"
            value={name}
            maxLength={150}
            autoFocus
            onFocus={(event) => event.target.select()}
            onChange={(event) => {
              setName(event.target.value)
              setError('')
            }}
          />
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Отмена
            </Button>
            <Button type="submit" disabled={!trimmed || pending}>
              {dialog.mode === 'create' ? 'Создать' : 'Сохранить'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function MoveDialog({
  files,
  folders,
  foldersById,
  pending,
  onClose,
  onMove,
}: {
  files: DeviceDocFile[]
  folders: DeviceDocFolder[]
  foldersById: Map<string, DeviceDocFolder>
  pending: boolean
  onClose: () => void
  onMove: (folderId: string | null) => void
}) {
  // Файлы при поиске могут лежать в разных папках — тогда заранее ничего не выбираем.
  const [first] = files
  const current = first && files.every((file) => file.folderId === first.folderId) ? (first.folderId ?? ROOT) : ''
  const [target, setTarget] = useState(current)
  const options = folders
    .map((folder) => ({ id: folder.id, label: folderPath(folder, foldersById).map((step) => step.name).join(' › ') }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru', { numeric: true }))
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{files.length > 1 ? 'Переместить файлы' : 'Переместить файл'}</DialogTitle>
          <DialogDescription>{files.length > 1 ? `Выбрано: ${filesCount(files.length)}` : first?.name}</DialogDescription>
        </DialogHeader>
        <Select value={target} onValueChange={setTarget}>
          <SelectTrigger className="w-full" aria-label="Папка">
            <SelectValue placeholder="Выберите папку" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ROOT}>Все файлы (без папки)</SelectItem>
            {options.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button
            type="button"
            disabled={pending || !target || target === current}
            onClick={() => onMove(target === ROOT ? null : target)}
          >
            Переместить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// История
// ---------------------------------------------------------------------------

function DocsHistory({
  scope,
  docs,
  urls,
  name,
}: {
  scope: DocsScope
  docs: DeviceDocs
  urls: Record<string, DeviceDocUrl>
  name: string
}) {
  const canEdit = useHasPermission(SCOPES[scope].editPermission)
  const canReadTasks = useHasPermission(Permission.TasksRead)
  const { upload, remove, comment, setCommentDeleted, linkTask } = useDeviceDocMutations(scope, docs.ownerId)

  const taskIds = useMemo(
    () => [
      ...new Set(
        docs.events.flatMap((event) => {
          const payload = event.payload
          const id = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload.task_id : null
          return event.eventType === TaskJournalEvent.Created && typeof id === 'string' ? [id] : []
        }),
      ),
    ],
    [docs.events],
  )
  // Чужую или удалённую задачу сервер не отдаст — в истории останется только строка о ней.
  const tasks = useQueries({
    queries: taskIds.map((id) => ({
      queryKey: queryKeys.tasks.detail(id),
      queryFn: () => getTask(id),
      enabled: canReadTasks,
      retry: false,
    })),
    combine: (results) => results.flatMap((result): TaskListItem[] => (result.data ? [result.data] : [])),
  })
  const attachments = useMemo<FeedAttachment[]>(
    () =>
      docs.files.map((file) => ({
        id: file.id,
        kind: docKind(file.name),
        filePath: file.filePath,
        fileName: file.name,
        caption: '',
        url: null,
        createdAt: file.createdAt,
        signedUrl: urls[file.id]?.url,
        thumbUrl: urls[file.id]?.thumbUrl,
        createdBy: file.createdBy,
        deletable: canEdit,
      })),
    [docs.files, urls, canEdit],
  )
  const deletions = useMemo(
    () =>
      new Map(
        docs.events.flatMap((event) =>
          event.deletedAt ? [[event.id, { name: event.deletedByName, at: event.deletedAt }] as const] : [],
        ),
      ),
    [docs.events],
  )

  return (
    <ActivityFeedView
      orderId={docs.ownerId}
      taskContext="order"
      subtitle="Комментарии, файлы и задачи"
      events={docs.events}
      isLoading={false}
      error={null}
      attachments={attachments}
      pending={comment.isPending || upload.isPending}
      deleting={remove.isPending}
      onAddNote={(text) => comment.mutateAsync(text)}
      onUpload={(file) => upload.mutateAsync({ file, folderId: null })}
      onDeleteAttachment={(item) => remove.mutateAsync({ kind: 'file', id: item.id })}
      external={{
        onOpenFile: (item) =>
          void downloadDeviceDoc(scope, { filePath: item.filePath ?? '', name: item.fileName ?? 'Файл' }).catch((error) =>
            toast.error(getErrorMessage(error)),
          ),
        taskTarget: SCOPES[scope].taskTarget(name),
        tasks,
        deletions,
        deletingComment: setCommentDeleted.isPending,
        onDeleteComment: (eventId) => setCommentDeleted.mutateAsync({ eventId, deleted: true }),
        onRestoreComment: (eventId) => setCommentDeleted.mutateAsync({ eventId, deleted: false }),
        onTaskCreated: (taskId) => linkTask.mutateAsync(taskId),
        files: canEdit ? { accept: DOC_FILE_ACCEPT, validate: validateDocFile } : null,
      }}
    />
  )
}

// ---------------------------------------------------------------------------
// Мелочи
// ---------------------------------------------------------------------------

/** Подпись «3 файла» рядом с курсором, когда тянут несколько. */
function setDragLabel(event: DragEvent, label: string) {
  const node = document.createElement('div')
  node.textContent = label
  node.className = 'fixed -top-20 left-0 rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground'
  document.body.append(node)
  event.dataTransfer.setDragImage(node, -8, -8)
  window.setTimeout(() => node.remove(), 0)
}

const VIEW_STORAGE_PREFIX = 'endoteka:device-docs-view:'

/** Выбранный вид (значки или список) запоминается отдельно для каждого сотрудника. */
function useDocsView(userId: string | undefined) {
  const key = `${VIEW_STORAGE_PREFIX}${userId ?? 'anon'}`
  const [view, setView] = useState<DocsView>(() => {
    try {
      return window.localStorage.getItem(key) === 'list' ? 'list' : 'icons'
    } catch {
      return 'icons'
    }
  })
  function update(next: DocsView) {
    setView(next)
    try {
      window.localStorage.setItem(key, next)
    } catch {
      // Хранилище недоступно — вид просто не запомнится.
    }
  }
  return [view, update] as const
}

function entryId(entry: Entry) {
  return entry.kind === 'folder' ? entry.folder.id : entry.file.id
}

/** От верхней папки к этой. */
function folderPath(folder: DeviceDocFolder | null, byId: Map<string, DeviceDocFolder>) {
  const path: DeviceDocFolder[] = []
  let current = folder
  while (current && !path.includes(current)) {
    path.unshift(current)
    current = current.parentId ? (byId.get(current.parentId) ?? null) : null
  }
  return path
}

function entryPlace(entry: Entry, byId: Map<string, DeviceDocFolder>) {
  const parentId = entry.kind === 'folder' ? entry.folder.parentId : entry.file.folderId
  const parent = parentId ? (byId.get(parentId) ?? null) : null
  return parent ? `Папка: ${folderPath(parent, byId).map((step) => step.name).join(' › ')}` : ''
}

function folderFiles(folderId: string, docs: DeviceDocs): DeviceDocFile[] {
  return [
    ...docs.files.filter((file) => file.folderId === folderId),
    ...docs.folders.filter((row) => row.parentId === folderId).flatMap((row) => folderFiles(row.id, docs)),
  ]
}

function deleteText(entry: Entry, docs: DeviceDocs, where: string) {
  if (entry.kind === 'file') {
    return `«${entry.file.name}» будет удалён${where}. Вернуть его нельзя.`
  }
  const count = folderFiles(entry.folder.id, docs).length
  return count === 0
    ? `Папка «${entry.folder.name}» будет удалена.`
    : `Папка «${entry.folder.name}» и всё, что в ней (${filesCount(count)}), будут удалены${where}. Вернуть нельзя.`
}

function filesCount(count: number) {
  const tail = count % 100
  const last = count % 10
  if (tail >= 11 && tail <= 14) return `${count} файлов`
  if (last === 1) return `${count} файл`
  return last >= 2 && last <= 4 ? `${count} файла` : `${count} файлов`
}
