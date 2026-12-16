import { toast } from 'sonner'
import { useState } from 'react'

import { DatePicker } from '@/components/shared/DatePicker'
import { EntitySheetLink } from '@/components/shared/EntitySheetLink'
import { ErrorState } from '@/components/shared/ErrorState'
import { LoadingState } from '@/components/shared/LoadingState'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  useSheetDirty,
  useSheetExitPresence,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { useCurrentUser, useHasPermission } from '@/features/auth'
import { Permission } from '@/lib/constants/permissions'
import { canAccessOwnedOrManagedTask, canMutateTaskAccess } from '../lib/task-access'
import {
  TASK_ASSIGNEE_NONE,
  TaskPriority,
  isTaskPriority,
  taskPriorityLabels,
  taskPriorityTone,
} from '@/lib/constants/tasks'
import { getErrorMessage } from '@/lib/errors'
import { formatDateTime, localDateTimeToIso } from '@/lib/utils/date'

import { TaskAssigneeSelect } from './TaskAssigneeSelect'
import { TaskCompleteControl } from './TaskCompleteControl'
import { TaskDeleteControl } from './TaskDeleteControl'
import { TaskOrdersPicker } from './TaskOrderPicker'
import { useSetTaskOrders, useTask, useUpdateTask } from '../hooks/use-tasks'
import { formatTaskDueDate, isTaskOverdue, type Task } from '../services/tasks-service'

type TaskDetailSheetProps = {
  taskId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function TaskDetailSheet({ taskId, open, onOpenChange }: TaskDetailSheetProps) {
  const presence = useSheetExitPresence(open, taskId)
  return (
    <Sheet open={presence.open} onOpenChange={onOpenChange}>
      {presence.id ? (
        <TaskDetailSheetContent key={presence.id} taskId={presence.id} onClose={() => onOpenChange(false)} />
      ) : null}
    </Sheet>
  )
}

function TaskDetailSheetContent({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const user = useCurrentUser()
  const canDelete = useHasPermission(Permission.TasksDelete)
  const canManageOthers = useHasPermission(Permission.TasksManageOthers)
  const taskQuery = useTask(taskId)
  const task = taskQuery.data
  const canDeleteTask =
    Boolean(task) &&
    canDelete &&
    canAccessOwnedOrManagedTask({
      assigneeId: task!.assigneeId,
      createdBy: task!.createdBy,
      currentUserId: user?.id,
      canManageOthers,
    })

  return (
    <SheetContent
      side="right"
      className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,40rem)]"
      actions={task && canDeleteTask ? <TaskDeleteControl task={task} onDeleted={onClose} /> : null}
    >
      {taskQuery.isLoading ? (
        <>
          <SheetHeader className="border-b pr-14">
            <SheetTitle>Задача</SheetTitle>
            <SheetDescription>Загрузка карточки.</SheetDescription>
          </SheetHeader>
          <LoadingState label="Загрузка задачи" className="min-h-40" />
        </>
      ) : taskQuery.error ? (
        <>
          <SheetHeader className="border-b pr-14">
            <SheetTitle>Задача</SheetTitle>
            <SheetDescription>Не удалось открыть карточку.</SheetDescription>
          </SheetHeader>
          <div className="px-4 py-4">
            <ErrorState description={getErrorMessage(taskQuery.error)} />
          </div>
        </>
      ) : !task ? (
        <>
          <SheetHeader className="border-b pr-14">
            <SheetTitle>Задача</SheetTitle>
            <SheetDescription>Запись не найдена.</SheetDescription>
          </SheetHeader>
          <div className="px-4 py-4">
            <ErrorState description="Задача не найдена." />
          </div>
        </>
      ) : (
        <TaskSheetCard key={`${task.id}-${task.completed}-${task.completedAt ?? ''}`} task={task} />
      )}
    </SheetContent>
  )
}

function TaskSheetCard({ task }: { task: Task }) {
  const user = useCurrentUser()
  const canUpdate = useHasPermission(Permission.TasksUpdate)
  const canManageOthers = useHasPermission(Permission.TasksManageOthers)
  const canMutate = canMutateTaskAccess({
    assigneeId: task.assigneeId,
    createdBy: task.createdBy,
    currentUserId: user?.id,
    canUpdate,
    canManageOthers,
  })
  const overdue = isTaskOverdue(task.dueDate, task.completed)
  const statusLabel = task.completed ? 'Выполнена' : overdue ? 'Просрочена' : 'Открыта'

  return (
    <>
      <SheetHeader className="space-y-3 border-b pr-14">
        <div className="min-w-0">
          <SheetTitle className="text-lg leading-snug">{task.title}</SheetTitle>
          <SheetDescription className="mt-1">
            {task.assigneeName ? `Исполнитель ${task.assigneeName}` : 'Без исполнителя'}
            {task.dueDate ? ` · срок ${formatTaskDueDate(task.dueDate)}` : ''}
          </SheetDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={task.completed ? 'success' : overdue ? 'danger' : 'neutral'}>{statusLabel}</StatusBadge>
          <StatusBadge tone={taskPriorityTone(task.priority)}>{taskPriorityLabels[task.priority]}</StatusBadge>
          {task.orderId && task.orderNumber ? (
            task.context === 'assembly' ? (
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <EntitySheetLink
                  kind="assembly"
                  id={task.orderId}
                  className="text-primary hover:underline"
                >
                  Сборка заказа {task.orderNumber}
                </EntitySheetLink>
                <EntitySheetLink
                  kind="order"
                  id={task.orderId}
                  className="text-muted-foreground hover:underline"
                >
                  Заказ {task.orderNumber}
                </EntitySheetLink>
              </span>
            ) : (
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                {task.orders.map((order) => (
                  <EntitySheetLink
                    key={order.id}
                    kind="order"
                    id={order.id}
                    className="text-primary hover:underline"
                  >
                    Заказ {order.number}
                  </EntitySheetLink>
                ))}
              </span>
            )
          ) : null}
          <span className="text-xs text-muted-foreground">
            {task.createdByName ? `Создал ${task.createdByName}` : 'Создана'}
            {` · ${formatDateTime(task.createdAt)}`}
          </span>
        </div>
      </SheetHeader>
      {canMutate ? (
        <TaskSheetForm task={task} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="space-y-3 overflow-y-auto px-4 py-4">
            <p className={`whitespace-pre-wrap text-sm ${task.body ? '' : 'text-muted-foreground'}`}>
              {task.body || 'Без описания.'}
            </p>
          </div>
          <SheetFooter className="mt-0 flex-row flex-wrap items-center justify-between gap-2 border-t">
            <TaskCompleteControl task={task} variant="button" size="default" />
            <SheetClose asChild>
              <Button type="button" variant="outline">
                Закрыть
              </Button>
            </SheetClose>
          </SheetFooter>
        </div>
      )}
    </>
  )
}

function TaskSheetForm({ task }: { task: Task }) {
  const update = useUpdateTask(task.id)
  const saveOrders = useSetTaskOrders(task.id)
  // У задачи сборки всегда один заказ — он не меняется.
  const canPickOrders = useHasPermission(Permission.OrdersRead) && task.context !== 'assembly'
  const [orders, setOrders] = useState(task.orders)
  const ordersChanged = orders.map((order) => order.id).join() !== task.orders.map((order) => order.id).join()
  const saving = update.isPending || saveOrders.isPending
  const [title, setTitle] = useState(task.title)
  const [body, setBody] = useState(task.body)
  const [assigneeId, setAssigneeId] = useState(task.assigneeId ?? TASK_ASSIGNEE_NONE)
  const [dueDate, setDueDate] = useState(task.dueDate ?? '')
  const [priority, setPriority] = useState(task.priority)
  const dirty =
    title !== task.title ||
    body !== task.body ||
    assigneeId !== (task.assigneeId ?? TASK_ASSIGNEE_NONE) ||
    dueDate !== (task.dueDate ?? '') ||
    priority !== task.priority ||
    ordersChanged
  useSheetDirty(dirty, persist)

  async function persist() {
    const trimmed = title.trim()
    if (!trimmed) {
      throw new Error('Укажите задачу')
    }
    await update.mutateAsync({
      title: trimmed,
      body: body.trim(),
      assigneeId: assigneeId === TASK_ASSIGNEE_NONE ? null : assigneeId,
      dueDate: localDateTimeToIso(dueDate),
      priority,
    })
    if (ordersChanged) {
      await saveOrders.mutateAsync(orders.map((order) => order.id))
    }
    toast.success('Сохранено')
  }

  async function submit() {
    try {
      await persist()
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        <div className="space-y-2">
          <Label htmlFor="task-sheet-title">Задача</Label>
          <Input id="task-sheet-title" value={title} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="task-sheet-body">Описание</Label>
          <Textarea
            id="task-sheet-body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Необязательно"
            rows={4}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TaskAssigneeSelect
            value={assigneeId}
            onValueChange={setAssigneeId}
            currentAssigneeId={task.assigneeId}
            currentAssigneeName={task.assigneeName}
          />
          <div className="space-y-2">
            <Label>Приоритет</Label>
            <Select value={priority} onValueChange={(value) => setPriority(isTaskPriority(value) ? value : task.priority)}>
              <SelectTrigger className="w-full" aria-label="Приоритет">
                <SelectValue />
              </SelectTrigger>
              <SelectContent searchable>
                {Object.values(TaskPriority).map((code) => (
                  <SelectItem key={code} value={code}>
                    {taskPriorityLabels[code]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="task-sheet-due">Срок</Label>
          <DatePicker id="task-sheet-due" withTime value={dueDate} onChange={setDueDate} />
        </div>
        {canPickOrders ? (
          <div className="space-y-2">
            <Label>Заказы{orders.length > 1 ? ` · ${orders.length}` : ''}</Label>
            <TaskOrdersPicker orders={orders} onChange={setOrders} />
          </div>
        ) : null}
      </div>
      <SheetFooter className="mt-0 flex-row flex-wrap items-center justify-between gap-2 border-t">
        <TaskCompleteControl task={task} variant="button" size="default" />
        <div className="flex items-center gap-2">
          <SheetClose asChild>
            <Button type="button" variant="outline">
              Закрыть
            </Button>
          </SheetClose>
          <Button type="submit" disabled={saving || !dirty}>
            {saving ? 'Сохранение…' : 'Сохранить'}
          </Button>
        </div>
      </SheetFooter>
    </form>
  )
}
