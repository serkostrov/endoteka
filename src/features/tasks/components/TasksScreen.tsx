import {
  ArrowUpRight,
  CalendarDays,
  CheckCheck,
  Flag,
  FileText,
  FolderInput,
  FolderPlus,
  GripVertical,
  Inbox,
  Layers,
  Plus,
  Search,
} from 'lucide-react'
import { createContext, useContext, useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { useOpenEntitySheet } from '@/app/sheet-stack'
import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { LoadingState } from '@/components/shared/LoadingState'
import { PageHeader } from '@/components/shared/PageHeader'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useCurrentUser, useHasPermission } from '@/features/auth'
import { OrderStatusBadge } from '@/features/orders/components/OrderBadges'
import { useOrder } from '@/features/orders/hooks/use-orders'
import { useEmployeeAvatars } from '@/features/users/hooks/use-users'
import { Permission } from '@/lib/constants/permissions'
import { taskPriorityLabels } from '@/lib/constants/tasks'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/utils/date'
import { getInitials } from '@/lib/utils/initials'

import {
  useSaveTaskOrder,
  useSetTaskFolder,
  useTaskFolderItems,
  useTaskFolders,
  useTaskPositions,
  useVisibleTasks,
} from '../hooks/use-task-folders'
import { TASK_DRAG_MIME, isTaskDrag, readDraggedTaskId } from '../lib/task-dnd'
import { useTaskSubtaskCounts } from '../hooks/use-subtasks'
import { useTask } from '../hooks/use-tasks'
import type { SubtaskCount } from '../services/subtasks-service'
import type { TaskFolder } from '../services/task-folders-service'
import { formatTaskDueDate, isTaskOverdue, type TaskListItem } from '../services/tasks-service'
import { CreateTaskDialog } from './CreateTaskDialog'
import { TaskCompleteControl } from './TaskCompleteControl'
import { TaskDetailSheet } from './TaskDetailSheet'
import { TaskFolderEditor } from './TaskFolderEditor'
import { TaskDescriptionAndSubtasks } from './TaskSubtasks'
import { tasksViewLabels, type TasksView } from './TasksNavTree'

/*
 * Задачи (ТЗ от 14.12.2026): слева список, справа карточка выбранной задачи.
 * Разделы и личные папки — в боковом меню под пунктом «Задачи».
 * В общих списках по умолчанию только задачи без папки; переключатель-значок
 * показывает и разложенные по папкам.
 */

const cardClass = 'rounded-[14px] bg-card shadow-[0_1px_2px_rgba(33,37,41,.06)]'

const AVATAR_PALETTE: [string, string][] = [
  ['#E4E9F0', '#3D5573'],
  ['#E9E8EE', '#55516A'],
  ['#F0E9E3', '#76583F'],
  ['#E4ECE7', '#3F5F4E'],
  ['#EDE6EA', '#6A4B5C'],
  ['#E6ECEF', '#3E5A66'],
]

function avatarColors(key: string): [string, string] {
  let hash = 0
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) | 0
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length] ?? ['#E4E9F0', '#3D5573']
}

/** Фото сотрудников: id → адрес картинки. */
const PhotoContext = createContext<Map<string, string>>(new Map())

/** Сколько подзадач у задачи и сколько выполнено — для значка «3/5» в списке. */
const SubtaskCountsContext = createContext<Map<string, SubtaskCount>>(new Map())

function PersonAvatar({
  id,
  name,
  size = 22,
  label,
}: {
  id: string | null
  name: string
  size?: number
  label?: string
}) {
  const photos = useContext(PhotoContext)
  const [failed, setFailed] = useState(false)
  const photo = id && !failed ? photos.get(id) : undefined
  const [bg, fg] = avatarColors(id || name || '—')
  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={name || 'Не назначен'}
          className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold select-none"
          style={{
            width: size,
            height: size,
            fontSize: Math.round(size * 0.4),
            backgroundColor: photo ? undefined : bg,
            color: fg,
          }}
        >
          {photo ? (
            <img src={photo} alt="" className="size-full object-cover" onError={() => setFailed(true)} />
          ) : name ? (
            getInitials(name)
          ) : (
            '—'
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="px-2 py-1 text-xs">
        {label ? `${label}: ` : ''}
        {name || 'Не назначен'}
      </TooltipContent>
    </Tooltip>
  )
}

function IconToggle({
  label,
  active,
  onClick,
  children,
}: {
  label: string
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          onClick={onClick}
          className={cn(
            'flex size-[34px] items-center justify-center rounded-[9px] transition-colors',
            active ? 'bg-[#343A40] text-white' : 'text-[#495057] hover:bg-[#F1F3F5]',
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="px-2 py-1 text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

function dueTone(task: TaskListItem) {
  if (!task.dueDate) return 'text-[#6C757D]'
  if (isTaskOverdue(task.dueDate, task.completed)) return 'text-[#B42318]'
  const date = new Date(task.dueDate)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return 'text-[#B45309]'
  return 'text-[#495057]'
}

function dueLabel(task: TaskListItem) {
  return task.dueDate ? formatTaskDueDate(task.dueDate) : 'Без срока'
}

export function TasksScreen() {
  const [searchParams, setSearchParams] = useSearchParams()
  const user = useCurrentUser()
  const canCreate = useHasPermission(Permission.TasksCreate)
  const [search, setSearch] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [sheetTaskId, setSheetTaskId] = useState<string | null>(null)

  const folderId = searchParams.get('folder')
  const viewParam = searchParams.get('view')
  const view: TasksView = viewParam === 'created' || viewParam === 'all' ? viewParam : 'mine'
  const includeSorted = searchParams.get('sorted') === '1'
  const showDone = searchParams.get('done') === '1'
  const selectedId = searchParams.get('task')

  const foldersQuery = useTaskFolders()
  const itemsQuery = useTaskFolderItems()
  const positionsQuery = useTaskPositions()
  const avatarsQuery = useEmployeeAvatars()
  const subtaskCountsQuery = useTaskSubtaskCounts()
  const subtaskCounts = useMemo(() => subtaskCountsQuery.data ?? new Map<string, SubtaskCount>(), [subtaskCountsQuery.data])
  const tasksQuery = useVisibleTasks(showDone ? 'completed' : 'open')
  const saveOrder = useSaveTaskOrder()
  const folders = useMemo(() => foldersQuery.data ?? [], [foldersQuery.data])
  const folderById = useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders])
  const placement = useMemo(() => itemsQuery.data ?? new Map<string, string>(), [itemsQuery.data])
  const positions = useMemo(() => positionsQuery.data ?? new Map<string, number>(), [positionsQuery.data])
  const photos = useMemo(
    () =>
      new Map(
        (avatarsQuery.data ?? [])
          .filter((row) => row.avatarUrl)
          .map((row) => [row.id, row.avatarUrl as string]),
      ),
    [avatarsQuery.data],
  )
  const activeFolder = folderId ? folderById.get(folderId) : undefined
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropHint, setDropHint] = useState<{ id: string; after: boolean } | null>(null)

  const tasks = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('ru')
    const filtered = (tasksQuery.data ?? []).filter((task) => {
      const placed = placement.get(task.id)
      if (folderId) {
        if (placed !== folderId) return false
      } else {
        if (!includeSorted && placed) return false
        if (view === 'mine' && task.assigneeId !== user?.id) return false
        if (view === 'created' && task.createdBy !== user?.id) return false
      }
      if (!term) return true
      return [task.title, task.assigneeName, ...task.orders.flatMap((order) => [order.number, order.customerName])]
        .join(' ')
        .toLocaleLowerCase('ru')
        .includes(term)
    })
    // Личный порядок: сначала новые (ещё не перетаскивались), затем по сохранённой позиции.
    return filtered
      .map((task, index) => ({ task, index, position: positions.get(task.id) }))
      .sort((a, b) => {
        if (a.position === undefined && b.position === undefined) return a.index - b.index
        if (a.position === undefined) return -1
        if (b.position === undefined) return 1
        return a.position - b.position
      })
      .map((entry) => entry.task)
  }, [tasksQuery.data, placement, folderId, includeSorted, view, user?.id, search, positions])

  function handleDrop(event: DragEvent, target: TaskListItem) {
    const draggedId = readDraggedTaskId(event)
    const hint = dropHint
    setDropHint(null)
    setDragId(null)
    if (!draggedId || draggedId === target.id) return
    event.preventDefault()
    const ids = tasks.map((task) => task.id).filter((id) => id !== draggedId)
    const targetIndex = ids.indexOf(target.id)
    if (targetIndex < 0) return
    ids.splice(hint?.after ? targetIndex + 1 : targetIndex, 0, draggedId)
    saveOrder.mutate(ids, {
      onError: (error) => toast.error(getErrorMessage(error)),
    })
  }

  const selected = tasks.find((task) => task.id === selectedId) ?? null

  function patch(next: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(next)) {
      if (value === null) params.delete(key)
      else params.set(key, value)
    }
    setSearchParams(params, { replace: true })
  }

  function select(task: TaskListItem) {
    // На широком экране — карточка справа, на узком — выезжающая панель.
    if (window.matchMedia('(min-width: 1024px)').matches) {
      patch({ task: task.id })
    } else {
      setSheetTaskId(task.id)
    }
  }

  const title = activeFolder ? activeFolder.name : folderId ? 'Папка' : tasksViewLabels[view]
  const subtitle = tasksQuery.isLoading
    ? 'Загрузка…'
    : `${tasks.length} ${showDone ? 'выполненных' : 'открытых'}${
        !folderId ? (includeSorted ? ' · вместе с разложенными по папкам' : ' · без папки') : ''
      }`

  return (
    <PhotoContext.Provider value={photos}>
    <SubtaskCountsContext.Provider value={subtaskCounts}>
    <div className="flex min-h-[calc(100dvh-2rem)] w-full min-w-0 flex-col gap-4">
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            {activeFolder ? (
              <span className="size-3 rounded-[3px]" style={{ backgroundColor: activeFolder.color }} />
            ) : null}
            <span className="text-xl font-semibold tracking-tight">{title}</span>
          </span>
        }
        description={subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5 rounded-[11px] bg-card p-0.5 shadow-[0_1px_2px_rgba(33,37,41,.06)]">
              {!folderId ? (
                <>
                  <IconToggle
                    label="Только без папки"
                    active={!includeSorted}
                    onClick={() => patch({ sorted: null })}
                  >
                    <Inbox className="size-[17px]" aria-hidden="true" />
                  </IconToggle>
                  <IconToggle
                    label="Все, вместе с разложенными по папкам"
                    active={includeSorted}
                    onClick={() => patch({ sorted: '1' })}
                  >
                    <Layers className="size-[17px]" aria-hidden="true" />
                  </IconToggle>
                  <span className="mx-0.5 h-5 w-px bg-[#DEE2E6]" aria-hidden="true" />
                </>
              ) : null}
              <IconToggle
                label={showDone ? 'Показать открытые' : 'Показать выполненные'}
                active={showDone}
                onClick={() => patch({ done: showDone ? null : '1', task: null })}
              >
                <CheckCheck className="size-[17px]" aria-hidden="true" />
              </IconToggle>
            </div>
            <TaskFolderEditor
              side="bottom"
              nextSortOrder={folders.length}
              trigger={
                <button
                  type="button"
                  aria-label="Новая папка"
                  title="Новая папка"
                  className="flex size-[38px] items-center justify-center rounded-[9px] bg-card text-[#495057] shadow-[0_1px_2px_rgba(33,37,41,.06)] hover:bg-[#F8F9FA]"
                >
                  <FolderPlus className="size-[18px]" aria-hidden="true" />
                </button>
              }
            />
            <label
              className={cn(
                // Вид поиска — вариант B «подсветка фоном» (как SearchInput).
                'flex h-[38px] w-56 items-center gap-2 rounded-[9px] border px-3 text-sm transition-colors',
                'focus-within:border-[#9DBCE8] focus-within:bg-card focus-within:font-normal focus-within:text-foreground',
                search
                  ? 'border-[#BCD3F0] bg-[#E7F0FB] font-medium text-[#174EA6]'
                  : 'border-input bg-card',
              )}
            >
              <Search className={cn('size-4 shrink-0', search ? 'text-[#174EA6]' : 'text-[#6C757D]')} aria-hidden="true" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Поиск задач"
                aria-label="Поиск задач"
                className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[#6C757D]"
              />
            </label>
            {canCreate ? (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="flex h-[38px] items-center gap-1.5 rounded-[9px] bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="size-4" aria-hidden="true" />
                Новая задача
              </button>
            ) : null}
          </div>
        }
      />

      {foldersQuery.error || positionsQuery.error ? (
        <p className="rounded-lg bg-[#FDF1F0] px-3 py-2 text-sm text-[#7A271A]">
          Папки или порядок задач не загрузились: {getErrorMessage(foldersQuery.error ?? positionsQuery.error)}. Проверьте,
          применено ли обновление базы.
        </p>
      ) : null}

      {tasksQuery.error ? (
        <ErrorState description={getErrorMessage(tasksQuery.error)} onRetry={() => void tasksQuery.refetch()} />
      ) : null}

      <div className="flex min-h-0 flex-1 gap-4">
        <div className={cn(cardClass, 'flex w-full min-w-0 flex-col gap-0.5 self-start p-1.5 lg:w-[470px] lg:shrink-0')}>
          {tasksQuery.isLoading ? <LoadingState label="Загрузка задач" className="min-h-40" /> : null}
          {!tasksQuery.isLoading && tasks.length === 0 ? (
            <EmptyState
              className="border-0 bg-transparent py-10"
              title={folderId ? 'В папке пусто' : 'Задач нет'}
              description={
                folderId
                  ? 'Переложите сюда задачу кнопкой «В папку» в её карточке.'
                  : includeSorted
                    ? 'Здесь появятся задачи этого раздела.'
                    : 'Все задачи разложены по папкам — или их пока нет.'
              }
            />
          ) : null}
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              folder={includeSorted || folderId ? folderById.get(placement.get(task.id) ?? '') : undefined}
              selected={task.id === selected?.id}
              dragging={dragId === task.id}
              dropHint={dropHint?.id === task.id ? (dropHint.after ? 'after' : 'before') : null}
              onSelect={() => select(task)}
              onDragStart={(event) => {
                event.dataTransfer.setData(TASK_DRAG_MIME, task.id)
                event.dataTransfer.effectAllowed = 'move'
                setDragId(task.id)
              }}
              onDragEnd={() => {
                setDragId(null)
                setDropHint(null)
              }}
              onDragOver={(event) => {
                if (!isTaskDrag(event)) return
                event.preventDefault()
                const rect = event.currentTarget.getBoundingClientRect()
                const after = event.clientY > rect.top + rect.height / 2
                if (dropHint?.id !== task.id || dropHint.after !== after) setDropHint({ id: task.id, after })
              }}
              onDrop={(event) => handleDrop(event, task)}
            />
          ))}
        </div>

        <div className="hidden min-w-0 flex-1 lg:block">
          {selected ? (
            <TaskPanel
              key={selected.id}
              task={selected}
              folders={folders}
              folderId={placement.get(selected.id) ?? null}
              onEdit={() => setSheetTaskId(selected.id)}
            />
          ) : (
            <div className={cn(cardClass, 'flex h-64 flex-col items-center justify-center gap-1 text-center')}>
              <p className="text-sm font-medium">Выберите задачу</p>
              <p className="text-sm text-muted-foreground">Карточка откроется здесь.</p>
            </div>
          )}
        </div>
      </div>

      {canCreate ? <CreateTaskDialog open={createOpen} onOpenChange={setCreateOpen} /> : null}
      <TaskDetailSheet
        taskId={sheetTaskId}
        open={Boolean(sheetTaskId)}
        onOpenChange={(open) => {
          if (!open) setSheetTaskId(null)
        }}
      />
    </div>
    </SubtaskCountsContext.Provider>
    </PhotoContext.Provider>
  )
}

function TaskRow({
  task,
  folder,
  selected,
  dragging,
  dropHint,
  onSelect,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: {
  task: TaskListItem
  folder: TaskFolder | undefined
  selected: boolean
  dragging: boolean
  dropHint: 'before' | 'after' | null
  onSelect: () => void
  onDragStart: (event: DragEvent<HTMLDivElement>) => void
  onDragEnd: () => void
  onDragOver: (event: DragEvent<HTMLDivElement>) => void
  onDrop: (event: DragEvent<HTMLDivElement>) => void
}) {
  const openSheet = useOpenEntitySheet()
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
      className={cn(
        'group/row relative flex cursor-pointer items-start gap-2.5 rounded-[10px] py-2.5 pr-3.5 pl-1.5 text-left transition-colors',
        selected ? 'bg-[#E7F0FB] shadow-[inset_0_0_0_1px_#BCD3F0]' : 'hover:bg-[#F8F9FA]',
        dragging && 'opacity-40',
      )}
    >
      {dropHint ? (
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute right-2 left-2 h-0.5 rounded-full bg-primary',
            dropHint === 'before' ? '-top-px' : '-bottom-px',
          )}
        />
      ) : null}
      <GripVertical
        className="mt-1 size-3.5 shrink-0 cursor-grab text-[#ADB5BD] opacity-0 transition-opacity group-hover/row:opacity-100"
        aria-hidden="true"
      />
      {/* Слева — кто поставил задачу; галочка «выполнено» — справа. */}
      <span className="mt-0.5">
        <PersonAvatar id={task.createdBy} name={task.createdByName} size={26} label="Поставил" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={cn('truncate text-[14.5px] font-medium', task.completed && 'text-muted-foreground line-through')}>
          {task.title}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">
          {folder ? (
            <span
              className="size-[7px] shrink-0 rounded-[2px]"
              style={{ backgroundColor: folder.color }}
              title={folder.name}
              aria-label={`Папка ${folder.name}`}
              role="img"
            />
          ) : null}
          {task.orderId ? (
            <>
              <button
                type="button"
                className="shrink-0 font-semibold text-primary hover:underline"
                title={`Открыть заказ ${task.orderNumber}`}
                onClick={(event) => {
                  event.stopPropagation()
                  if (task.orderId) openSheet('order', task.orderId)
                }}
              >
                {task.orderNumber}
              </button>
              {task.orders.length > 1 ? (
                <span
                  className="shrink-0 rounded-md bg-[#E7F0FB] px-1.5 text-[11.5px] font-semibold text-[#174EA6]"
                  title={`Все заказы: ${task.orders.map((order) => order.number).join(', ')}`}
                >
                  +{task.orders.length - 1}
                </span>
              ) : null}
              <span aria-hidden="true">·</span>
            </>
          ) : null}
          <span className="truncate">
            {[...new Set(task.orders.map((order) => order.customerName).filter(Boolean))].join(', ') ||
              (task.orderId ? '' : 'без заказа')}
          </span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-3 self-center">
        <SubtaskBadge taskId={task.id} />
        <span className={cn('text-[12.5px] font-semibold', dueTone(task))}>{dueLabel(task)}</span>
        <span
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <TaskCompleteControl task={task} />
        </span>
      </span>
    </div>
  )
}

function PropertyCell({ label, divider, children }: { label: string; divider?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-1.5 px-4 py-3',
        divider && 'border-t border-[#DEE2E6] xl:border-t-0 xl:border-l',
      )}
    >
      <span className="text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">{label}</span>
      <span className="flex min-w-0">{children}</span>
    </div>
  )
}

/** Цвет плашки срока: просрочено — красный, сегодня/завтра — оранжевый, иначе серый. */
function dueChipClass(task: TaskListItem) {
  if (!task.dueDate) return 'bg-[#F8F9FA] text-[#6C757D]'
  if (isTaskOverdue(task.dueDate, task.completed)) return 'bg-[#FDECEC] text-[#B42318]'
  const date = new Date(task.dueDate)
  const soon = new Date()
  soon.setDate(soon.getDate() + 1)
  soon.setHours(23, 59, 59, 999)
  if (date <= soon) return 'bg-[#FFF0D6] text-[#8A4B00]'
  return 'bg-[#F1F3F5] text-[#495057]'
}

/** Значок «3/5» в строке списка: только у задач с подзадачами. */
function SubtaskBadge({ taskId }: { taskId: string }) {
  const counts = useContext(SubtaskCountsContext).get(taskId)
  if (!counts || counts.total === 0) {
    return null
  }
  const percent = Math.round((counts.done / counts.total) * 100)
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-[7px] bg-[#E7F0FB] px-2 py-0.5 text-[12.5px] font-semibold text-[#1C64D8] tabular-nums"
      title={`Подзадачи: выполнено ${counts.done} из ${counts.total}`}
    >
      <span className="h-1 w-7 overflow-hidden rounded-full bg-[#BCD3F0]" aria-hidden="true">
        <span className="block h-full bg-[#1C64D8]" style={{ width: `${percent}%` }} />
      </span>
      {counts.done}/{counts.total}
    </span>
  )
}

function TaskPanel({
  task,
  folders,
  folderId,
  onEdit,
}: {
  task: TaskListItem
  folders: TaskFolder[]
  folderId: string | null
  onEdit: () => void
}) {
  const detail = useTask(task.id)
  const setFolder = useSetTaskFolder()
  const folder = folders.find((item) => item.id === folderId)
  const body = detail.data?.body ?? task.body
  const highPriority = task.priority === 'high'

  async function moveTo(nextFolderId: string | null) {
    try {
      await setFolder.mutateAsync({ taskId: task.id, folderId: nextFolderId })
      const target = folders.find((item) => item.id === nextFolderId)
      toast.success(target ? `Задача в папке «${target.name}»` : 'Задача убрана из папки')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <section
      className={cn(cardClass, 'sticky top-4 flex flex-col overflow-hidden shadow-[0_2px_8px_rgba(33,37,41,.08)]')}
      aria-label="Карточка задачи"
    >
      <div className="flex flex-col gap-3 px-6 pt-4 pb-1">
        <div className="flex flex-wrap items-center gap-2.5 text-[12.5px] text-muted-foreground">
          {folder ? (
            <span className="inline-flex items-center gap-1.5 rounded-[7px] bg-card px-2 py-0.5 font-medium text-[#343A40] shadow-[0_0_0_1px_#DEE2E6]">
              <span className="size-2 rounded-[2px]" style={{ backgroundColor: folder.color }} />
              {folder.name}
            </span>
          ) : (
            <span className="rounded-[7px] border border-dashed border-[#CED4DA] px-2 py-0.5">Без папки</span>
          )}
          <span>
            Поставил <span className="font-medium text-[#495057]">{task.createdByName || '—'}</span> ·{' '}
            {formatDate(task.createdAt)}
          </span>
        </div>
        <div className="flex items-start gap-3">
          <h2
            className={cn(
              'text-[22px] leading-snug font-bold break-words text-[#212529]',
              task.completed && 'text-muted-foreground line-through',
            )}
          >
            {task.title}
          </h2>
        </div>
      </div>

      <div className="flex flex-col gap-5 px-6 py-5">
        <div className="grid grid-cols-1 rounded-xl border border-[#CED4DA] xl:grid-cols-3">
          <PropertyCell label="Исполнитель">
            <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-lg bg-[#F1F3F5] pr-2.5 pl-1 text-sm font-semibold">
              <PersonAvatar id={task.assigneeId} name={task.assigneeName} size={20} />
              <span className="truncate">{task.assigneeName || 'Не назначен'}</span>
            </span>
          </PropertyCell>
          <PropertyCell label="Срок" divider>
            <span className={cn('inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold', dueChipClass(task))}>
              <CalendarDays className="size-3.5" aria-hidden="true" />
              {dueLabel(task)}
            </span>
          </PropertyCell>
          <PropertyCell label="Приоритет" divider>
            <span
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold',
                highPriority
                  ? 'bg-[#B42318] text-white'
                  : task.priority === 'low'
                    ? 'bg-[#F8F9FA] text-[#6C757D]'
                    : 'bg-[#F1F3F5] text-[#495057]',
              )}
            >
              <Flag className="size-3.5" aria-hidden="true" />
              {taskPriorityLabels[task.priority]}
            </span>
          </PropertyCell>
        </div>

        <TaskDescriptionAndSubtasks
          task={{ id: task.id, assigneeId: task.assigneeId, createdBy: task.createdBy }}
          body={body}
        />

        {task.orders.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
              {task.orders.length > 1 ? `Заказы · ${task.orders.length}` : 'Заказ'}
            </span>
            {task.orders.map((order) => (
              <OrderBlock
                key={order.id}
                orderId={order.id}
                fallbackNumber={order.number}
                fallbackCustomer={order.customerName}
              />
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 border-t border-[#E9ECEF] pt-4">
          <TaskCompleteControl task={task} variant="button" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={setFolder.isPending}
                className="flex h-9 items-center gap-1.5 rounded-[9px] border border-[#CED4DA] bg-card px-3.5 text-sm font-medium hover:bg-[#F8F9FA]"
              >
                <FolderInput className="size-4 text-muted-foreground" aria-hidden="true" />
                В папку…
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-52">
              {folders.length === 0 ? (
                <p className="px-2 py-1.5 text-sm text-muted-foreground">
                  Папок пока нет — создайте кнопкой с папкой вверху или в меню слева.
                </p>
              ) : null}
              {folders.map((item) => (
                <DropdownMenuItem key={item.id} disabled={item.id === folderId} onSelect={() => void moveTo(item.id)}>
                  <span className="size-2 rounded-[2px]" style={{ backgroundColor: item.color }} />
                  {item.name}
                </DropdownMenuItem>
              ))}
              {folderId ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void moveTo(null)}>Убрать из папки</DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            onClick={onEdit}
            className="h-9 rounded-[9px] border border-[#CED4DA] bg-card px-3.5 text-sm font-medium hover:bg-[#F8F9FA]"
          >
            Изменить
          </button>
        </div>
      </div>
    </section>
  )
}

function OrderBlock({
  orderId,
  fallbackNumber,
  fallbackCustomer,
}: {
  orderId: string
  fallbackNumber: string
  fallbackCustomer: string
}) {
  const openSheet = useOpenEntitySheet()
  const order = useOrder(orderId)
  const data = order.data

  return (
    <button
      type="button"
      onClick={() => openSheet('order', orderId)}
      className="flex items-center gap-3.5 rounded-xl border border-[#CED4DA] bg-card px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(33,37,41,.05)] transition-colors hover:border-[#ADB5BD] hover:bg-[#F8F9FA]"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[#343A40]">
        <FileText className="size-[18px] text-white" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-base font-bold">{data?.number || fallbackNumber}</span>
          {data?.statusName ? (
            <OrderStatusBadge code={data.statusCode} name={data.statusName} className="text-[11px]" />
          ) : null}
        </span>
        {data?.deviceLabel ? <span className="truncate text-[13.5px] text-[#343A40]">{data.deviceLabel}</span> : null}
        <span className="truncate text-[13px] text-muted-foreground">{data?.customerName || fallbackCustomer}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1 rounded-lg bg-[#E7F0FB] px-2.5 py-1.5 text-[13px] font-semibold text-primary">
        Открыть
        <ArrowUpRight className="size-3.5" aria-hidden="true" />
      </span>
    </button>
  )
}
