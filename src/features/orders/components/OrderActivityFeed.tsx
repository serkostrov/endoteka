import { format, isSameYear, isToday, isYesterday } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  Eye,
  EyeOff,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  ListTodo,
  Package,
  Pencil,
  SlidersHorizontal,
  Trash2,
  Warehouse,
} from 'lucide-react'
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { FileDropZone } from '@/components/shared/FileDropZone'
import { ImageHoverPreview, ImageLightbox, type ImageLightboxItem } from '@/components/shared/ImageLightbox'
import { LoadingState } from '@/components/shared/LoadingState'
import { PdfViewer } from '@/components/shared/PdfViewer'
import { ThumbImage } from '@/components/shared/ThumbImage'
import { showUndoToast } from '@/components/shared/UndoToast'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useHasPermission, useCurrentUser } from '@/features/auth'
import { hasRole } from '@/features/auth/permissions'
import { DiagnosticJournalEvent } from '@/features/diagnostics/constants'
import { useAddOrderJournalNote, useOrderJournal } from '@/features/diagnostics/hooks/use-diagnostics'
import {
  formatJournalEventBody,
  formatJournalValue,
  type OrderJournalEvent,
} from '@/features/diagnostics/services/diagnostics-service'
import { CreateTaskDialog } from '@/features/tasks/components/CreateTaskDialog'
import { TaskCompleteControl } from '@/features/tasks/components/TaskCompleteControl'
import { TaskDetailSheet } from '@/features/tasks/components/TaskDetailSheet'
import { useTasks } from '@/features/tasks/hooks/use-tasks'
import type { TaskListItem } from '@/features/tasks/services/tasks-service'
import { useEmployeeAvatars } from '@/features/users/hooks/use-users'
import { formatMoney } from '@/lib/constants/inventory'
import { OrderJournalEventType } from '@/lib/constants/orders'
import { Permission, Role } from '@/lib/constants/permissions'
import { TaskJournalEvent, taskPriorityLabels } from '@/lib/constants/tasks'
import { getErrorMessage } from '@/lib/errors'
import { toDate } from '@/lib/utils/date'
import { getInitials } from '@/lib/utils/initials'
import { cn } from '@/lib/utils'
import type { Json } from '@/types/database'

import {
  useCommentDeletions,
  useDeleteJournalComment,
  useRestoreJournalComment,
} from '../hooks/use-comment-deletions'
import { useCanDeleteFile } from '../hooks/use-order-rights'
import { useDeleteOrderAttachment, useOrderAttachments, useUploadOrderFile } from '../hooks/use-orders'
import { orderJournalEventTypeLabel } from '../lib/journal-labels'
import { JournalStatusChangeBody } from './OrderBadges'
import { OrderJournalComposer, type ComposerFileRules, type OrderJournalComposerHandle } from './OrderJournalComposer'

/*
 * История заказа в виде «мессенджера» (ТЗ от 11.12.2026, раздел 4).
 * Комментарии и фото — облачка; задачи — карточки; системные записи — полупрозрачные
 * карточки по центру; смена статуса — одна строка. Цветом — только статусы и деньги.
 */

/** Окно склейки: файлы с комментарием одного автора. */
const MESSAGE_BATCH_MS = 20_000
/** Окно склейки: запчасти/работы одного сотрудника «за один раз». */
const PARTS_BATCH_MS = 60_000
const PHOTO_PREVIEW_LIMIT = 3
const CHANGES_PREVIEW_LIMIT = 3

// ---------------------------------------------------------------------------
// Модель ленты
// ---------------------------------------------------------------------------

type FeedCategory = 'comments' | 'tasks' | 'changes' | 'parts' | 'statuses' | 'money'

const CATEGORY_ORDER: FeedCategory[] = ['comments', 'tasks', 'changes', 'parts', 'statuses', 'money']

const CATEGORY_LABELS: Record<FeedCategory, string> = {
  comments: 'Комментарии и фото',
  tasks: 'Задачи',
  changes: 'Изменения',
  parts: 'Запчасти и работы',
  statuses: 'Статусы',
  money: 'Сумма',
}

type PartsMode = 'added' | 'consumed' | 'returned'

type FeedItem =
  | {
      kind: 'message'
      key: string
      head: OrderJournalEvent
      text: string
      /** Событие-комментарий, из которого взят текст (для удаления). */
      commentEvent: OrderJournalEvent | null
      attachmentEvents: OrderJournalEvent[]
    }
  | { kind: 'task'; key: string; event: OrderJournalEvent }
  | { kind: 'status'; key: string; event: OrderJournalEvent }
  | { kind: 'parts'; key: string; mode: PartsMode; events: OrderJournalEvent[] }
  | { kind: 'money'; key: string; events: OrderJournalEvent[] }
  | { kind: 'change'; key: string; event: OrderJournalEvent }
  | { kind: 'recommended'; key: string; event: OrderJournalEvent }
  | { kind: 'files'; key: string; events: OrderJournalEvent[] }
  | { kind: 'assembly'; key: string; event: OrderJournalEvent }

function itemCategory(item: FeedItem): FeedCategory {
  switch (item.kind) {
    case 'message':
      return 'comments'
    case 'task':
      return 'tasks'
    case 'status':
      return 'statuses'
    case 'parts':
    case 'recommended':
    case 'assembly':
      return 'parts'
    case 'money':
      return 'money'
    default:
      return 'changes'
  }
}

function itemHead(item: FeedItem): OrderJournalEvent | undefined {
  switch (item.kind) {
    case 'message':
      return item.head
    case 'parts':
    case 'money':
    case 'files':
      return item.events[0]
    default:
      return item.event
  }
}

// ---------------------------------------------------------------------------
// Аватары
// ---------------------------------------------------------------------------

type AvatarDirectory = Map<string, { name: string; url: string | null }>

const AvatarContext = createContext<AvatarDirectory>(new Map())

/** Открыть PDF во встроенном просмотрщике (по id вложения). */
const PdfOpenContext = createContext<(attachmentId: string) => void>(() => undefined)

/** Своё открытие файла вместо прямой ссылки (документация модели). */
const FileOpenContext = createContext<((item: FeedAttachment) => void) | undefined>(undefined)

/** Удаление комментариев: отметки «удалено», право удалить, запрос удаления. */
type CommentActions = {
  deletions: Map<string, { name: string; at: string }>
  canDelete: (event: OrderJournalEvent) => boolean
  requestDelete: (event: OrderJournalEvent) => void
}

const CommentActionsContext = createContext<CommentActions>({
  deletions: new Map(),
  canDelete: () => false,
  requestDelete: () => undefined,
})

/** Приглушённые пастельные пары «фон / текст» — у каждого сотрудника свой цвет. */
const AVATAR_PALETTE: [string, string][] = [
  ['#E4E9F0', '#3D5573'],
  ['#E9E8EE', '#55516A'],
  ['#F0E9E3', '#76583F'],
  ['#E4ECE7', '#3F5F4E'],
  ['#EDE6EA', '#6A4B5C'],
  ['#E6ECEF', '#3E5A66'],
  ['#EEEBE2', '#635A3D'],
]

const DEFAULT_AVATAR_COLORS: [string, string] = ['#E4E9F0', '#3D5573']

function paletteFor(key: string): [string, string] {
  let hash = 0
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) | 0
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length] ?? DEFAULT_AVATAR_COLORS
}

function ActorAvatar({
  actorId,
  name,
  size,
  className,
}: {
  actorId: string | null
  name: string
  size: 18 | 30
  className?: string
}) {
  const directory = useContext(AvatarContext)
  const known = actorId ? directory.get(actorId) : undefined
  const displayName = name || known?.name || 'Система'
  const [failed, setFailed] = useState(false)
  const photo = !failed ? known?.url : null
  const [bg, fg] = paletteFor(actorId || displayName)

  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={displayName}
          className={cn(
            'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold select-none ring-2 ring-white/80',
            size === 30 ? 'size-[30px] text-[11px]' : 'size-[18px] text-[8px]',
            className,
          )}
          style={photo ? undefined : { backgroundColor: bg, color: fg }}
        >
          {photo ? (
            <img src={photo} alt="" className="size-full object-cover" onError={() => setFailed(true)} />
          ) : (
            getInitials(displayName)
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="px-2 py-1 text-xs">
        {displayName}
      </TooltipContent>
    </Tooltip>
  )
}

// ---------------------------------------------------------------------------
// Основной компонент
// ---------------------------------------------------------------------------

type OrderActivityFeedProps = {
  orderId: string
  orderNumber?: string
  /** Скрыть внутренний заголовок (например, когда Sheet уже даёт title). */
  hideHeader?: boolean
}

export function OrderActivityFeed({ orderId, orderNumber, hideHeader = false }: OrderActivityFeedProps) {
  const historyQuery = useOrderJournal(orderId)
  const attachmentsQuery = useOrderAttachments(orderId)
  const addNote = useAddOrderJournalNote(orderId)
  const upload = useUploadOrderFile(orderId)
  const removeAttachment = useDeleteOrderAttachment(orderId)

  return (
    <ActivityFeedView
      orderId={orderId}
      orderNumber={orderNumber}
      hideHeader={hideHeader}
      taskContext="order"
      subtitle="События, фото, ссылки и задачи заказа"
      events={historyQuery.data}
      isLoading={historyQuery.isLoading}
      error={historyQuery.error}
      attachments={attachmentsQuery.data}
      pending={addNote.isPending || upload.isPending}
      deleting={removeAttachment.isPending}
      onAddNote={async (text) => {
        await addNote.mutateAsync(text)
      }}
      onUpload={async (file) => {
        await upload.mutateAsync({ file, caption: '' })
      }}
      onDeleteAttachment={async (item) => {
        await removeAttachment.mutateAsync({ id: item.id, filePath: item.filePath ?? null })
      }}
    />
  )
}

/** Вложение в ленте: общее для заказа и сборки. */
export type FeedAttachment = {
  id: string
  kind: 'photo' | 'pdf' | 'url' | 'file'
  filePath: string | null
  fileName: string | null
  caption: string
  url: string | null
  createdAt: string
  signedUrl?: string | null
  thumbUrl?: string | null
  createdBy?: string | null
  /** Можно ли удалить: если не указано, решают права на файлы заказа. */
  deletable?: boolean
}

/** Лента не заказа, а документации модели или файлов контакта: задачи и удаления комментариев приходят снаружи. */
export type ExternalFeedSource = {
  /** Открыть файл, который нельзя показать в окне (Word, Excel). */
  onOpenFile: (item: FeedAttachment) => void
  /** К чему привязываются задачи: «К файлам ООО «Клиника»». */
  taskTarget: string
  tasks: TaskListItem[]
  deletions: Map<string, { name: string; at: string }>
  deletingComment: boolean
  onDeleteComment: (eventId: string) => Promise<void>
  onRestoreComment: (eventId: string) => Promise<void>
  onTaskCreated: (taskId: string) => Promise<void>
  /** Нет — прикреплять файлы в истории нельзя. */
  files: ComposerFileRules | null
}

export type ActivityFeedViewProps = {
  orderId: string
  orderNumber?: string
  hideHeader?: boolean
  /** Задачи заказа или задачи сборки. */
  taskContext: 'order' | 'assembly'
  subtitle: string
  /** События от новых к старым (как отдаёт сервер). */
  events: OrderJournalEvent[] | undefined
  isLoading: boolean
  error: unknown
  attachments: FeedAttachment[] | undefined
  pending: boolean
  deleting: boolean
  onAddNote: (text: string) => Promise<void>
  onUpload: (file: File) => Promise<void>
  onDeleteAttachment: (item: FeedAttachment) => Promise<void>
  external?: ExternalFeedSource
}

/** Лента истории «мессенджер»: используется в заказе и в сборке. */
export function ActivityFeedView({
  orderId,
  orderNumber,
  hideHeader = false,
  taskContext,
  subtitle,
  events: rawEvents,
  isLoading,
  error,
  attachments,
  pending,
  deleting,
  onAddNote,
  onUpload,
  onDeleteAttachment,
  external,
}: ActivityFeedViewProps) {
  const user = useCurrentUser()
  const canWrite = useHasPermission(Permission.OrdersComment)
  // Чьи именно файлы — решает useCanDeleteFile у каждой плитки.
  const canDelete = canWrite || Boolean(external)
  const isDirector = hasRole(user, Role.Director)
  const deletionsQuery = useCommentDeletions(taskContext, external ? undefined : orderId)
  const deleteComment = useDeleteJournalComment(taskContext, orderId)
  const restoreComment = useRestoreJournalComment(taskContext, orderId)
  const [commentToDelete, setCommentToDelete] = useState<OrderJournalEvent | null>(null)
  const canCreateTask = useHasPermission(Permission.TasksCreate)
  const canReadTasks = useHasPermission(Permission.TasksRead)
  const avatarsQuery = useEmployeeAvatars()
  const tasksQuery = useTasks(
    {
      search: '',
      assigneeId: 'all',
      status: 'all',
      priority: 'all',
      due: 'all',
      linked: 'all',
      orderId,
      context: taskContext,
      page: 1,
      pageSize: 100,
    },
    canReadTasks && !external,
  )
  const composerRef = useRef<OrderJournalComposerHandle>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [createTaskOpen, setCreateTaskOpen] = useState(false)
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const [hidden, setHidden] = useHiddenCategories(user?.id)
  const [pdfIndex, setPdfIndex] = useState<number | null>(null)

  const events = useMemo(() => [...(rawEvents ?? [])].reverse(), [rawEvents])
  const tasks = useMemo(
    () => new Map((external?.tasks ?? tasksQuery.data?.items ?? []).map((task) => [task.id, task])),
    [external?.tasks, tasksQuery.data],
  )
  const attachmentsById = useMemo(
    () => new Map((attachments ?? []).map((item) => [item.id, item])),
    [attachments],
  )
  // Все PDF заказа по порядку — их можно листать в просмотрщике.
  const pdfItems = useMemo(
    () =>
      [...(attachments ?? [])]
        .filter((item) => item.kind === 'pdf' && item.signedUrl)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((item) => ({ id: item.id, src: item.signedUrl as string, title: item.fileName || item.caption || 'PDF' })),
    [attachments],
  )
  const openPdf = (attachmentId: string) => {
    const found = pdfItems.findIndex((item) => item.id === attachmentId)
    if (found >= 0) setPdfIndex(found)
  }
  const avatarDirectory = useMemo<AvatarDirectory>(
    () => new Map((avatarsQuery.data ?? []).map((row) => [row.id, { name: row.fullName, url: row.avatarUrl }])),
    [avatarsQuery.data],
  )
  const items = useMemo(() => buildFeedItems(events), [events])
  const commentActions = useMemo<CommentActions>(
    () => ({
      deletions:
        external?.deletions ??
        new Map(
          (deletionsQuery.data ?? []).map((row) => [row.eventId, { name: row.deletedByName, at: row.deletedAt }]),
        ),
      // Автор — своё (если может писать в историю), руководитель — любое.
      canDelete: (event) =>
        event.eventType === OrderJournalEventType.Comment &&
        (isDirector || (canWrite && Boolean(user?.id) && event.actorId === user?.id)),
      requestDelete: (event) => setCommentToDelete(event),
    }),
    [external?.deletions, deletionsQuery.data, isDirector, canWrite, user?.id],
  )
  const counts = useMemo(() => {
    const result: Record<FeedCategory, number> = {
      comments: 0,
      tasks: 0,
      changes: 0,
      parts: 0,
      statuses: 0,
      money: 0,
    }
    for (const item of items) {
      result[itemCategory(item)] += 1
    }
    return result
  }, [items])
  const visibleItems = useMemo(
    () => items.filter((item) => !hidden.has(itemCategory(item))),
    [items, hidden],
  )
  const days = useMemo(() => groupByDay(visibleItems), [visibleItems])

  useEffect(() => {
    const node = scrollerRef.current
    if (!node) {
      return
    }
    node.scrollTop = node.scrollHeight
  }, [days])

  async function handleDeleteAttachment(item: FeedAttachment) {
    await onDeleteAttachment(item)
    toast.success('Файл удалён')
  }

  if (isLoading) {
    return <LoadingState label="Загрузка событий" className="min-h-32" />
  }

  if (error) {
    return <ErrorState description={getErrorMessage(error)} />
  }

  const showComposer = canWrite || canCreateTask
  const filter = <HistoryFilter counts={counts} hidden={hidden} onChange={setHidden} />

  return (
    <PdfOpenContext.Provider value={openPdf}>
    <FileOpenContext.Provider value={external?.onOpenFile}>
    <CommentActionsContext.Provider value={commentActions}>
    <AvatarContext.Provider value={avatarDirectory}>
      <FileDropZone
        enabled={showComposer && external?.files !== null}
        onFiles={(files) => composerRef.current?.addFiles(files)}
        className="flex h-full min-h-0 flex-col bg-background text-[13px] leading-snug text-foreground"
      >
        {hideHeader ? (
          <div className="flex justify-end px-3 pt-2">{filter}</div>
        ) : (
          <div
            className={cn(
              'flex items-start justify-between gap-3 px-4 pt-4',
              // В документации история — отдельная карточка: белая шапка, под которую уходит лента.
              external ? 'border-b bg-card pb-3' : 'pb-2',
            )}
          >
            <div className="min-w-0">
              <p className="text-lg font-bold leading-tight">История</p>
              <p className="text-[13px] text-muted-foreground">{subtitle}</p>
            </div>
            {filter}
          </div>
        )}
        <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {events.length === 0 ? (
            <EmptyState
              className="border-0 bg-transparent py-8"
              title="Событий нет"
              description="Напишите комментарий, прикрепите фото или поставьте задачу."
            />
          ) : visibleItems.length === 0 ? (
            <EmptyState
              className="border-0 bg-transparent py-8"
              title="Ничего не найдено"
              description="Все типы событий скрыты фильтром."
            />
          ) : (
            <div className="flex flex-col gap-3">
              {days.map((day) => (
                <section key={day.key} className="flex flex-col gap-3" aria-label={day.label}>
                  <div className="flex justify-center">
                    <span className="rounded-full bg-card px-3 py-1 text-xs font-semibold text-muted-foreground shadow-[0_1px_2px_rgba(33,37,41,.06)]">
                      {day.label}
                    </span>
                  </div>
                  {day.items.map((item) => (
                    <FeedItemView
                      key={item.key}
                      item={item}
                      tasks={tasks}
                      attachmentsById={attachmentsById}
                      currentUserId={user?.id}
                      canDelete={canDelete}
                      deleting={deleting}
                      onDeleteAttachment={handleDeleteAttachment}
                      onOpenTask={(taskId) => setOpenTaskId(taskId)}
                    />
                  ))}
                </section>
              ))}
            </div>
          )}
        </div>
        {showComposer ? (
          <OrderJournalComposer
            ref={composerRef}
            pending={pending}
            fileRules={external ? external.files : undefined}
            onSubmit={async ({ text, files }) => {
              for (const file of files) {
                await onUpload(file)
              }
              if (text) {
                await onAddNote(text)
              }
            }}
            onCreateTask={canCreateTask ? () => setCreateTaskOpen(true) : undefined}
          />
        ) : null}
        {canCreateTask ? (
          <CreateTaskDialog
            open={createTaskOpen}
            onOpenChange={setCreateTaskOpen}
            presetOrderId={external ? undefined : orderId}
            presetOrderNumber={orderNumber}
            presetContext={taskContext}
            presetTarget={external?.taskTarget}
            onCreated={external?.onTaskCreated}
          />
        ) : null}
        <TaskDetailSheet
          taskId={openTaskId}
          open={Boolean(openTaskId)}
          onOpenChange={(open) => {
            if (!open) {
              setOpenTaskId(null)
            }
          }}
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
          open={Boolean(commentToDelete)}
          title="Удалить комментарий"
          description="Комментарий останется в истории зачёркнутым, с отметкой, кто и когда его удалил."
          confirmLabel="Удалить"
          isPending={deleteComment.isPending || Boolean(external?.deletingComment)}
          onOpenChange={(open) => {
            if (!open) {
              setCommentToDelete(null)
            }
          }}
          onConfirm={async () => {
            if (!commentToDelete) {
              return
            }
            try {
              const deleted = commentToDelete
              await (external ? external.onDeleteComment(deleted.id) : deleteComment.mutateAsync(deleted.id))
              setCommentToDelete(null)
              // 30 секунд на «Восстановить», как у выполненных задач.
              showUndoToast({
                heading: 'Комментарий удалён',
                title: deleted.summary,
                actionLabel: 'Восстановить',
                seconds: 30,
                onUndo: async () => {
                  try {
                    await (external ? external.onRestoreComment(deleted.id) : restoreComment.mutateAsync(deleted.id))
                    toast.success('Комментарий восстановлен')
                  } catch (error) {
                    toast.error(getErrorMessage(error))
                  }
                },
              })
            } catch (error) {
              toast.error(getErrorMessage(error))
            }
          }}
        />
      </FileDropZone>
    </AvatarContext.Provider>
    </CommentActionsContext.Provider>
    </FileOpenContext.Provider>
    </PdfOpenContext.Provider>
  )
}

// ---------------------------------------------------------------------------
// Фильтр
// ---------------------------------------------------------------------------

const FILTER_STORAGE_PREFIX = 'endoteka:order-history-hidden:'

function useHiddenCategories(userId: string | undefined) {
  const storageKey = `${FILTER_STORAGE_PREFIX}${userId ?? 'anon'}`
  const [state, setState] = useState<{ key: string; hidden: Set<FeedCategory> }>(() => ({
    key: storageKey,
    hidden: readHidden(storageKey),
  }))

  // Пользователь сменился (переключение аккаунта) — перечитываем его выбор.
  let hidden = state.hidden
  if (state.key !== storageKey) {
    hidden = readHidden(storageKey)
    setState({ key: storageKey, hidden })
  }

  function update(next: Set<FeedCategory>) {
    setState({ key: storageKey, hidden: next })
    try {
      window.localStorage.setItem(storageKey, JSON.stringify([...next]))
    } catch {
      // Хранилище недоступно — фильтр просто не запомнится.
    }
  }

  return [hidden, update] as const
}

function readHidden(storageKey: string): Set<FeedCategory> {
  try {
    const raw = window.localStorage.getItem(storageKey)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((value): value is FeedCategory => CATEGORY_ORDER.includes(value as FeedCategory)))
  } catch {
    return new Set()
  }
}

function HistoryFilter({
  counts,
  hidden,
  onChange,
}: {
  counts: Record<FeedCategory, number>
  hidden: Set<FeedCategory>
  onChange: (next: Set<FeedCategory>) => void
}) {
  const [open, setOpen] = useState(false)
  const filtered = hidden.size > 0

  function toggle(category: FeedCategory) {
    const next = new Set(hidden)
    if (next.has(category)) next.delete(category)
    else next.add(category)
    onChange(next)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Фильтр истории"
          title="Фильтр истории"
          aria-expanded={open}
          className={cn(
            'relative flex size-[38px] shrink-0 items-center justify-center rounded-[10px] border transition-colors',
            open
              ? 'border-[#343A40] bg-[#343A40] text-white'
              : 'border-[#DEE2E6] bg-card text-[#343A40] hover:bg-[#F8F9FA]',
          )}
        >
          <SlidersHorizontal className="size-[18px]" aria-hidden="true" />
          {filtered ? (
            <span
              className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary ring-2 ring-background"
              aria-hidden="true"
            />
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[19rem] rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Показывать в истории</p>
          <div className="flex items-center gap-1">
            <FilterIconButton
              label="Показать все"
              disabled={hidden.size === 0}
              onClick={() => onChange(new Set())}
            >
              <Eye className="size-4" aria-hidden="true" />
            </FilterIconButton>
            <FilterIconButton
              label="Скрыть все"
              disabled={hidden.size === CATEGORY_ORDER.length}
              onClick={() => onChange(new Set(CATEGORY_ORDER))}
            >
              <EyeOff className="size-4" aria-hidden="true" />
            </FilterIconButton>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {CATEGORY_ORDER.map((category) => {
            const on = !hidden.has(category)
            return (
              <button
                key={category}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(category)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors',
                  on
                    ? 'border-[#343A40] bg-[#343A40] text-white'
                    : 'border-[#CED4DA] bg-card text-foreground hover:bg-[#F8F9FA]',
                )}
              >
                {CATEGORY_LABELS[category]}
                <span className={cn('font-medium tabular-nums', on ? 'text-white/60' : 'text-muted-foreground')}>
                  {counts[category]}
                </span>
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function FilterIconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className="flex size-8 items-center justify-center rounded-lg border border-[#DEE2E6] bg-card text-[#343A40] transition-colors hover:bg-[#F1F3F5] disabled:cursor-default disabled:opacity-35 disabled:hover:bg-card"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="px-2 py-1 text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

// ---------------------------------------------------------------------------
// Элементы ленты
// ---------------------------------------------------------------------------

function FeedItemView({
  item,
  tasks,
  attachmentsById,
  currentUserId,
  canDelete,
  deleting,
  onDeleteAttachment,
  onOpenTask,
}: {
  item: FeedItem
  tasks: Map<string, TaskListItem>
  attachmentsById: Map<string, FeedAttachment>
  currentUserId: string | undefined
  canDelete: boolean
  deleting: boolean
  onDeleteAttachment: (item: FeedAttachment) => Promise<void>
  onOpenTask: (taskId: string) => void
}) {
  switch (item.kind) {
    case 'message': {
      const attachments = item.attachmentEvents
        .map((event) => attachmentsById.get(payloadString(event.payload, 'attachment_id') ?? ''))
        .filter((value): value is FeedAttachment => Boolean(value))
      if (!item.text && attachments.length === 0) {
        return null
      }
      return (
        <MessageBubble event={item.head} text={item.text} commentEvent={item.commentEvent}>
          {attachments.length > 0 ? (
            <BubbleAttachments
              attachments={attachments}
              canDelete={canDelete}
              deleting={deleting}
              onDelete={onDeleteAttachment}
            />
          ) : null}
        </MessageBubble>
      )
    }
    case 'task':
      return (
        <TaskEntry
          event={item.event}
          task={tasks.get(payloadString(item.event.payload, 'task_id') ?? '')}
          currentUserId={currentUserId}
          onOpen={onOpenTask}
        />
      )
    case 'status':
      return (
        <div className="flex flex-wrap items-center justify-center gap-2 px-2 text-xs">
          <ActorAvatar actorId={item.event.actorId} name={eventActorName(item.event)} size={18} />
          <JournalStatusChangeBody event={item.event} />
          <span className="text-muted-foreground tabular-nums">{timeOf(item.event.createdAt)}</span>
        </div>
      )
    case 'parts':
      return <PartsCard mode={item.mode} events={item.events} />
    case 'money':
      return <MoneyCard events={item.events} />
    case 'assembly':
      return <AssemblyChangeCard event={item.event} />
    default:
      return <ChangeCard event={item.event} />
    case 'files':
      return <FilesCard events={item.events} />
    case 'recommended':
      return <RecommendedCard event={item.event} />
  }
}

function MessageBubble({
  event,
  text,
  commentEvent,
  children,
}: {
  event: OrderJournalEvent
  text: string
  commentEvent: OrderJournalEvent | null
  children?: ReactNode
}) {
  const actions = useContext(CommentActionsContext)
  const deletion = commentEvent ? actions.deletions.get(commentEvent.id) : undefined
  const canDeleteText = Boolean(text && commentEvent && !deletion && actions.canDelete(commentEvent))

  return (
    <div className="flex items-end gap-2 pr-6">
      <ActorAvatar actorId={event.actorId} name={eventActorName(event)} size={30} className="mb-5" />
      <div className="flex min-w-0 flex-col gap-1">
        <div className="group relative min-w-0 rounded-[16px_16px_16px_4px] bg-card px-3.5 py-2.5 shadow-[0_1px_2px_rgba(33,37,41,.06)]">
          {text ? (
            <p
              className={cn(
                'text-[14.5px] leading-snug whitespace-pre-wrap break-words',
                deletion && 'text-muted-foreground line-through decoration-[#868E96]',
                canDeleteText && 'pr-5',
              )}
            >
              {text}
            </p>
          ) : null}
          {children ? <div className={cn(text && 'mt-2')}>{children}</div> : null}
          {canDeleteText && commentEvent ? (
            <button
              type="button"
              className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-100 transition-opacity hover:bg-[#FFF5F5] hover:text-destructive focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
              aria-label="Удалить комментарий"
              title="Удалить комментарий"
              onClick={() => actions.requestDelete(commentEvent)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <span className="pl-1 text-[11px] text-muted-foreground tabular-nums">
          {timeOf(event.createdAt)}
          {deletion ? (
            <span className="text-[#C92A2A]">
              {', удалено'}
              {deletion.name ? `, ${deletion.name}` : ''}
              {`, ${deletedAtLabel(deletion.at, event.createdAt)}`}
            </span>
          ) : null}
        </span>
      </div>
    </div>
  )
}

function SystemCard({
  icon,
  label,
  labelClassName,
  event,
  children,
}: {
  icon: ReactNode
  label: string
  labelClassName?: string
  event: OrderJournalEvent
  children: ReactNode
}) {
  return (
    <div className="mx-auto w-[88%] rounded-xl border border-dashed border-[#C3CAD2] bg-white/55 px-3.5 py-2.5">
      <div className="mb-1 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
        <span className={cn('flex items-center gap-1.5 font-semibold', labelClassName)}>
          {icon}
          {label}
        </span>
        <span className="tabular-nums">{timeOf(event.createdAt)}</span>
        <span className="ml-auto">
          <ActorAvatar actorId={event.actorId} name={eventActorName(event)} size={18} />
        </span>
      </div>
      <div className="text-[12.5px] leading-snug">{children}</div>
    </div>
  )
}

function ChangeCard({ event }: { event: OrderJournalEvent }) {
  const [expanded, setExpanded] = useState(false)
  const changes = event.eventType === 'total_changed' ? [] : event.changes
  const visible = expanded ? changes : changes.slice(0, CHANGES_PREVIEW_LIMIT)
  const rest = changes.length - visible.length
  const label = event.eventType.startsWith('assembly')
    ? 'Сборка'
    : orderJournalEventTypeLabel(event.eventType, event.summary)
  const title = changes.length > 0 ? event.summary : formatJournalEventBody(event)

  return (
    <SystemCard icon={<Pencil className="size-3" aria-hidden="true" />} label={label} event={event}>
      {title ? <p className="text-[13.5px] font-semibold text-foreground">{title}</p> : null}
      {visible.length > 0 ? (
        <ul className="mt-1 space-y-0.5">
          {visible.map((change) => {
            const from = formatJournalValue(change.from, { field: change.field, label: change.label })
            const to = formatJournalValue(change.to, { field: change.field, label: change.label })
            return (
              <li key={`${event.id}-${change.field}`} className="break-words">
                <span className="text-muted-foreground">{change.label}: </span>
                {from && from !== '—' ? (
                  <span className="text-muted-foreground line-through">{from}</span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
                <span className="text-muted-foreground"> → </span>
                <span>{to}</span>
              </li>
            )
          })}
        </ul>
      ) : null}
      {rest > 0 ? (
        <button
          type="button"
          className="mt-1 text-[12.5px] font-semibold text-primary hover:underline"
          onClick={() => setExpanded(true)}
        >
          Ещё {rest} {plural(rest, 'поле', 'поля', 'полей')}
        </button>
      ) : expanded && changes.length > CHANGES_PREVIEW_LIMIT ? (
        <button
          type="button"
          className="mt-1 text-[12.5px] font-semibold text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded(false)}
        >
          Свернуть
        </button>
      ) : null}
    </SystemCard>
  )
}

/** Несколько файлов переместили или удалили за раз. */
function FilesCard({ events }: { events: OrderJournalEvent[] }) {
  const [expanded, setExpanded] = useState(false)
  const head = events[0]
  if (!head) return null
  if (events.length === 1) return <ChangeCard event={head} />
  const visible = expanded ? events : events.slice(0, CHANGES_PREVIEW_LIMIT)
  const rest = events.length - visible.length
  const count = `${events.length} ${plural(events.length, 'файл', 'файла', 'файлов')}`

  return (
    <SystemCard icon={<Pencil className="size-3" aria-hidden="true" />} label="Файлы" event={head}>
      <p className="text-[13.5px] font-semibold text-foreground">
        {head.eventType === 'doc_file_moved' ? 'Перемещено' : 'Удалено'}: {count}
      </p>
      <ul className="mt-1 space-y-0.5">
        {visible.map((event) => (
          <li key={event.id} className="break-words">
            {event.summary}
          </li>
        ))}
      </ul>
      {rest > 0 ? (
        <button
          type="button"
          className="mt-1 text-[12.5px] font-semibold text-primary hover:underline"
          onClick={() => setExpanded(true)}
        >
          Ещё {rest} {plural(rest, 'файл', 'файла', 'файлов')}
        </button>
      ) : null}
    </SystemCard>
  )
}

type RecommendedChange = {
  action: 'added' | 'updated' | 'removed'
  name: string
  quantity: number
  /** null — цены этому сотруднику не показываем. */
  unitPrice: number | null
  fromQuantity: number | null
  fromUnitPrice: number | null
  /** Прежнее название, если позицию переименовали. */
  fromName: string | null
}

function recommendedLines(event: OrderJournalEvent): RecommendedChange[] {
  const payload = event.payload
  const lines = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload.lines : null
  if (!Array.isArray(lines)) return []
  return lines.map((line) => ({
    action: payloadString(line, 'action') as RecommendedChange['action'],
    name: payloadString(line, 'name') ?? 'позиция',
    quantity: payloadNumber(line, 'quantity') ?? 1,
    unitPrice: payloadNumber(line, 'unit_price'),
    fromQuantity: payloadNumber(line, 'from_quantity'),
    fromUnitPrice: payloadNumber(line, 'from_unit_price'),
    fromName: payloadString(line, 'from_name') ?? null,
  }))
}

const RECOMMENDED_GROUPS = [
  { action: 'added', title: 'Добавлено' },
  { action: 'updated', title: 'Изменено' },
  { action: 'removed', title: 'Убрано' },
] as const

/** Одно сохранение рекомендованного ремонта: все позиции с ценами одной плашкой. */
function RecommendedCard({ event }: { event: OrderJournalEvent }) {
  const lines = recommendedLines(event)
  return (
    <SystemCard icon={<Package className="size-3" aria-hidden="true" />} label="Рекомендованный ремонт" event={event}>
      <div className="space-y-2">
        {RECOMMENDED_GROUPS.map(({ action, title }) => {
          const group = lines.filter((line) => line.action === action)
          if (group.length === 0) return null
          return (
            <div key={action}>
              <p className="text-[13.5px] font-semibold text-foreground">
                {title} {group.length} {plural(group.length, 'позиция', 'позиции', 'позиций')}
              </p>
              <ul className="mt-1 space-y-1">
                {group.map((line, index) => (
                  <li key={index} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words">
                      {line.fromName && line.fromName !== line.name ? (
                        <>
                          <s className="text-muted-foreground">{line.fromName}</s> →{' '}
                        </>
                      ) : null}
                      {line.name}{' '}
                      <span className="whitespace-nowrap text-muted-foreground tabular-nums">
                        ×{' '}
                        {line.fromQuantity !== null && line.fromQuantity !== line.quantity ? (
                          <>
                            <s>{formatQty(line.fromQuantity)}</s>{' '}
                          </>
                        ) : null}
                        {formatQty(line.quantity)}
                      </span>
                    </span>
                    {line.unitPrice === null ? null : (
                      <span className="shrink-0 text-right tabular-nums">
                        {line.fromUnitPrice !== null && line.fromUnitPrice !== line.unitPrice ? (
                          <s className="block text-muted-foreground">{formatMoney(line.fromUnitPrice)} ₽</s>
                        ) : null}
                        {formatMoney(line.unitPrice)} ₽
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </SystemCard>
  )
}

function PartsCard({ mode, events }: { mode: PartsMode; events: OrderJournalEvent[] }) {
  const head = events[0]
  if (!head) return null
  const lines = events.map(partLine)
  const quantity = lines.reduce((sum, line) => sum + line.quantity, 0)
  const qtyLabel = `${formatQty(quantity)} шт`
  const title =
    mode === 'added'
      ? `Добавлено ${lines.length} ${plural(lines.length, 'позиция', 'позиции', 'позиций')}, ${qtyLabel}`
      : mode === 'consumed'
        ? `Списано со склада: ${qtyLabel}`
        : `Возвращено на склад: ${qtyLabel}`

  return (
    <SystemCard
      icon={
        mode === 'added' ? (
          <Package className="size-3" aria-hidden="true" />
        ) : (
          <Warehouse className="size-3" aria-hidden="true" />
        )
      }
      label={mode === 'added' ? 'Работы и запчасти' : 'Склад'}
      event={head}
    >
      <p className="text-[13.5px] font-semibold text-foreground">{title}</p>
      <ul className="mt-1 space-y-0.5">
        {lines.map((line, index) => (
          <li key={`${events[index]?.id ?? index}`} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words">{line.name}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">× {formatQty(line.quantity)}</span>
          </li>
        ))}
      </ul>
    </SystemCard>
  )
}

type AssemblyChange = {
  action: string
  name: string
  required: number | null
  collected: number | null
  fromRequired: number | null
  fromCollected: number | null
}

function readAssemblyChanges(payload: Json): AssemblyChange[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return []
  const list = payload.changes
  if (!Array.isArray(list)) return []
  return list.flatMap((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
    const to = raw.to && typeof raw.to === 'object' && !Array.isArray(raw.to) ? raw.to : null
    const from = raw.from && typeof raw.from === 'object' && !Array.isArray(raw.from) ? raw.from : null
    return [
      {
        action: typeof raw.action === 'string' ? raw.action : '',
        name: typeof raw.name === 'string' ? raw.name : 'позиция',
        required: payloadNumber(to ?? raw, 'qty_required'),
        collected: payloadNumber(to ?? raw, 'qty_collected'),
        fromRequired: from ? payloadNumber(from, 'qty_required') : null,
        fromCollected: from ? payloadNumber(from, 'qty_collected') : null,
      },
    ]
  })
}

/** «Изменения в сборке»: добавлено / изменено / удалено, длинные списки свёрнуты. */
function AssemblyChangeCard({ event }: { event: OrderJournalEvent }) {
  const [expanded, setExpanded] = useState(false)
  const changes = readAssemblyChanges(event.payload)
  const visible = expanded ? changes : changes.slice(0, CHANGES_PREVIEW_LIMIT)
  const rest = changes.length - visible.length
  const qty = (value: number | null) => (value === null ? '—' : formatQty(value))

  return (
    <SystemCard icon={<Package className="size-3" aria-hidden="true" />} label="Сборка" event={event}>
      <p className="text-[13.5px] font-semibold text-foreground">
        {changes.length > 0
          ? `Изменено ${changes.length} ${plural(changes.length, 'позиция', 'позиции', 'позиций')}`
          : event.summary}
      </p>
      {visible.length > 0 ? (
        <ul className="mt-1 space-y-0.5">
          {visible.map((change, index) => (
            <li key={`${event.id}-${index}`} className="flex items-baseline justify-between gap-3">
              <span
                className={cn(
                  'min-w-0 break-words',
                  change.action === 'removed' && 'text-muted-foreground line-through',
                )}
              >
                {change.action === 'added' ? '+ ' : change.action === 'removed' ? '− ' : ''}
                {change.name}
              </span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {change.action === 'updated' &&
                (change.fromRequired !== change.required || change.fromCollected !== change.collected)
                  ? `${qty(change.fromCollected)}/${qty(change.fromRequired)} → ${qty(change.collected)}/${qty(change.required)}`
                  : `${qty(change.collected)}/${qty(change.required)}`}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {rest > 0 ? (
        <button
          type="button"
          className="mt-1 text-[12.5px] font-semibold text-primary hover:underline"
          onClick={() => setExpanded(true)}
        >
          Ещё {rest} {plural(rest, 'позиция', 'позиции', 'позиций')}
        </button>
      ) : null}
    </SystemCard>
  )
}

function MoneyCard({ events }: { events: OrderJournalEvent[] }) {
  const first = events[0]
  const last = events[events.length - 1]
  if (!first || !last) return null
  const from = moneyValue(first, 'from')
  const to = moneyValue(last, 'to')

  return (
    <SystemCard
      icon={<span className="text-[12px] leading-none font-bold">₽</span>}
      label="Сумма"
      labelClassName="text-[#15803D]"
      event={first}
    >
      <p className="flex flex-wrap items-baseline gap-2">
        <span className="text-muted-foreground line-through tabular-nums">
          {from === null ? '—' : `${formatMoney(from)} ₽`}
        </span>
        <span className="text-muted-foreground">→</span>
        <span className="text-[15px] font-bold text-[#15803D] tabular-nums">
          {to === null ? '—' : `${formatMoney(to)} ₽`}
        </span>
      </p>
    </SystemCard>
  )
}

function TaskEntry({
  event,
  task,
  currentUserId,
  onOpen,
}: {
  event: OrderJournalEvent
  task: TaskListItem | undefined
  currentUserId: string | undefined
  onOpen: (taskId: string) => void
}) {
  const caption =
    event.eventType === TaskJournalEvent.Completed
      ? 'Задача выполнена'
      : event.eventType === TaskJournalEvent.Deleted
        ? payloadFlag(event.payload, 'unlinked')
          ? 'Заказ убран из задачи'
          : 'Задача удалена'
        : payloadFlag(event.payload, 'linked')
          ? 'Заказ добавлен в задачу'
          : 'Поставлена задача'
  const deleted = event.eventType === TaskJournalEvent.Deleted
  const canOpenSheet = Boolean(task && currentUserId && task.createdBy === currentUserId)

  return (
    <div className="flex items-start gap-2">
      <ActorAvatar actorId={event.actorId} name={eventActorName(event)} size={30} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="pl-0.5 text-xs font-semibold text-[#495057]">
          {caption}, <span className="tabular-nums">{timeOf(event.createdAt)}</span>
        </p>
        {task && !deleted ? (
          <div
            role={canOpenSheet ? 'button' : undefined}
            tabIndex={canOpenSheet ? 0 : undefined}
            className={cn(
              'rounded-xl bg-card px-3.5 py-2.5 shadow-[0_1px_2px_rgba(33,37,41,.06)]',
              canOpenSheet && 'cursor-pointer hover:bg-[#FCFCFD]',
            )}
            onClick={canOpenSheet ? () => onOpen(task.id) : undefined}
            onKeyDown={
              canOpenSheet
                ? (keyEvent) => {
                    if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
                      keyEvent.preventDefault()
                      onOpen(task.id)
                    }
                  }
                : undefined
            }
          >
            <div className="flex items-start gap-2.5">
              <span
                className="mt-0.5 [&_button[role=checkbox]]:border-[#495057] [&_button[role=checkbox][data-state=checked]]:bg-[#495057]"
                onClick={(clickEvent) => clickEvent.stopPropagation()}
                onKeyDown={(keyEvent) => keyEvent.stopPropagation()}
              >
                <TaskCompleteControl task={task} />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p
                  className={cn(
                    'text-[14px] font-medium break-words',
                    task.completed && 'text-muted-foreground line-through',
                  )}
                >
                  {task.title}
                </p>
                {task.completed && task.completedAt ? (
                  <p className="text-[12px] font-medium text-[#2F7A4D]">
                    Выполнена {completedLabel(task.completedAt)}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-[12.5px] text-muted-foreground">
              <span>Исполнитель</span>
              {task.assigneeId || task.assigneeName ? (
                <span className="flex min-w-0 items-center gap-1.5">
                  <ActorAvatar actorId={task.assigneeId} name={task.assigneeName} size={18} />
                  <span className="truncate text-foreground/80">{task.assigneeName || '—'}</span>
                </span>
              ) : (
                <span className="text-[#B45309]">не назначен</span>
              )}
              <span className="ml-auto shrink-0 rounded-full bg-[#F1F3F5] px-2 py-0.5 text-[11.5px] text-[#495057]">
                {taskPriorityLabels[task.priority]}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2 rounded-xl bg-card/70 px-3.5 py-2.5 text-[13px] text-muted-foreground">
            <ListTodo className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{event.summary}</span>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Вложения внутри облачка
// ---------------------------------------------------------------------------

function BubbleAttachments({
  attachments,
  canDelete,
  deleting,
  onDelete,
}: {
  attachments: FeedAttachment[]
  canDelete: boolean
  deleting: boolean
  onDelete: (item: FeedAttachment) => Promise<void>
}) {
  const byRights = useCanDeleteFile()
  const canDeleteFile = (file: FeedAttachment | undefined) => file?.deletable ?? byRights(file)
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<FeedAttachment | null>(null)
  const [expanded, setExpanded] = useState(false)

  const photos = attachments.filter((item) => item.kind === 'photo' && item.signedUrl)
  const rest = attachments.filter((item) => !(item.kind === 'photo' && item.signedUrl))
  // PDF, Word, Excel и прочие файлы — квадратные плитки, как фото; ссылки — плашками.
  const docs = rest.filter((item) => item.kind !== 'url')
  const links = rest.filter((item) => item.kind === 'url')
  const lightboxItems: ImageLightboxItem[] = photos.map((item) => ({
    id: item.id,
    src: item.signedUrl as string,
    alt: item.fileName || item.caption || 'Фото',
    title: item.fileName || item.caption || 'Фото',
  }))
  const overflow = expanded ? 0 : Math.max(0, photos.length - PHOTO_PREVIEW_LIMIT)
  const visiblePhotos = overflow > 0 ? photos.slice(0, PHOTO_PREVIEW_LIMIT) : photos

  async function handleLightboxDelete(item: ImageLightboxItem) {
    const attachment = attachments.find((entry) => entry.id === item.id)
    if (attachment) {
      await onDelete(attachment)
    }
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        {photos.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {visiblePhotos.map((item) => (
              <PhotoTile
                key={item.id}
                item={item}
                canDelete={canDelete && canDeleteFile(item)}
                deleting={deleting}
                onOpen={() => setViewerIndex(photos.findIndex((entry) => entry.id === item.id))}
                onDelete={() => setDeleteTarget(item)}
              />
            ))}
            {overflow > 0 ? (
              <button
                type="button"
                className="flex size-14 items-center justify-center rounded-lg bg-[#DEE2E6] text-sm font-semibold text-[#495057] hover:bg-[#CED4DA]"
                aria-label={`Показать ещё ${overflow} фото`}
                onClick={() => setExpanded(true)}
              >
                +{overflow}
              </button>
            ) : null}
          </div>
        ) : null}
        {docs.length > 0 ? (
          <div className="flex flex-col items-start gap-1.5">
            {docs.map((item) => (
              <DocTile
                key={item.id}
                item={item}
                canDelete={canDelete && canDeleteFile(item)}
                deleting={deleting}
                onDelete={() => setDeleteTarget(item)}
              />
            ))}
          </div>
        ) : null}
        {links.map((item) => (
          <FilePlaque
            key={item.id}
            item={item}
            canDelete={canDelete && canDeleteFile(item)}
            deleting={deleting}
            onDelete={() => setDeleteTarget(item)}
          />
        ))}
      </div>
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
        onDelete={canDelete && canDeleteFile(photos[viewerIndex ?? 0]) ? handleLightboxDelete : undefined}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Удалить файл"
        description={`«${deleteTarget?.fileName || deleteTarget?.caption || 'Вложение'}» будет удалён. Это действие необратимо.`}
        confirmLabel="Удалить"
        isPending={deleting}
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
            await onDelete(deleteTarget)
            setDeleteTarget(null)
          } catch (error) {
            toast.error(getErrorMessage(error))
          }
        }}
      />
    </>
  )
}

function DeleteCorner({ label, deleting, onDelete }: { label: string; deleting: boolean; onDelete: () => void }) {
  return (
    <button
      type="button"
      className="absolute top-0.5 right-0.5 z-[1] flex size-4 items-center justify-center rounded-sm bg-background/90 text-destructive opacity-100 shadow-sm ring-1 ring-border transition-opacity focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
      aria-label={`Удалить «${label}»`}
      disabled={deleting}
      onClick={(event) => {
        event.stopPropagation()
        onDelete()
      }}
    >
      <Trash2 className="size-2.5" />
    </button>
  )
}

function PhotoTile({
  item,
  canDelete,
  deleting,
  onOpen,
  onDelete,
}: {
  item: FeedAttachment
  canDelete: boolean
  deleting: boolean
  onOpen: () => void
  onDelete: () => void
}) {
  const label = item.fileName || item.caption || 'Фото'
  return (
    <div className="group relative size-14 shrink-0 hover:z-30 focus-within:z-30">
      <button
        type="button"
        className="size-full overflow-hidden rounded-lg bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        aria-label={`Открыть «${label}»`}
        onClick={onOpen}
      >
        <ImageHoverPreview src={item.signedUrl as string} alt={label} className="size-full">
          <ThumbImage thumb={item.thumbUrl} full={item.signedUrl as string} className="size-full object-cover" />
        </ImageHoverPreview>
      </button>
      {canDelete ? <DeleteCorner label={label} deleting={deleting} onDelete={onDelete} /> : null}
    </div>
  )
}

type DocStyle = { label: string; color: string; bg: string; border: string; text: string; icon: typeof FileText }

/** Цвет и подпись плитки по типу файла: PDF — красный, Word — синий, Excel — зелёный. */
function docStyle(item: FeedAttachment): DocStyle {
  const name = (item.fileName || item.caption || '').toLowerCase()
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
  if (item.kind === 'pdf' || ext === 'pdf') {
    return { label: 'PDF', color: '#E03131', bg: '#FFF5F5', border: '#FFC9C9', text: '#7A1F1A', icon: FileText }
  }
  if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) {
    return { label: ext.toUpperCase(), color: '#1C64D8', bg: '#EDF2FF', border: '#BAC8FF', text: '#173F82', icon: FileText }
  }
  if (['xls', 'xlsx', 'xlsm', 'csv', 'ods'].includes(ext)) {
    return { label: ext.toUpperCase(), color: '#2B8A3E', bg: '#EBFBEE', border: '#B2F2BB', text: '#1E5E2B', icon: FileSpreadsheet }
  }
  return {
    label: ext ? ext.toUpperCase().slice(0, 4) : 'ФАЙЛ',
    color: '#495057',
    bg: '#F1F3F5',
    border: '#DEE2E6',
    text: '#343A40',
    icon: FileText,
  }
}

/**
 * Файл в истории: слева квадрат цвета типа (PDF — красный, Word — синий, Excel — зелёный)
 * со значком и подписью, справа светлая полоса того же цвета с названием файла.
 */
function DocTile({
  item,
  canDelete,
  deleting,
  onDelete,
}: {
  item: FeedAttachment
  canDelete: boolean
  deleting: boolean
  onDelete: () => void
}) {
  const openPdf = useContext(PdfOpenContext)
  const openFile = useContext(FileOpenContext)
  const label = item.fileName || item.caption || 'Файл'
  const style = docStyle(item)
  const Icon = style.icon

  return (
    <div className="group relative max-w-full">
      <button
        type="button"
        className="flex h-7 max-w-full items-stretch overflow-hidden rounded-[7px] border text-left transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        style={{ borderColor: style.border }}
        aria-label={`Открыть «${label}»`}
        title={label}
        onClick={() => {
          if (item.kind === 'pdf' && item.signedUrl) {
            openPdf(item.id)
            return
          }
          if (openFile) openFile(item)
          else if (item.signedUrl) window.open(item.signedUrl, '_blank', 'noopener,noreferrer')
        }}
      >
        <span
          className="flex w-7 shrink-0 flex-col items-center justify-center leading-none text-white"
          style={{ backgroundColor: style.color }}
          aria-hidden="true"
        >
          <Icon className="size-3" strokeWidth={2.2} />
          <span className="mt-px text-[7px] font-bold tracking-wide">{style.label.slice(0, 4)}</span>
        </span>
        <span
          className="flex min-w-0 items-center truncate px-2 text-[13px] font-medium"
          style={{ backgroundColor: style.bg, color: style.text }}
        >
          <span className="truncate">{label}</span>
        </span>
      </button>
      {canDelete ? <DeleteCorner label={label} deleting={deleting} onDelete={onDelete} /> : null}
    </div>
  )
}

function FilePlaque({
  item,
  canDelete,
  deleting,
  onDelete,
}: {
  item: FeedAttachment
  canDelete: boolean
  deleting: boolean
  onDelete: () => void
}) {
  const openPdf = useContext(PdfOpenContext)
  const label = item.fileName || item.caption || item.url || 'Вложение'
  const href = item.kind === 'url' ? item.url : item.signedUrl
  const Icon = item.kind === 'url' ? ExternalLink : FileText

  return (
    <div className="group relative max-w-full">
      <button
        type="button"
        className="flex max-w-full items-center gap-2 rounded-lg border border-[#DEE2E6] bg-[#F8F9FA] px-2.5 py-1.5 text-left text-[13.5px] hover:bg-[#F1F3F5]"
        onClick={() => {
          if (item.kind === 'pdf' && item.signedUrl) {
            openPdf(item.id)
            return
          }
          if (href) window.open(href, '_blank', 'noopener,noreferrer')
        }}
        title={label}
      >
        <Icon
          className={cn('size-4 shrink-0', item.kind === 'pdf' ? 'text-[#C2410C]' : 'text-muted-foreground')}
          aria-hidden="true"
        />
        <span className="truncate">{label}</span>
      </button>
      {canDelete ? <DeleteCorner label={label} deleting={deleting} onDelete={onDelete} /> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Сборка ленты
// ---------------------------------------------------------------------------

function buildFeedItems(events: OrderJournalEvent[]): FeedItem[] {
  const items: FeedItem[] = []
  // Задачи, у которых в истории есть запись «Поставлена задача»: их выполнение
  // показываем в самой карточке задачи, без отдельной записи.
  const createdTaskIds = new Set(
    events
      .filter((event) => event.eventType === TaskJournalEvent.Created)
      .map((event) => payloadString(event.payload, 'task_id'))
      .filter((id): id is string => Boolean(id)),
  )

  for (const event of events) {
    if (
      event.eventType === TaskJournalEvent.Completed &&
      createdTaskIds.has(payloadString(event.payload, 'task_id') ?? '')
    ) {
      continue
    }

    // Комментарии и файлы: одно облачко, если один автор и пришли подряд (≤ 20 с).
    if (event.eventType === OrderJournalEventType.Comment || isAttachmentUploadEvent(event)) {
      const isComment = event.eventType === OrderJournalEventType.Comment
      const last = items[items.length - 1]
      if (last?.kind === 'message') {
        const lastAt = lastMessageTime(last)
        const canJoin =
          sameActor(last.head, event) &&
          withinMs(lastAt, event.createdAt, MESSAGE_BATCH_MS) &&
          (isComment ? !last.text : true)
        if (canJoin) {
          if (isComment) {
            last.text = event.summary
            last.commentEvent = event
          } else {
            last.attachmentEvents.push(event)
          }
          continue
        }
      }
      items.push({
        kind: 'message',
        key: event.id,
        head: event,
        text: isComment ? event.summary : '',
        commentEvent: isComment ? event : null,
        attachmentEvents: isComment ? [] : [event],
      })
      continue
    }

    if (event.eventType === 'assembly_updated') {
      items.push({ kind: 'assembly', key: event.id, event })
      continue
    }

    if (isTaskJournalEvent(event.eventType)) {
      items.push({ kind: 'task', key: event.id, event })
      continue
    }

    if (event.eventType === DiagnosticJournalEvent.StatusChanged) {
      items.push({ kind: 'status', key: event.id, event })
      continue
    }

    const mode = partsMode(event)
    if (mode) {
      const target = findRecent(items, (item) => item.kind === 'parts' && item.mode === mode, event, PARTS_BATCH_MS)
      if (target?.kind === 'parts') {
        target.events.push(event)
      } else {
        items.push({ kind: 'parts', key: event.id, mode, events: [event] })
      }
      continue
    }

    if (isMoneyJournalEvent(event)) {
      const target = findRecent(items, (item) => item.kind === 'money', event, PARTS_BATCH_MS)
      if (target?.kind === 'money') {
        target.events.push(event)
      } else {
        items.push({ kind: 'money', key: event.id, events: [event] })
      }
      continue
    }

    // Перенесли или удалили сразу несколько файлов — одна карточка, а не десять.
    if (event.eventType === 'doc_file_moved' || event.eventType === 'doc_file_deleted') {
      const last = items[items.length - 1]
      const head = last?.kind === 'files' ? last.events[0] : undefined
      if (
        last?.kind === 'files' &&
        head?.eventType === event.eventType &&
        sameActor(head, event) &&
        withinMs(head.createdAt, event.createdAt, PARTS_BATCH_MS)
      ) {
        last.events.push(event)
      } else {
        items.push({ kind: 'files', key: event.id, events: [event] })
      }
      continue
    }

    if (event.eventType === 'recommended_updated' && recommendedLines(event).length > 0) {
      items.push({ kind: 'recommended', key: event.id, event })
      continue
    }

    items.push({ kind: 'change', key: event.id, event })
  }

  return items
}

/**
 * Ищет недавнюю запись того же сотрудника (в пределах окна от её первого события),
 * пропуская записи «запчасти» и «сумма» между ними: при добавлении позиций они чередуются.
 */
function findRecent(
  items: FeedItem[],
  match: (item: FeedItem) => boolean,
  event: OrderJournalEvent,
  windowMs: number,
): FeedItem | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]
    if (!item) break
    if (item.kind !== 'parts' && item.kind !== 'money') break
    const head = itemHead(item)
    if (!head || !sameActor(head, event) || !withinMs(head.createdAt, event.createdAt, windowMs)) break
    if (match(item)) return item
  }
  return undefined
}

function lastMessageTime(item: Extract<FeedItem, { kind: 'message' }>) {
  const last = item.attachmentEvents[item.attachmentEvents.length - 1]
  if (!last) return item.head.createdAt
  return last.createdAt > item.head.createdAt ? last.createdAt : item.head.createdAt
}

function partsMode(event: OrderJournalEvent): PartsMode | null {
  if (event.eventType === 'part_added' || event.eventType === 'service_added') return 'added'
  if (event.eventType === 'parts_consumed') {
    return /^добавлена позиция/i.test(event.summary.trim()) ? 'added' : 'consumed'
  }
  if (event.eventType === 'parts_returned') return 'returned'
  return null
}

/** «Добавлена позиция: А-резина × 1» → { name: 'А-резина', quantity: 1 }. */
function partLine(event: OrderJournalEvent): { name: string; quantity: number } {
  const summary = event.summary.trim()
  const colon = summary.indexOf(': ')
  let name = colon >= 0 ? summary.slice(colon + 2) : summary
  const times = name.lastIndexOf(' × ')
  if (times >= 0) name = name.slice(0, times)
  const payloadQty = payloadNumber(event.payload, 'quantity')
  const textQty = times >= 0 ? Number(summary.slice(summary.lastIndexOf(' × ') + 3).replace(',', '.').replace(/[^\d.]/g, '')) : NaN
  const quantity = payloadQty ?? (Number.isFinite(textQty) ? textQty : 1)
  return { name: name || 'позиция', quantity: Math.abs(quantity) }
}

function moneyValue(event: OrderJournalEvent, side: 'from' | 'to'): number | null {
  const direct = payloadNumber(event.payload, side === 'from' ? 'old_total' : 'new_total')
  if (direct !== null) return direct
  const change = event.changes.find((item) => /sum|total|amount|сумм|итог/i.test(`${item.field} ${item.label}`))
  const raw = change ? change[side] : undefined
  if (typeof raw === 'number') return raw
  if (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))) return Number(raw)
  return null
}

// ---------------------------------------------------------------------------
// Дни
// ---------------------------------------------------------------------------

function groupByDay(items: FeedItem[]) {
  const days: { key: string; label: string; items: FeedItem[] }[] = []
  for (const item of items) {
    const date = toDate(itemHead(item)?.createdAt ?? '')
    const key = date ? format(date, 'yyyy-MM-dd') : 'unknown'
    let day = days[days.length - 1]
    if (!day || day.key !== key) {
      day = { key, label: date ? dayLabel(date) : 'Без даты', items: [] }
      days.push(day)
    }
    day.items.push(item)
  }
  return days
}

function dayLabel(date: Date) {
  if (isToday(date)) return 'Сегодня'
  if (isYesterday(date)) return 'Вчера'
  return format(date, isSameYear(date, new Date()) ? 'd MMMM' : 'd MMMM yyyy', { locale: ru })
}

// ---------------------------------------------------------------------------
// Мелочи
// ---------------------------------------------------------------------------

function completedLabel(iso: string) {
  const date = toDate(iso)
  if (!date) return ''
  const day = isToday(date)
    ? 'сегодня'
    : isYesterday(date)
      ? 'вчера'
      : format(date, isSameYear(date, new Date()) ? 'd MMMM' : 'd MMMM yyyy', { locale: ru })
  return `${day} в ${format(date, 'HH:mm')}`
}

/** Время удаления: в тот же день — только часы, иначе с датой. */
function deletedAtLabel(deletedIso: string, createdIso: string) {
  const deleted = toDate(deletedIso)
  const created = toDate(createdIso)
  if (!deleted) return ''
  if (created && format(deleted, 'yyyy-MM-dd') === format(created, 'yyyy-MM-dd')) {
    return format(deleted, 'HH:mm')
  }
  return format(deleted, 'd MMM, HH:mm', { locale: ru })
}

function timeOf(iso: string) {
  const date = toDate(iso)
  return date ? format(date, 'HH:mm') : ''
}

function plural(n: number, one: string, few: string, many: string) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

const qtyFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 })

function formatQty(value: number) {
  return qtyFormat.format(value)
}

function isTaskJournalEvent(eventType: string) {
  return (
    eventType === TaskJournalEvent.Created ||
    eventType === TaskJournalEvent.Completed ||
    eventType === TaskJournalEvent.Deleted
  )
}

function isMoneyJournalEvent(event: OrderJournalEvent) {
  if (event.eventType === 'total_changed') {
    return true
  }
  return /^сумма\b/i.test(event.summary.trim()) || /изменена сумма/i.test(event.summary)
}

function eventActorName(event: OrderJournalEvent) {
  return event.actorName || payloadString(event.payload, 'actor_name') || ''
}

function payloadString(payload: Json, key: string): string | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null
  }
  const value = payload[key]
  return typeof value === 'string' ? value : null
}

function payloadNumber(payload: Json, key: string): number | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null
  }
  const value = payload[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}

function payloadFlag(payload: Json, key: string): boolean {
  return Boolean(payload && typeof payload === 'object' && !Array.isArray(payload) && payload[key] === true)
}

function payloadDeleted(payload: Json): boolean {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return false
  }
  return payload.deleted === true
}

function isAttachmentUploadEvent(event: OrderJournalEvent) {
  return event.eventType === OrderJournalEventType.Attachment && !payloadDeleted(event.payload)
}

function sameActor(a: OrderJournalEvent, b: OrderJournalEvent) {
  if (a.actorId && b.actorId) {
    return a.actorId === b.actorId
  }
  return a.actorName === b.actorName
}

function withinMs(a: string, b: string, windowMs: number) {
  const left = toDate(a)?.getTime()
  const right = toDate(b)?.getTime()
  if (left == null || right == null) {
    return false
  }
  return Math.abs(right - left) <= windowMs
}
