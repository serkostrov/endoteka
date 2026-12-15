import { Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { useCurrentUser, useHasPermission } from '@/features/auth'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { useSubtaskMutations, useTaskSubtasks } from '../hooks/use-subtasks'
import { canMutateTaskAccess } from '../lib/task-access'
import type { TaskSubtask } from '../services/subtasks-service'

type TaskRef = { id: string; assigneeId: string | null; createdBy: string | null }

const capClass = 'text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase'

/**
 * Описание задачи + подзадачи (вариант B).
 * Блок прогресса справа от описания появляется, только когда у задачи есть подзадачи;
 * без подзадач описание занимает всю ширину.
 */
export function TaskDescriptionAndSubtasks({ task, body }: { task: TaskRef; body: string }) {
  const user = useCurrentUser()
  const canUpdate = useHasPermission(Permission.TasksUpdate)
  const canManageOthers = useHasPermission(Permission.TasksManageOthers)
  const canEdit = canMutateTaskAccess({
    assigneeId: task.assigneeId,
    createdBy: task.createdBy,
    currentUserId: user?.id,
    canUpdate,
    canManageOthers,
  })
  const subtasksQuery = useTaskSubtasks(task.id)
  const subtasks = subtasksQuery.data ?? []
  const done = subtasks.filter((item) => item.done).length
  const hasSubtasks = subtasks.length > 0
  const percent = hasSubtasks ? Math.round((done / subtasks.length) * 100) : 0

  return (
    <>
      <div className={cn('grid gap-5', hasSubtasks && 'xl:grid-cols-[minmax(0,1fr)_260px]')}>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className={capClass}>Описание</span>
          {body ? (
            <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap text-[#212529]">{body}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Описания нет.</p>
          )}
        </div>
        {hasSubtasks ? <ProgressCard done={done} total={subtasks.length} percent={percent} /> : null}
      </div>

      <SubtasksList taskId={task.id} subtasks={subtasks} canEdit={canEdit} loading={subtasksQuery.isLoading} />
    </>
  )
}

function ProgressCard({ done, total, percent }: { done: number; total: number; percent: number }) {
  const circumference = 2 * Math.PI * 26
  return (
    <div className="flex items-center gap-3.5 self-start rounded-xl bg-[#F8F9FA] p-3.5">
      <svg width="64" height="64" viewBox="0 0 64 64" role="img" aria-label={`Выполнено ${percent} процентов`}>
        <circle cx="32" cy="32" r="26" fill="none" stroke="#DEE2E6" strokeWidth="7" />
        <circle
          cx="32"
          cy="32"
          r="26"
          fill="none"
          stroke="#1C64D8"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${(circumference * percent) / 100} ${circumference}`}
          transform="rotate(-90 32 32)"
        />
        <text x="32" y="37" textAnchor="middle" fontSize="15" fontWeight="700" fill="#212529">
          {percent}%
        </text>
      </svg>
      <div className="flex flex-col gap-0.5">
        <span className="text-[15px] font-bold">
          {done} из {total} готово
        </span>
        <span className="text-[12.5px] text-muted-foreground">
          {done === total ? 'Все подзадачи выполнены' : 'Подзадачи этой задачи'}
        </span>
      </div>
    </div>
  )
}

function SubtasksList({
  taskId,
  subtasks,
  canEdit,
  loading,
}: {
  taskId: string
  subtasks: TaskSubtask[]
  canEdit: boolean
  loading: boolean
}) {
  const mutations = useSubtaskMutations(taskId)
  const [draft, setDraft] = useState('')

  if (loading || (subtasks.length === 0 && !canEdit)) {
    return null
  }

  async function run(action: () => Promise<unknown>) {
    try {
      await action()
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  async function addDraft() {
    const title = draft.trim()
    if (!title) return
    await run(async () => {
      await mutations.add.mutateAsync(title)
      setDraft('')
    })
  }

  return (
    <div className="flex flex-col gap-0.5 border-t border-dashed border-[#CED4DA] pt-4">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <span className={capClass}>Подзадачи</span>
        {subtasks.length > 0 ? (
          <span className="flex gap-1" aria-hidden="true">
            {subtasks.map((item) => (
              <span
                key={item.id}
                className={cn('h-[5px] w-6 rounded-full', item.done ? 'bg-[#1C64D8]' : 'bg-[#DEE2E6]')}
              />
            ))}
          </span>
        ) : null}
      </div>
      {subtasks.map((item) => (
        <SubtaskRow
          key={item.id}
          item={item}
          canEdit={canEdit}
          onToggle={() => void run(() => mutations.toggle.mutateAsync({ id: item.id, done: !item.done }))}
          onRename={(title) => run(() => mutations.rename.mutateAsync({ id: item.id, title }))}
          onDelete={() => void run(() => mutations.remove.mutateAsync(item.id))}
        />
      ))}
      {canEdit ? (
        <label className="mt-1.5 flex h-9 items-center gap-2 rounded-[9px] border border-dashed border-[#ADB5BD] px-3 text-[13.5px] text-[#495057] focus-within:border-solid focus-within:border-[#9DBCE8]">
          <Plus className="size-4 shrink-0" aria-hidden="true" />
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void addDraft()
              }
            }}
            disabled={mutations.add.isPending}
            placeholder="Добавить подзадачу и нажать Enter"
            aria-label="Новая подзадача"
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
          />
        </label>
      ) : null}
    </div>
  )
}

function SubtaskRow({
  item,
  canEdit,
  onToggle,
  onRename,
  onDelete,
}: {
  item: TaskSubtask
  canEdit: boolean
  onToggle: () => void
  onRename: (title: string) => Promise<void>
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(item.title)

  async function save() {
    const title = value.trim()
    setEditing(false)
    if (title && title !== item.title) {
      await onRename(title)
    } else {
      setValue(item.title)
    }
  }

  return (
    <div className="group flex min-h-9 items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-[#F8F9FA]">
      <button
        type="button"
        disabled={!canEdit}
        onClick={onToggle}
        aria-label={item.done ? 'Снять отметку' : 'Отметить выполненной'}
        aria-pressed={item.done}
        className={cn(
          'flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors disabled:cursor-default',
          item.done ? 'border-[#1C64D8] bg-[#1C64D8] text-white' : 'border-[#ADB5BD] bg-card',
        )}
      >
        {item.done ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : null}
      </button>
      {editing ? (
        <input
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void save()
            }
            if (event.key === 'Escape') {
              setValue(item.title)
              setEditing(false)
            }
          }}
          aria-label="Текст подзадачи"
          className="h-8 min-w-0 flex-1 rounded-[7px] border border-[#9DBCE8] bg-card px-2 text-sm outline-none"
        />
      ) : (
        <span
          className={cn('min-w-0 flex-1 text-sm break-words', item.done && 'text-[#868E96] line-through')}
        >
          {item.title}
        </span>
      )}
      {canEdit && !editing ? (
        <span className="flex shrink-0 gap-0.5 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
          <button
            type="button"
            onClick={() => {
              setValue(item.title)
              setEditing(true)
            }}
            aria-label="Изменить подзадачу"
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-[#E9ECEF] hover:text-foreground"
          >
            <Pencil className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label="Удалить подзадачу"
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-[#FFF5F5] hover:text-destructive"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
        </span>
      ) : null}
    </div>
  )
}
