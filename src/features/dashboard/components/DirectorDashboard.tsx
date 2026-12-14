import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'

import { useOpenEntitySheet, type EntitySheetKind } from '@/app/sheet-stack'
import { ErrorState } from '@/components/shared/ErrorState'
import { LoadingState } from '@/components/shared/LoadingState'
import { PageHeader } from '@/components/shared/PageHeader'
import { Checkbox } from '@/components/ui/checkbox'
import { NotificationsButton } from '@/features/notifications'
import { useMarkNotificationRead } from '@/features/notifications/hooks/use-notifications'
import { useSetTaskCompleted } from '@/features/tasks/hooks/use-tasks'
import { dashboardHrefs } from '@/lib/constants/dashboard'
import { routes } from '@/lib/constants/routes'
import { getErrorMessage } from '@/lib/errors'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'

import { useDirectorDashboard } from '../hooks/use-dashboard'
import type {
  DashboardNotificationPreview,
  DashboardTaskPreview,
  OperationalDashboard,
} from '../services/dashboard-service'
import {
  directorFunnelStages,
  type DirectorDashboard as DirectorDashboardData,
  type DirectorDirection,
  type DirectorStage,
} from '../services/director-dashboard-service'

// ---------------------------------------------------------------------------
// Оформление (ТЗ от 11.12.2026)
// ---------------------------------------------------------------------------

const cardClass = 'rounded-xl bg-card shadow-[0_1px_2px_rgba(33,37,41,.06)]'

const stageStyle: Record<DirectorStage, { title: string; bg: string; fg: string; total: string }> = {
  diagnostics: { title: 'Диагностика', bg: '#E8F0FE', fg: '#1D4FBF', total: 'на диагностике' },
  approval: { title: 'Согласование', bg: '#FDEEE6', fg: '#B4430A', total: 'на согласовании' },
  repair: { title: 'Ремонт', bg: '#E7F6EC', fg: '#12803A', total: 'в ремонте' },
  ready: { title: 'Готов', bg: '#EBEEF2', fg: '#334155', total: 'готов' },
  awaiting_payment: { title: 'Ждёт оплату', bg: '#FBF1DA', fg: '#8A5A00', total: 'ждут оплату' },
}

const stageLabels: Record<string, string> = {
  diagnostics: 'Диагностика',
  approval: 'Согласование',
  repair: 'Ремонт',
}

const ARROW_TIP = 16
const ARROW_OVERLAP = 8

function arrowClip(first: boolean) {
  return first
    ? `polygon(0 0, calc(100% - ${ARROW_TIP}px) 0, 100% 50%, calc(100% - ${ARROW_TIP}px) 100%, 0 100%)`
    : `polygon(0 0, calc(100% - ${ARROW_TIP}px) 0, 100% 50%, calc(100% - ${ARROW_TIP}px) 100%, 0 100%, ${ARROW_TIP}px 50%)`
}

// ---------------------------------------------------------------------------
// Форматирование
// ---------------------------------------------------------------------------

const moneyFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

function rub(value: number) {
  return `${moneyFormat.format(Math.round(value))} ₽`
}

function plural(n: number, one: string, few: string, many: string) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

function orders(n: number) {
  return `${n} ${plural(n, 'заказ', 'заказа', 'заказов')}`
}

const shortMonths = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июнь', 'Июль', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']
const longMonths = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
]

function monthIndex(isoDate: string) {
  const month = Number(isoDate.slice(5, 7))
  return Number.isFinite(month) && month >= 1 ? month - 1 : 0
}

function shortDateTime(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const dd = String(date.getDate()).padStart(2, '0')
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mi = String(date.getMinutes()).padStart(2, '0')
  return `${dd}.${mm} ${hh}:${mi}`
}

// ---------------------------------------------------------------------------
// Ссылки на список заказов
// ---------------------------------------------------------------------------

function ordersHref(params: Record<string, string | string[] | undefined>) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    const text = Array.isArray(value) ? value.join(',') : value
    if (text) search.set(key, text)
  }
  const query = search.toString()
  return query ? `${routes.orders}?${query}` : routes.orders
}

function workStatuses(data: DirectorDashboardData) {
  return [...(data.stages.diagnostics ?? []), ...(data.stages.approval ?? []), ...(data.stages.repair ?? [])]
}

// ---------------------------------------------------------------------------
// 1. Воронка ремонта
// ---------------------------------------------------------------------------

function FunnelCard({ data, direction }: { data: DirectorDashboardData; direction: DirectorDirection }) {
  const row = data.funnel[direction.code] ?? {}
  const inWork = directorFunnelStages.reduce((sum, stage) => sum + (row[stage] ?? 0), 0)

  return (
    <div className={cn(cardClass, 'flex flex-col gap-3 p-4')}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-semibold">{direction.name}</h3>
        <span className="text-[13px] text-muted-foreground">
          в работе <span className="font-semibold text-foreground tabular-nums">{inWork}</span>
        </span>
      </div>
      <div className="overflow-x-auto pb-0.5">
        <div className="flex min-w-[40rem]">
          {directorFunnelStages.map((stage, index) => {
            const style = stageStyle[stage]
            const count = row[stage] ?? 0
            const arrowStyle: CSSProperties = {
              backgroundColor: style.bg,
              clipPath: arrowClip(index === 0),
              marginLeft: index === 0 ? 0 : -ARROW_OVERLAP,
              paddingLeft: index === 0 ? 16 : ARROW_TIP + 12,
              paddingRight: ARROW_TIP + 8,
            }
            return (
              <Link
                key={stage}
                to={ordersHref({ status: data.stages[stage], group: direction.groupIds })}
                className="flex h-[72px] min-w-0 flex-1 flex-col justify-center text-base leading-tight font-semibold transition-[filter] hover:brightness-[0.97] focus-visible:brightness-95"
                style={arrowStyle}
                aria-label={`${direction.name}, ${style.title}: ${orders(count)}`}
              >
                <span className="truncate" style={{ color: style.fg }}>
                  {style.title}
                </span>
                <span className="truncate text-foreground tabular-nums">{orders(count)}</span>
              </Link>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function FunnelSection({ data }: { data: DirectorDashboardData }) {
  const visible = data.directions.filter((direction) => direction.visible)
  const totals = directorFunnelStages.map(
    (stage) =>
      `${visible.reduce((sum, direction) => sum + (data.funnel[direction.code]?.[stage] ?? 0), 0)} ${stageStyle[stage].total}`,
  )

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">Воронка ремонта</h2>
        <span className="text-[13px] text-muted-foreground">всего: {totals.join(' · ')}</span>
      </div>
      {visible.map((direction) => (
        <FunnelCard key={direction.code} data={data} direction={direction} />
      ))}
    </section>
  )
}

// ---------------------------------------------------------------------------
// 2. Деньги
// ---------------------------------------------------------------------------

function RevenueChart({ data }: { data: DirectorDashboardData }) {
  const months = data.money.revenue
  const current = months.at(-1)
  const max = Math.max(1, ...months.map((month) => month.total))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="text-muted-foreground">Выручка по месяцам</span>
        {current ? (
          <span className="text-muted-foreground">
            {longMonths[monthIndex(current.month)]}{' '}
            <span className="font-semibold text-[#15803D] tabular-nums">{rub(current.total)}</span>
          </span>
        ) : null}
      </div>
      <div className="grid h-40 grid-cols-6 items-end gap-3">
        {months.map((month, index) => {
          const isCurrent = index === months.length - 1
          const height = month.total > 0 ? Math.max(4, Math.round((month.total / max) * 100)) : 0
          return (
            <div key={month.month} className="flex h-full flex-col items-center justify-end gap-1.5">
              <div className="flex w-full flex-1 items-end justify-center">
                <div
                  className={cn('w-full max-w-11 rounded-t-md', month.total === 0 && 'h-0.5 rounded-none bg-border')}
                  style={
                    month.total > 0
                      ? { height: `${height}%`, backgroundColor: isCurrent ? '#15803D' : '#CFE3D6' }
                      : undefined
                  }
                  title={`${longMonths[monthIndex(month.month)]}: ${rub(month.total)} · ${orders(month.orders)}`}
                />
              </div>
              <span className="text-xs text-muted-foreground">{shortMonths[monthIndex(month.month)]}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function MoneySection({ data }: { data: DirectorDashboardData }) {
  const { money } = data
  return (
    <section className={cn(cardClass, 'flex min-w-0 flex-col gap-5 p-5')}>
      <h2 className="text-base font-semibold">Деньги</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Link
          to={ordersHref({ status: data.stages.awaiting_payment })}
          className="flex min-w-0 flex-col gap-1 rounded-lg transition-opacity hover:opacity-80"
        >
          <span className="text-[13px] text-muted-foreground">Ждём оплату</span>
          <span className="truncate text-[28px] leading-tight font-bold tabular-nums">{rub(money.awaitingSum)}</span>
          <span className="text-[13px] text-muted-foreground">{orders(money.awaitingCount)}</span>
          <span className={cn('text-[13px] font-semibold', money.awaitingOldSum > 0 ? 'text-[#B42318]' : 'text-muted-foreground')}>
            дольше {data.settings.debtDays} дн.: {rub(money.awaitingOldSum)}
          </span>
          {money.awaitingUnknownCount > 0 ? (
            <span className="text-xs text-muted-foreground">
              у {orders(money.awaitingUnknownCount)} нет даты перехода в статус
            </span>
          ) : null}
        </Link>
        <Link
          to={ordersHref({ status: [...(data.stages.repair ?? []), ...(data.stages.ready ?? [])] })}
          className="flex min-w-0 flex-col gap-1 rounded-lg transition-opacity hover:opacity-80"
        >
          <span className="text-[13px] text-muted-foreground">Согласовано, не оплачено</span>
          <span className="truncate text-[28px] leading-tight font-bold tabular-nums">{rub(money.agreedSum)}</span>
          <span className="text-[13px] text-muted-foreground">{orders(money.agreedCount)} в работе</span>
        </Link>
      </div>
      <div className="h-px bg-border" />
      <RevenueChart data={data} />
    </section>
  )
}

// ---------------------------------------------------------------------------
// 3. Сроки
// ---------------------------------------------------------------------------

function DeadlinesSection({ data }: { data: DirectorDashboardData }) {
  const openSheet = useOpenEntitySheet()
  const statuses = workStatuses(data)
  const soonDays = data.settings.soonDays

  return (
    <section className={cn(cardClass, 'flex min-w-0 flex-col gap-4 p-5')}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">Сроки</h2>
        <Link to={routes.orders} className="text-sm font-medium text-primary hover:underline">
          Все заказы
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Link
          to={ordersHref({ deadline: 'overdue', status: statuses })}
          className="flex items-center justify-between gap-3 rounded-[10px] bg-[#FDF1F0] px-4 py-3.5 text-[#7A271A] transition-[filter] hover:brightness-[0.98]"
        >
          <span className="text-sm font-semibold">Просрочено</span>
          <span className="text-3xl font-bold tabular-nums">{data.deadlines.overdue}</span>
        </Link>
        <Link
          to={ordersHref({ deadline: 'approaching', status: statuses })}
          className="flex items-center justify-between gap-3 rounded-[10px] bg-[#FEF7E8] px-4 py-3.5 text-[#7A2E0E] transition-[filter] hover:brightness-[0.98]"
        >
          <span className="text-sm font-semibold">
            Срок через 1–{soonDays} {plural(soonDays, 'день', 'дня', 'дней')}
          </span>
          <span className="text-3xl font-bold tabular-nums">{data.deadlines.soon}</span>
        </Link>
      </div>
      <div className="overflow-x-auto">
        {data.deadlines.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Горящих заказов нет.</p>
        ) : (
          <table className="w-full min-w-[32rem] text-sm">
            <thead className="text-left text-[13px] font-semibold text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-2 py-2 font-semibold">Заказ</th>
                <th scope="col" className="px-2 py-2 font-semibold">Клиент</th>
                <th scope="col" className="px-2 py-2 font-semibold">Модель</th>
                <th scope="col" className="px-2 py-2 font-semibold">Этап</th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">Срок</th>
              </tr>
            </thead>
            <tbody>
              {data.deadlines.items.map((item) => (
                <tr
                  key={item.id}
                  className="cursor-pointer border-b transition-colors last:border-b-0 hover:bg-muted/60"
                  onClick={() => openSheet('order', item.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      openSheet('order', item.id)
                    }
                  }}
                  tabIndex={0}
                >
                  <th scope="row" className="px-2 py-2.5 text-left font-semibold text-primary">
                    {item.number}
                  </th>
                  <td className="max-w-[12rem] truncate px-2 py-2.5">{item.customerName || '—'}</td>
                  <td className="max-w-[10rem] truncate px-2 py-2.5">{item.model || '—'}</td>
                  <td className="px-2 py-2.5 text-muted-foreground">{stageLabels[item.stage] ?? item.stage}</td>
                  <td
                    className={cn(
                      'px-2 py-2.5 text-right font-semibold whitespace-nowrap',
                      item.days < 0 ? 'text-[#B42318]' : 'text-[#B45309]',
                    )}
                  >
                    {item.days < 0
                      ? `просрочен на ${-item.days} дн.`
                      : item.days === 0
                        ? 'срок сегодня'
                        : `осталось ${item.days} дн.`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Мои задачи и уведомления
// ---------------------------------------------------------------------------

function ListCard({ title, action, children }: { title: string; action: ReactNode; children: ReactNode }) {
  return (
    <section className={cn(cardClass, 'flex min-w-0 flex-col p-5')}>
      <div className="flex items-baseline justify-between gap-2 pb-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function TaskRow({ task }: { task: DashboardTaskPreview }) {
  const openSheet = useOpenEntitySheet()
  const queryClient = useQueryClient()
  const setCompleted = useSetTaskCompleted()

  return (
    <li className="flex items-center gap-3 border-t py-2.5">
      <Checkbox
        aria-label={`Отметить выполненной: ${task.title}`}
        disabled={setCompleted.isPending}
        onCheckedChange={(value) => {
          if (value !== true) return
          setCompleted.mutate(
            { id: task.id, completed: true },
            { onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }) },
          )
        }}
      />
      <button
        type="button"
        className="min-w-0 flex-1 truncate text-left text-sm hover:text-primary"
        onClick={() => openSheet('task', task.id)}
        title={task.title}
      >
        {task.title}
      </button>
      <span className="shrink-0 text-[13px] text-muted-foreground">{task.orderNumber || 'Без срока'}</span>
    </li>
  )
}

function notificationEntity(item: DashboardNotificationPreview): { kind: EntitySheetKind; id: string } | null {
  if (item.entityType === 'order' && item.entityId) return { kind: 'order', id: item.entityId }
  if (item.entityType === 'task' && item.entityId) return { kind: 'task', id: item.entityId }
  return null
}

function NotificationRow({ item, onRead }: { item: DashboardNotificationPreview; onRead: (id: string) => void }) {
  const openSheet = useOpenEntitySheet()
  const entity = notificationEntity(item)
  const text = item.title || item.body

  return (
    <li className="border-t">
      <button
        type="button"
        className="flex w-full items-center gap-3 py-2.5 text-left hover:text-primary"
        onClick={() => {
          onRead(item.id)
          if (entity) openSheet(entity.kind, entity.id)
        }}
        title={text}
      >
        <span className="min-w-0 flex-1 truncate text-sm">{text}</span>
        <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">{shortDateTime(item.createdAt)}</span>
      </button>
    </li>
  )
}

function TasksAndNotifications({ operational }: { operational: OperationalDashboard }) {
  const markRead = useMarkNotificationRead()
  if (!operational.canTasks && !operational.canNotifications) return null

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {operational.canTasks ? (
        <ListCard
          title="Мои задачи"
          action={
            <Link to={dashboardHrefs.myOpenTasks} className="text-sm font-medium text-primary hover:underline">
              Все задачи
            </Link>
          }
        >
          {operational.tasks.mineItems.length > 0 ? (
            <ul>
              {operational.tasks.mineItems.slice(0, 5).map((task) => (
                <TaskRow key={task.id} task={task} />
              ))}
            </ul>
          ) : (
            <p className="border-t py-4 text-sm text-muted-foreground">Открытых задач нет.</p>
          )}
        </ListCard>
      ) : null}
      {operational.canNotifications ? (
        <ListCard
          title="Уведомления"
          action={
            <NotificationsButton
              side="top"
              align="end"
              trigger={
                <button type="button" className="text-sm font-medium text-primary hover:underline">
                  Все
                </button>
              }
            />
          }
        >
          {operational.notifications.items.length > 0 ? (
            <ul>
              {operational.notifications.items.slice(0, 5).map((item) => (
                <NotificationRow key={item.id} item={item} onRead={(id) => void markRead.mutate(id)} />
              ))}
            </ul>
          ) : (
            <p className="border-t py-4 text-sm text-muted-foreground">Новых уведомлений нет.</p>
          )}
        </ListCard>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Экран
// ---------------------------------------------------------------------------

export function DirectorDashboard({ operational }: { operational?: OperationalDashboard }) {
  const query = useDirectorDashboard()
  const data = query.data

  return (
    <div className="flex flex-col gap-6 pb-6">
      <PageHeader
        title="Рабочий стол"
        description="Где сейчас приборы, деньги и сроки"
        actions={
          <Link
            to={routes.ordersNew}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Новый заказ
          </Link>
        }
      />

      {query.isLoading ? <LoadingState label="Считаем рабочий стол…" /> : null}
      {query.error ? (
        <ErrorState description={getErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : null}

      {data ? (
        <>
          <FunnelSection data={data} />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <MoneySection data={data} />
            <DeadlinesSection data={data} />
          </div>
        </>
      ) : null}

      {operational ? <TasksAndNotifications operational={operational} /> : null}
    </div>
  )
}
