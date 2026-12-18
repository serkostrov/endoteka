import { useMemo, useState, type DragEvent } from 'react'
import { GripVertical } from 'lucide-react'
import { toast } from 'sonner'

import { useOpenEntitySheet } from '@/app/sheet-stack'
import { ErrorState } from '@/components/shared/ErrorState'
import { PageHeader } from '@/components/shared/PageHeader'
import { SegmentedFilter } from '@/components/shared/SegmentedFilter'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser, useHasPermission } from '@/features/auth'
import { useOrderStatusCatalog } from '@/features/orders/hooks/use-orders'
import { statusCatalogBadgeStyle } from '@/features/orders/lib/status-catalog'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { useRepairEngineers, useRepairQueue, useSetRepairQueue } from '../hooks'
import type { RepairQueueOrder } from '../services/repair-queue-service'

const FREE = 'free'
const DRAG_TYPE = 'application/x-endoteka-order'

type Person = { id: string; name: string; role: string }

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?'
}

function daysLabel(since: string) {
  const days = Math.floor((Date.now() - new Date(since).getTime()) / 86_400_000)
  return days <= 0 ? 'в статусе с сегодня' : `в статусе ${days} дн`
}

function deadlineLabel(order: RepairQueueOrder) {
  if (!order.deadline) return null
  const [, month, day] = order.deadline.split('-')
  const date = `${day}.${month}`
  if (order.deadlineState === 'overdue') return { text: `срок ${date} прошёл`, className: 'font-semibold text-[#C92A2A]' }
  if (order.deadlineState === 'approaching') return { text: `срок ${date}`, className: 'font-semibold text-[#A04A00]' }
  return { text: `до ${date}`, className: 'text-muted-foreground' }
}

function byQueue(left: RepairQueueOrder, right: RepairQueueOrder) {
  const a = left.queuePosition ?? Number.MAX_SAFE_INTEGER
  const b = right.queuePosition ?? Number.MAX_SAFE_INTEGER
  return a - b || left.numberSeq - right.numberSeq
}

/**
 * Очередь ремонта (18.12.2026): надстройка над заказами, как сборка. Здесь только смотрят
 * и распределяют; работы, цены и статус меняются в самом заказе. Перетаскивание к инженеру
 * назначает его ответственным в заказе.
 */
export function RepairQueueScreen() {
  const queueQuery = useRepairQueue()
  const engineersQuery = useRepairEngineers()
  const catalogQuery = useOrderStatusCatalog()
  const setQueue = useSetRepairQueue()
  const openSheet = useOpenEntitySheet()
  // Вся очередь и перетаскивание — по праву «Очередь ремонта всех инженеров» (Руководитель, Менеджер).
  // Без него сотрудник видит только свою очередь, без перетаскивания.
  const canManage = useHasPermission(Permission.OrdersRepairQueue)
  const canAssign = canManage
  const me = useCurrentUser()

  const [selected, setSelected] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'free'>('all')
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropKey, setDropKey] = useState<string | null>(null)

  const orders = useMemo(() => queueQuery.data ?? [], [queueQuery.data])

  // Инженеры по ролям плюс все, у кого сейчас есть заказы в очереди.
  const people = useMemo<Person[]>(() => {
    const list: Person[] = (engineersQuery.data ?? []).map((row) => ({ id: row.id, name: row.fullName, role: row.roleName }))
    for (const order of orders) {
      if (order.responsibleId && !list.some((person) => person.id === order.responsibleId)) {
        list.push({ id: order.responsibleId, name: order.responsibleName || 'Сотрудник', role: '' })
      }
    }
    return list.sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  }, [engineersQuery.data, orders])

  const current = canManage ? (selected ?? people[0]?.id ?? FREE) : (me?.id ?? FREE)
  const queueOf = (id: string) =>
    orders.filter((order) => (id === FREE ? !order.responsibleId : order.responsibleId === id)).sort(byQueue)
  const freeCount = orders.filter((order) => !order.responsibleId).length
  const listed = filter === 'all' ? orders : orders.filter((order) => !order.responsibleId)
  const queue = queueOf(current)
  const currentPerson = people.find((person) => person.id === current)
  const statusByCode = new Map((catalogQuery.data ?? []).map((item) => [item.code, item]))

  async function move(orderId: string, targetId: string, beforeId?: string) {
    const order = orders.find((item) => item.id === orderId)
    if (!order || setQueue.isPending) return
    const target = targetId === FREE ? null : targetId
    let ids: string[] = [orderId]
    if (target) {
      ids = queueOf(target).map((item) => item.id).filter((id) => id !== orderId)
      const index = beforeId ? ids.indexOf(beforeId) : -1
      ids.splice(index < 0 ? ids.length : index, 0, orderId)
    } else if (!order.responsibleId) {
      return
    }
    try {
      await setQueue.mutateAsync({ responsibleId: target, orderIds: ids })
      if ((order.responsibleId ?? null) !== target) {
        const name = people.find((person) => person.id === target)?.name
        toast.success(target ? `${order.number}: ответственный ${name ?? ''}` : `${order.number}: ответственный снят`)
      }
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  function dropProps(key: string, onDropOrder: (orderId: string) => void) {
    if (!canAssign) return {}
    return {
      onDragOver: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        if (dropKey !== key) setDropKey(key)
      },
      onDragLeave: () => setDropKey((value) => (value === key ? null : value)),
      onDrop: (event: DragEvent) => {
        event.preventDefault()
        event.stopPropagation()
        const orderId = event.dataTransfer.getData(DRAG_TYPE)
        setDropKey(null)
        setDragId(null)
        if (orderId) onDropOrder(orderId)
      },
    }
  }

  function dragProps(orderId: string) {
    if (!canAssign) return {}
    return {
      draggable: true,
      onDragStart: (event: DragEvent) => {
        event.dataTransfer.setData(DRAG_TYPE, orderId)
        event.dataTransfer.effectAllowed = 'move'
        setDragId(orderId)
      },
      onDragEnd: () => {
        setDragId(null)
        setDropKey(null)
      },
    }
  }

  function orderCard(order: RepairQueueOrder, options: { position?: number; showResponsible: boolean }) {
    const status = statusByCode.get(order.statusCode)
    const deadline = deadlineLabel(order)
    return (
      <div
        className={cn(
          'flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5 transition-shadow hover:shadow-sm',
          canAssign && 'cursor-grab active:cursor-grabbing',
          dragId === order.id && 'opacity-40',
        )}
        {...dragProps(order.id)}
      >
        {options.position !== undefined ? (
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[#212529] text-sm font-bold text-white tabular-nums">
            {options.position}
          </span>
        ) : canAssign ? (
          <GripVertical className="size-4 shrink-0 text-[#ADB5BD]" aria-hidden="true" />
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              className="shrink-0 text-sm font-bold text-primary hover:underline"
              onClick={() => openSheet('order', order.id)}
            >
              {order.number}
            </button>
            <span className="truncate text-sm font-medium" title={order.deviceLabel}>
              {order.deviceLabel || 'Прибор'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {order.serialNumber ? <span>№ {order.serialNumber}</span> : null}
            <span className="rounded-md px-1.5 py-px font-semibold" style={statusCatalogBadgeStyle(status)}>
              {order.statusName}
            </span>
            <span>{daysLabel(order.statusSince)}</span>
            {options.position !== undefined && deadline ? <span className={deadline.className}>{deadline.text}</span> : null}
          </div>
        </div>
        {options.showResponsible ? (
          <div className="flex shrink-0 flex-col items-end gap-1 text-xs">
            {order.responsibleId ? (
              <span className="font-medium text-[#495057]">{order.responsibleName}</span>
            ) : (
              <span className="rounded-md bg-[#FFF0DB] px-1.5 py-px font-semibold text-[#8A4100]">Не назначен</span>
            )}
            {deadline ? <span className={deadline.className}>{deadline.text}</span> : null}
          </div>
        ) : canAssign && options.position !== undefined ? (
          <GripVertical className="size-4 shrink-0 text-[#ADB5BD]" aria-hidden="true" />
        ) : null}
      </div>
    )
  }

  const loading = queueQuery.isLoading || engineersQuery.isLoading
  const error = queueQuery.error ?? engineersQuery.error

  return (
    <div className="flex min-h-0 w-full min-w-0 flex-col gap-4">
      <PageHeader
        title="Очередь ремонта"
        description="Приборы в работе у инженеров. Здесь только смотрим и распределяем: работы, цены и статус меняются в самом заказе, номер открывает его. После статуса «Готово» прибор уходит из очереди сам."
      />

      {error ? (
        <ErrorState title="Очередь не загрузилась" description={getErrorMessage(error)} />
      ) : !canManage && !loading ? (
        <section aria-label="Моя очередь" className="flex max-w-3xl min-w-0 flex-col rounded-xl border bg-card">
          <div className="flex flex-col gap-1 border-b px-4 py-3">
            <h2 className="text-base font-semibold">Моя очередь ({queue.length})</h2>
            <p className="text-[13px] text-muted-foreground">Порядок, в котором брать приборы в работу.</p>
          </div>
          <div className="flex flex-col gap-2 p-3">
            {queue.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">Сейчас в вашей очереди ничего нет.</p>
            ) : (
              queue.map((order, index) => (
                <div key={order.id}>{orderCard(order, { position: index + 1, showResponsible: false })}</div>
              ))
            )}
          </div>
        </section>
      ) : loading ? (
        <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)_minmax(0,1fr)]">
          <Skeleton className="h-96 rounded-xl" />
          <Skeleton className="h-96 rounded-xl" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[16rem_minmax(0,1fr)_minmax(0,1fr)]">
          <aside aria-label="Сотрудники" className="rounded-xl border bg-card p-2 lg:sticky lg:top-4">
            <ul className="space-y-0.5">
              {[{ id: FREE, name: 'Нераспределённые', role: 'ждут инженера' }, ...people].map((person) => {
                const active = person.id === current
                const count = queueOf(person.id).length
                return (
                  <li key={person.id} className={person.id === FREE ? 'mb-1.5 border-b pb-1.5' : undefined}>
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => setSelected(person.id)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors',
                        active ? 'bg-[#E7F0FB] font-semibold text-[#174EA6]' : 'hover:bg-[#F1F3F5]',
                        dropKey === `person:${person.id}` && 'ring-2 ring-primary',
                      )}
                      {...dropProps(`person:${person.id}`, (orderId) => void move(orderId, person.id))}
                    >
                      <span
                        className={cn(
                          'flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                          person.id === FREE ? 'bg-[#FFF0DB] text-[#8A4100]' : 'bg-[#DEE2E6] text-[#343A40]',
                        )}
                        aria-hidden="true"
                      >
                        {person.id === FREE ? '?' : initials(person.name)}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{person.name}</span>
                        {person.role ? (
                          <span className="truncate text-xs font-normal text-muted-foreground">{person.role}</span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">({count})</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </aside>

          <section aria-label="Все ремонты" className="flex min-w-0 flex-col rounded-xl border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <h2 className="text-base font-semibold">Все ремонты</h2>
              <SegmentedFilter
                aria-label="Что показать"
                value={filter}
                inactiveValues={['all']}
                options={[
                  { value: 'all', label: `Все (${orders.length})` },
                  { value: 'free', label: `Нераспределённые (${freeCount})` },
                ]}
                onChange={setFilter}
              />
            </div>
            {/* Сюда не бросают: случайно отпущенный заказ не должен терять ответственного.
                Снять ответственного — перетащить на «Нераспределённые» слева. */}
            <div className="flex max-h-[calc(100dvh-15rem)] min-h-40 flex-col gap-2 overflow-y-auto p-3">
              {listed.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {filter === 'free' ? 'Все приборы распределены.' : 'В ремонте сейчас ничего нет.'}
                </p>
              ) : (
                listed.map((order) => <div key={order.id}>{orderCard(order, { showResponsible: true })}</div>)
              )}
            </div>
          </section>

          <section aria-label="Очередь сотрудника" className="flex min-w-0 flex-col rounded-xl border bg-card">
            <div className="flex flex-col gap-1 border-b px-4 py-3">
              <h2 className="text-base font-semibold">
                {current === FREE ? `Нераспределённые (${queue.length})` : `Очередь: ${currentPerson?.name ?? ''} (${queue.length})`}
              </h2>
              <p className="text-[13px] text-muted-foreground">
                {current === FREE
                  ? 'Перетащите заказ на имя слева, чтобы назначить инженера.'
                  : canAssign
                    ? 'Порядок, в котором инженер берёт приборы. Перетаскивайте, чтобы поменять.'
                    : 'Порядок, в котором инженер берёт приборы.'}
              </p>
            </div>
            <div className="flex max-h-[calc(100dvh-15rem)] min-h-40 flex-col gap-2 overflow-y-auto p-3">
              {queue.map((order, index) => (
                <div
                  key={order.id}
                  className={cn(
                    'rounded-lg',
                    dropKey === `before:${order.id}` && 'shadow-[0_-3px_0_0_var(--primary)]',
                  )}
                  {...(current === FREE
                    ? {}
                    : dropProps(`before:${order.id}`, (orderId) => {
                        if (orderId !== order.id) void move(orderId, current, order.id)
                      }))}
                >
                  {orderCard(order, { position: current === FREE ? undefined : index + 1, showResponsible: current === FREE })}
                </div>
              ))}
              {current !== FREE && canAssign ? (
                <div
                  className={cn(
                    'rounded-lg border-[1.5px] border-dashed border-[#ADB5BD] p-4 text-center text-[13px] text-[#495057]',
                    dropKey === 'end' && 'border-primary bg-[#F4F8FD]',
                  )}
                  {...dropProps('end', (orderId) => void move(orderId, current))}
                >
                  Перетащите сюда заказ из списка «Все ремонты», и ответственным станет {currentPerson?.name.split(' ')[0] ?? 'этот сотрудник'}
                </div>
              ) : null}
              {queue.length === 0 && (current === FREE || !canAssign) ? (
                <p className="py-10 text-center text-sm text-muted-foreground">Пусто.</p>
              ) : null}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
