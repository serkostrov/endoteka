import { ErrorState } from '@/components/shared/ErrorState'
import { LoadingState } from '@/components/shared/LoadingState'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  useSheetExitPresence,
} from '@/components/ui/sheet'
import { useCurrentUser, useHasPermission } from '@/features/auth'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'

import { useTask } from '../hooks/use-tasks'
import { canAccessOwnedOrManagedTask } from '../lib/task-access'
import { TaskCard } from './TaskCard'
import { TaskDeleteControl } from './TaskDeleteControl'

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
        <>
          <SheetHeader className="sr-only">
            <SheetTitle>{task.title}</SheetTitle>
            <SheetDescription>Карточка задачи</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto bg-card">
            <TaskCard key={task.id} task={task} titleClassName="pr-14" />
          </div>
        </>
      )}
    </SheetContent>
  )
}
