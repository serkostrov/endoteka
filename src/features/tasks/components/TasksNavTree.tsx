import { MoreHorizontal, Plus } from 'lucide-react'
import { useMemo, useState, type DragEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { useCurrentUser } from '@/features/auth'
import { routes } from '@/lib/constants/routes'
import { cn } from '@/lib/utils'

import { useMoveTaskToFolder, useTaskFolderItems, useTaskFolders, useVisibleTasks } from '../hooks/use-task-folders'
import { isTaskDrag, readDraggedTaskId } from '../lib/task-dnd'
import { TaskFolderEditor } from './TaskFolderEditor'

export type TasksView = 'mine' | 'created' | 'all'

export const tasksViewLabels: Record<TasksView, string> = {
  mine: 'Мои задачи',
  created: 'Поставил я',
  all: 'Все задачи',
}

export function tasksHref(params: { view?: TasksView; folder?: string }) {
  const search = new URLSearchParams()
  if (params.folder) search.set('folder', params.folder)
  else if (params.view && params.view !== 'mine') search.set('view', params.view)
  const query = search.toString()
  return query ? `${routes.tasks}?${query}` : routes.tasks
}

/** Подменю «Задачи» в боковом меню: виды, личные папки, новая папка. */
export function TasksNavTree({ onNavigate }: { onNavigate?: () => void }) {
  const [searchParams] = useSearchParams()
  const user = useCurrentUser()
  const foldersQuery = useTaskFolders()
  const itemsQuery = useTaskFolderItems()
  const tasksQuery = useVisibleTasks('open')
  const folders = foldersQuery.data ?? []
  const activeFolder = searchParams.get('folder')
  const activeView = (searchParams.get('view') as TasksView | null) ?? 'mine'
  const moveTask = useMoveTaskToFolder()
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  /** Перетаскивание задачи из списка: на папку — положить, на раздел — убрать из папки. */
  function dropHandlers(target: string, folderId: string | null) {
    return {
      onDragOver: (event: DragEvent) => {
        if (!isTaskDrag(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        if (dropTarget !== target) setDropTarget(target)
      },
      onDragLeave: () => setDropTarget((current) => (current === target ? null : current)),
      onDrop: (event: DragEvent) => {
        const taskId = readDraggedTaskId(event)
        setDropTarget(null)
        if (!taskId) return
        event.preventDefault()
        moveTask.mutate({ taskId, folderId })
      },
    }
  }

  const counts = useMemo(() => {
    const tasks = tasksQuery.data ?? []
    const placement = itemsQuery.data ?? new Map<string, string>()
    const byFolder = new Map<string, number>()
    let mine = 0
    let created = 0
    let all = 0
    for (const task of tasks) {
      const folderId = placement.get(task.id)
      if (folderId) {
        byFolder.set(folderId, (byFolder.get(folderId) ?? 0) + 1)
        continue
      }
      all += 1
      if (task.assigneeId === user?.id) mine += 1
      if (task.createdBy === user?.id) created += 1
    }
    return { byFolder, view: { mine, created, all } as Record<TasksView, number> }
  }, [itemsQuery.data, tasksQuery.data, user?.id])

  const itemClass = (active: boolean, target?: string) =>
    cn(
      'flex items-center gap-2 rounded-lg px-2.5 py-1 text-[13px] whitespace-nowrap transition-colors',
      active ? 'bg-white/10 font-semibold text-white' : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70',
      target && dropTarget === target && 'bg-white/20 text-white ring-1 ring-white/40',
    )

  return (
    <div className="mt-0.5 mb-1 ml-9 mr-2.5 flex flex-col gap-px" aria-label="Разделы задач">
      {(Object.keys(tasksViewLabels) as TasksView[]).map((view) => (
        <Link
          key={view}
          to={tasksHref({ view })}
          onClick={onNavigate}
          className={itemClass(!activeFolder && activeView === view, `view:${view}`)}
          {...dropHandlers(`view:${view}`, null)}
        >
          <span className="flex-1">{tasksViewLabels[view]}</span>
          <span className="text-[11.5px] text-sidebar-foreground/50 tabular-nums">{counts.view[view] || ''}</span>
        </Link>
      ))}
      <p className="mt-2 mb-0.5 px-2.5 text-[10.5px] font-semibold tracking-[0.08em] text-sidebar-foreground/45 uppercase">
        Мои папки
      </p>
      {foldersQuery.error ? (
        <p className="px-2.5 py-1 text-[11.5px] whitespace-normal text-[#F1AEB5]">
          Папки не загрузились — проверьте, применено ли обновление базы
        </p>
      ) : null}
      {folders.map((folder) => (
        <div key={folder.id} className="group/folder relative">
          <Link
            to={tasksHref({ folder: folder.id })}
            onClick={onNavigate}
            className={cn(itemClass(activeFolder === folder.id, `folder:${folder.id}`), 'pr-7')}
            {...dropHandlers(`folder:${folder.id}`, folder.id)}
          >
            <span className="size-[7px] shrink-0 rounded-[2px]" style={{ backgroundColor: folder.color }} />
            <span className="max-w-36 flex-1 truncate">{folder.name}</span>
            <span className="text-[11.5px] text-sidebar-foreground/50 tabular-nums group-hover/folder:opacity-0">
              {counts.byFolder.get(folder.id) || ''}
            </span>
          </Link>
          <TaskFolderEditor
            folder={folder}
            trigger={
              <button
                type="button"
                aria-label={`Настроить папку «${folder.name}»`}
                className="absolute top-1/2 right-1 flex size-5 -translate-y-1/2 items-center justify-center rounded text-sidebar-foreground/60 opacity-0 hover:bg-white/10 hover:text-white focus-visible:opacity-100 group-hover/folder:opacity-100"
              >
                <MoreHorizontal className="size-3.5" aria-hidden="true" />
              </button>
            }
          />
        </div>
      ))}
      <TaskFolderEditor
        nextSortOrder={folders.length}
        trigger={
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-left text-[12.5px] text-sidebar-foreground/60 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Новая папка
          </button>
        }
      />
    </div>
  )
}
