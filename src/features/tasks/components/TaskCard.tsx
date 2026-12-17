import { useMemo, useRef, useState, type ReactNode } from 'react'
import { addDays } from 'date-fns'
import { CalendarDays, Check, FileText, Flag, FolderInput, Paperclip, Pencil } from 'lucide-react'
import { toast } from 'sonner'

import { EntitySheetLink } from '@/components/shared/EntitySheetLink'
import { FileDropZone } from '@/components/shared/FileDropZone'
import { SearchInput } from '@/components/shared/SearchInput'
import { TimePicker } from '@/components/shared/TimePicker'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useSheetDirty } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { useCurrentUser, useHasPermission } from '@/features/auth'
import { useActiveEmployees, useEmployeeAvatars } from '@/features/users/hooks/use-users'
import { Permission } from '@/lib/constants/permissions'
import { TaskPriority, taskPriorityLabels } from '@/lib/constants/tasks'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { formatDate, toDate } from '@/lib/utils/date'
import { DOC_FILE_ACCEPT } from '@/lib/utils/doc-files'

import { useSetTaskFolder, useTaskFolderItems, useTaskFolders } from '../hooks/use-task-folders'
import { usePatchTask, useSetTaskOrders, useTask } from '../hooks/use-tasks'
import { canMutateTaskAccess } from '../lib/task-access'
import { taskDocsTitle, type TaskListItem, type UpdateTaskInput } from '../services/tasks-service'
import { PersonAvatar, PhotoContext, PropertyCell, OrderBlock, dueChipClass, dueLabel } from './task-card-parts'
import { TaskCompleteControl } from './TaskCompleteControl'
import { TaskDeleteControl } from './TaskDeleteControl'
import { TaskFilesList, useAddTaskFiles } from './TaskFiles'
import { TaskOrdersPicker } from './TaskOrderPicker'
import { TaskDescriptionAndSubtasks } from './TaskSubtasks'

const capClass = 'text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase'
const chipClass = 'inline-flex h-7 max-w-full items-center gap-1.5 rounded-lg text-sm font-semibold'
/** Плашка, которую можно нажать: подсветка при наведении и пока открыто меню. */
const editableClass =
  'cursor-pointer hover:shadow-[0_0_0_1.5px_#9DBCE8] focus-visible:shadow-[0_0_0_1.5px_var(--primary)] focus-visible:outline-none data-[state=open]:shadow-[0_0_0_1.5px_var(--primary)]'
const secondaryButtonClass =
  'flex h-9 items-center gap-1.5 rounded-[9px] border border-[#CED4DA] bg-card px-3.5 text-sm font-medium hover:bg-[#F8F9FA] disabled:opacity-60'

type SavePatch = (patch: Partial<UpdateTaskInput>) => Promise<boolean>

/**
 * Карточка задачи (вариант A, 17.12.2026): всё меняется по нажатию и сохраняется сразу,
 * отдельной кнопки «Изменить» нет. Файл можно перетащить в любое место карточки.
 */
export function TaskCard({
  task: listed,
  showDelete = false,
  titleClassName,
}: {
  task: TaskListItem
  /** Корзина внизу (в боковом окне она уже есть сверху). */
  showDelete?: boolean
  titleClassName?: string
}) {
  const detail = useTask(listed.id)
  // В списке описание обрезано — полное приходит с карточкой.
  const task = detail.data ?? listed
  const user = useCurrentUser()
  const canUpdate = useHasPermission(Permission.TasksUpdate)
  const canManageOthers = useHasPermission(Permission.TasksManageOthers)
  const canEdit =
    Boolean(detail.data) &&
    canMutateTaskAccess({
      assigneeId: task.assigneeId,
      createdBy: task.createdBy,
      currentUserId: user?.id,
      canUpdate,
      canManageOthers,
    })
  const patch = usePatchTask(task.id)
  const addFiles = useAddTaskFiles(task.id)
  const picker = useRef<HTMLInputElement>(null)
  const avatarsQuery = useEmployeeAvatars()
  const photos = useMemo(
    () => new Map((avatarsQuery.data ?? []).flatMap((row) => (row.avatarUrl ? [[row.id, row.avatarUrl] as const] : []))),
    [avatarsQuery.data],
  )

  const save: SavePatch = async (input) => {
    try {
      await patch.mutateAsync(input)
      return true
    } catch (error) {
      toast.error(getErrorMessage(error))
      return false
    }
  }

  return (
    <PhotoContext.Provider value={photos}>
      <FileDropZone enabled={canEdit && !addFiles.progress} onFiles={(files) => void addFiles.add(files)}>
        <div className={cn('flex flex-col gap-3 px-6 pt-4 pb-1', titleClassName)}>
          <TaskOrigin task={task} />
          <TaskTitle key={task.title} task={task} canEdit={canEdit} onSave={save} />
        </div>

        <div className="flex flex-col gap-5 px-6 py-5">
          <div className="grid grid-cols-1 rounded-xl border border-[#CED4DA] xl:grid-cols-3">
            <PropertyCell label="Исполнитель">
              <AssigneeProperty task={task} canEdit={canEdit} onSave={save} />
            </PropertyCell>
            <PropertyCell label="Срок" divider>
              <DueProperty task={task} canEdit={canEdit} onSave={save} />
            </PropertyCell>
            <PropertyCell label="Приоритет" divider>
              <PriorityProperty task={task} canEdit={canEdit} onSave={save} />
            </PropertyCell>
          </div>

          <TaskDescriptionAndSubtasks
            task={{ id: task.id, assigneeId: task.assigneeId, createdBy: task.createdBy }}
            description={<TaskDescription key={task.body} task={task} canEdit={canEdit} onSave={save} />}
          />

          <TaskFilesList taskId={task.id} canEdit={canEdit} />

          {task.docs ? (
            <div className="flex flex-col gap-1.5">
              <span className={capClass}>{taskDocsTitle[task.docs.sheet]}</span>
              <EntitySheetLink
                kind={task.docs.sheet}
                id={task.docs.id}
                className="flex items-center gap-2.5 rounded-[10px] border border-[#E9ECEF] px-3.5 py-3 text-sm font-semibold hover:bg-[#F8F9FA] hover:no-underline"
              >
                <FileText className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 truncate">{task.docs.name}</span>
              </EntitySheetLink>
            </div>
          ) : null}

          <TaskOrders task={task} canEdit={canEdit} />

          <div className="flex flex-wrap items-center gap-2 border-t border-[#E9ECEF] pt-4">
            <TaskCompleteControl task={task} variant="button" size="default" />
            <FolderMenu taskId={task.id} />
            {canEdit ? (
              <>
                <button
                  type="button"
                  className={secondaryButtonClass}
                  disabled={Boolean(addFiles.progress)}
                  onClick={() => picker.current?.click()}
                >
                  <Paperclip className="size-4 text-muted-foreground" aria-hidden="true" />
                  {addFiles.progress
                    ? `Загрузка ${addFiles.progress.done} из ${addFiles.progress.total}`
                    : 'Добавить файлы'}
                </button>
                <input
                  ref={picker}
                  type="file"
                  multiple
                  accept={DOC_FILE_ACCEPT}
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Добавить файлы к задаче"
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? [])
                    event.target.value = ''
                    void addFiles.add(files)
                  }}
                />
              </>
            ) : null}
            {showDelete && canEdit ? (
              <div className="ml-auto">
                <TaskDeleteControl task={task} />
              </div>
            ) : null}
          </div>
        </div>
      </FileDropZone>
    </PhotoContext.Provider>
  )
}

/** Папка и кто поставил задачу. */
function TaskOrigin({ task }: { task: TaskListItem }) {
  const folder = useTaskFolder(task.id).folder
  return (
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
        Поставил <span className="font-medium text-[#495057]">{task.createdByName || '—'}</span>,{' '}
        {formatDate(task.createdAt)}
      </span>
    </div>
  )
}

type FieldProps = { task: TaskListItem; canEdit: boolean; onSave: SavePatch }

function TaskTitle({ task, canEdit, onSave }: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const className = cn(
    'text-[22px] leading-snug font-bold break-words text-[#212529]',
    task.completed && 'text-muted-foreground line-through',
  )

  async function commit() {
    if (draft === null) return true
    const title = draft.trim()
    if (!title) {
      toast.error('Укажите название задачи')
      return false
    }
    if (title !== task.title && !(await onSave({ title }))) return false
    setDraft(null)
    return true
  }
  useDraftGuard(draft !== null && draft !== task.title, commit)

  if (draft !== null) {
    return (
      <Input
        aria-label="Название задачи"
        value={draft}
        autoFocus
        maxLength={500}
        className="h-10 text-[18px] font-bold md:text-[18px]"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            event.stopPropagation()
            setDraft(null)
          }
        }}
      />
    )
  }
  return (
    <h2 className={className}>
      {canEdit ? (
        <button
          type="button"
          title="Изменить название"
          className="-mx-1.5 rounded-lg px-1.5 text-left hover:bg-[#F1F3F5]"
          onClick={() => setDraft(task.title)}
        >
          {task.title}
        </button>
      ) : (
        task.title
      )}
    </h2>
  )
}

function TaskDescription({ task, canEdit, onSave }: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null)

  async function commit() {
    if (draft === null) return true
    const body = draft.trim()
    if (body !== task.body && !(await onSave({ body }))) return false
    setDraft(null)
    return true
  }
  useDraftGuard(draft !== null && draft.trim() !== task.body, commit)

  if (draft !== null) {
    return (
      <div className="flex flex-col gap-1">
        <Textarea
          aria-label="Описание"
          value={draft}
          autoFocus
          rows={3}
          placeholder="Что нужно сделать"
          className="text-[14.5px] leading-relaxed md:text-[14.5px]"
          onFocus={(event) => event.target.setSelectionRange(event.target.value.length, event.target.value.length)}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              setDraft(null)
            }
          }}
        />
        <span className="text-[12.5px] text-muted-foreground">Сохранится само, когда нажмёте в другое место</span>
      </div>
    )
  }
  const text = task.body ? (
    <span className="block text-[14.5px] leading-relaxed break-words whitespace-pre-wrap text-[#212529]">{task.body}</span>
  ) : (
    <span className="block text-sm text-muted-foreground">{canEdit ? 'Добавить описание' : 'Описания нет.'}</span>
  )
  return canEdit ? (
    <button
      type="button"
      title={task.body ? 'Изменить описание' : undefined}
      className="-mx-2 -my-1 rounded-lg px-2 py-1 text-left hover:bg-[#F1F3F5]"
      onClick={() => setDraft(task.body)}
    >
      {text}
    </button>
  ) : (
    text
  )
}

/** Закрывают боковое окно с незаконченной правкой — сначала сохранить. */
function useDraftGuard(dirty: boolean, commit: () => Promise<boolean>) {
  useSheetDirty(dirty, async () => {
    if (!(await commit())) throw new Error('not saved')
  })
}

function AssigneeProperty({ task, canEdit, onSave }: FieldProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const employees = useActiveEmployees().data ?? []
  const term = search.trim().toLocaleLowerCase('ru')
  const shown = employees.filter((row) => row.fullName.toLocaleLowerCase('ru').includes(term))
  const chip = (
    <>
      <PersonAvatar id={task.assigneeId} name={task.assigneeName} size={20} />
      <span className="truncate">{task.assigneeName || 'Не назначен'}</span>
    </>
  )
  const className = cn(chipClass, 'bg-[#F1F3F5] pr-2.5 pl-1')
  if (!canEdit) {
    return <span className={className}>{chip}</span>
  }

  function pick(assigneeId: string | null) {
    setOpen(false)
    if (assigneeId !== task.assigneeId) void onSave({ assigneeId })
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setSearch('')
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Исполнитель: ${task.assigneeName || 'не назначен'}`} className={cn(className, editableClass)}>
          {chip}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-72 flex-col gap-1 rounded-[10px] p-1.5">
        <SearchInput value={search} onChange={setSearch} label="Найти сотрудника" placeholder="Найти сотрудника" className="max-w-none" />
        <div className="max-h-64 overflow-y-auto">
          {shown.map((row) => (
            <MenuRow key={row.id} selected={row.id === task.assigneeId} onClick={() => pick(row.id)}>
              <PersonAvatar id={row.id} name={row.fullName} size={22} />
              <span className="truncate">{row.fullName}</span>
            </MenuRow>
          ))}
          {shown.length === 0 ? <p className="px-2.5 py-2 text-sm text-muted-foreground">Никого не нашли</p> : null}
        </div>
        <div className="border-t pt-1">
          <MenuRow selected={!task.assigneeId} onClick={() => pick(null)}>
            <span className="text-[#495057]">Не назначен</span>
          </MenuRow>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function PriorityProperty({ task, canEdit, onSave }: FieldProps) {
  const [open, setOpen] = useState(false)
  const className = cn(
    chipClass,
    'px-2.5',
    task.priority === 'high'
      ? 'bg-[#B42318] text-white'
      : task.priority === 'low'
        ? 'bg-[#F8F9FA] text-[#6C757D]'
        : 'bg-[#F1F3F5] text-[#495057]',
  )
  const chip = (
    <>
      <Flag className="size-3.5" aria-hidden="true" />
      {taskPriorityLabels[task.priority]}
    </>
  )
  if (!canEdit) {
    return <span className={className}>{chip}</span>
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Приоритет: ${taskPriorityLabels[task.priority]}`} className={cn(className, editableClass)}>
          {chip}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-48 rounded-[10px] p-1.5">
        {[TaskPriority.High, TaskPriority.Normal, TaskPriority.Low].map((priority) => (
          <MenuRow
            key={priority}
            selected={priority === task.priority}
            onClick={() => {
              setOpen(false)
              if (priority !== task.priority) void onSave({ priority })
            }}
          >
            <Flag
              className={cn('size-4', priority === 'high' ? 'text-[#B42318]' : priority === 'low' ? 'text-[#868E96]' : 'text-[#495057]')}
              aria-hidden="true"
            />
            {taskPriorityLabels[priority]}
          </MenuRow>
        ))}
      </PopoverContent>
    </Popover>
  )
}

function DueProperty({ task, canEdit, onSave }: FieldProps) {
  const [open, setOpen] = useState(false)
  const [due, setDue] = useState<Date | null>(null)
  const [month, setMonth] = useState(() => new Date())
  const className = cn(chipClass, 'px-2.5', dueChipClass(task))
  const chip = (
    <>
      <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{dueLabel(task)}</span>
    </>
  )
  if (!canEdit) {
    return <span className={className}>{chip}</span>
  }

  function change(next: Date | null) {
    setDue(next)
    void onSave({ dueDate: next ? next.toISOString() : null })
  }

  /** День меняем, время оставляем; если срока не было — 9:00, как в новой задаче. */
  function pickDay(day: Date) {
    const next = new Date(day)
    next.setHours(due?.getHours() ?? 9, due?.getMinutes() ?? 0, 0, 0)
    change(next)
  }

  function quick(days: number) {
    pickDay(addDays(new Date(), days))
    setOpen(false)
  }

  const time = due ? `${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}` : ''

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          const current = task.dueDate ? toDate(task.dueDate) : null
          setDue(current)
          setMonth(current ?? new Date())
        }
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Срок: ${dueLabel(task)}`} className={cn(className, editableClass)}>
          {chip}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-auto flex-col gap-3 rounded-[10px] p-3">
        <div className="flex gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={() => quick(0)}>
            Сегодня
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => quick(1)}>
            Завтра
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => quick(7)}>
            Через неделю
          </Button>
        </div>
        <Calendar month={month} selected={due} onMonthChange={setMonth} onSelect={pickDay} />
        <div className="flex items-center justify-between gap-2 border-t pt-3">
          <TimePicker
            value={time}
            disabled={!due}
            onChange={(value) => {
              if (!due) return
              const [hours, minutes] = value.split(':').map(Number)
              const next = new Date(due)
              next.setHours(hours || 0, minutes || 0, 0, 0)
              if (next.getTime() !== due.getTime()) change(next)
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            disabled={!due}
            onClick={() => {
              change(null)
              setOpen(false)
            }}
          >
            Убрать срок
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function MenuRow({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-[#E7F0FB] focus-visible:bg-[#E7F0FB] focus-visible:outline-none"
      onClick={onClick}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">{children}</span>
      {selected ? <Check className="size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
    </button>
  )
}

/** Заказы задачи. Менять список можно карандашом рядом с заголовком. */
function TaskOrders({ task, canEdit }: { task: TaskListItem; canEdit: boolean }) {
  const canReadOrders = useHasPermission(Permission.OrdersRead)
  const saveOrders = useSetTaskOrders(task.id)
  const [orders, setOrders] = useState<TaskListItem['orders'] | null>(null)
  // У задачи сборки заказ один и не меняется; задаче к документации или файлам заказы не нужны.
  const canPick = canEdit && canReadOrders && task.context !== 'assembly' && !(task.docs && task.orders.length === 0)
  if (task.orders.length === 0 && !canPick) {
    return null
  }

  async function close() {
    const next = orders
    setOrders(null)
    if (!next || next.map((row) => row.id).join() === task.orders.map((row) => row.id).join()) return
    try {
      await saveOrders.mutateAsync(next.map((row) => row.id))
      toast.success('Заказы задачи сохранены')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <span className={capClass}>{task.orders.length > 1 ? `Заказы (${task.orders.length})` : 'Заказ'}</span>
        {canPick ? (
          <Popover open={orders !== null} onOpenChange={(open) => (open ? setOrders(task.orders) : void close())}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Изменить заказы задачи"
                title="Изменить заказы задачи"
                disabled={saveOrders.isPending}
                className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-[#F1F3F5] hover:text-foreground"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="flex max-h-96 w-96 max-w-[90vw] flex-col gap-3 overflow-y-auto rounded-[10px] p-3">
              <TaskOrdersPicker orders={orders ?? task.orders} onChange={setOrders} />
              <Button type="button" size="sm" className="self-end" onClick={() => void close()}>
                Готово
              </Button>
            </PopoverContent>
          </Popover>
        ) : null}
      </div>
      {task.orders.length === 0 ? <span className="text-sm text-muted-foreground">Без заказа</span> : null}
      {task.orders.map((order) => (
        <OrderBlock
          key={order.id}
          orderId={order.id}
          fallbackNumber={order.number}
          fallbackCustomer={order.customerName}
          assembly={task.context === 'assembly'}
        />
      ))}
    </div>
  )
}

function useTaskFolder(taskId: string) {
  const folders = useTaskFolders().data ?? []
  const folderId = useTaskFolderItems().data?.get(taskId) ?? null
  return { folders, folderId, folder: folders.find((row) => row.id === folderId) }
}

function FolderMenu({ taskId }: { taskId: string }) {
  const { folders, folderId } = useTaskFolder(taskId)
  const setFolder = useSetTaskFolder()

  async function moveTo(nextFolderId: string | null) {
    try {
      await setFolder.mutateAsync({ taskId, folderId: nextFolderId })
      const target = folders.find((item) => item.id === nextFolderId)
      toast.success(target ? `Задача в папке «${target.name}»` : 'Задача убрана из папки')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={setFolder.isPending} className={secondaryButtonClass}>
          <FolderInput className="size-4 text-muted-foreground" aria-hidden="true" />
          В папку…
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-52">
        {folders.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">
            Папок пока нет: создайте их в разделе «Задачи».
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
  )
}
