import { createContext, useContext, useState, type ReactNode } from 'react'
import { ArrowUpRight, FileText } from 'lucide-react'

import { useOpenEntitySheet } from '@/app/sheet-stack'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { OrderStatusBadge } from '@/features/orders/components/OrderBadges'
import { useOrder } from '@/features/orders/hooks/use-orders'
import { cn } from '@/lib/utils'
import { getInitials } from '@/lib/utils/initials'

import { formatTaskDueDate, isTaskOverdue, type TaskListItem } from '../services/tasks-service'

/* Общие части списка задач и карточки задачи. */

export const cardClass = 'rounded-[14px] bg-card shadow-[0_1px_2px_rgba(33,37,41,.06)]'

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
export const PhotoContext = createContext<Map<string, string>>(new Map())

export function PersonAvatar({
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

export function dueLabel(task: TaskListItem) {
  return task.dueDate ? formatTaskDueDate(task.dueDate) : 'Без срока'
}

export function PropertyCell({ label, divider, children }: { label: string; divider?: boolean; children: ReactNode }) {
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
export function dueChipClass(task: TaskListItem) {
  if (!task.dueDate) return 'bg-[#F8F9FA] text-[#6C757D]'
  if (isTaskOverdue(task.dueDate, task.completed)) return 'bg-[#FDECEC] text-[#B42318]'
  const date = new Date(task.dueDate)
  const soon = new Date()
  soon.setDate(soon.getDate() + 1)
  soon.setHours(23, 59, 59, 999)
  if (date <= soon) return 'bg-[#FFF0D6] text-[#8A4B00]'
  return 'bg-[#F1F3F5] text-[#495057]'
}

export function OrderBlock({
  orderId,
  fallbackNumber,
  fallbackCustomer,
  assembly = false,
}: {
  orderId: string
  fallbackNumber: string
  fallbackCustomer: string
  /** Задача сборки: открываем сборку заказа. */
  assembly?: boolean
}) {
  const openSheet = useOpenEntitySheet()
  const order = useOrder(orderId)
  const data = order.data

  return (
    <button
      type="button"
      onClick={() => openSheet(assembly ? 'assembly' : 'order', orderId)}
      className="flex items-center gap-3.5 rounded-xl border border-[#CED4DA] bg-card px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(33,37,41,.05)] transition-colors hover:border-[#ADB5BD] hover:bg-[#F8F9FA]"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[#343A40]">
        <FileText className="size-[18px] text-white" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-base font-bold">
            {assembly ? 'Сборка ' : ''}
            {data?.number || fallbackNumber}
          </span>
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
