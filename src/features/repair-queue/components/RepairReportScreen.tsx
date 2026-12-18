import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'

import { useOpenEntitySheet } from '@/app/sheet-stack'
import { DatePicker } from '@/components/shared/DatePicker'
import { ErrorState } from '@/components/shared/ErrorState'
import { PageHeader } from '@/components/shared/PageHeader'
import { SegmentedFilter } from '@/components/shared/SegmentedFilter'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatMoney } from '@/lib/constants/inventory'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { useRepairReport } from '../hooks'
import type { RepairReportRow } from '../services/repair-queue-service'

type Period = 'week' | 'month' | 'quarter' | 'custom'

const NONE = 'none'

function isoDate(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function periodRange(period: Exclude<Period, 'custom'>) {
  const today = new Date()
  const start = new Date(today)
  if (period === 'week') {
    start.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  } else if (period === 'month') {
    start.setDate(1)
  } else {
    start.setMonth(Math.floor(today.getMonth() / 3) * 3, 1)
  }
  return { from: isoDate(start), to: isoDate(today) }
}

/** Рубли без копеек, с пробелами между тысячами — как сумма в заказах. */
function rub(value: number) {
  return `${formatMoney(Math.round(value)).replace(/,00$/, '')} ₽`
}

function percent(value: number | null) {
  return value === null ? '—' : `${value.toFixed(1).replace('.', ',')} %`
}

function margin(profit: number, revenue: number) {
  return revenue > 0 ? (profit / revenue) * 100 : null
}

function shortDate(value: string) {
  return new Date(value).toLocaleDateString('ru-RU')
}

type Group = {
  key: string
  name: string
  rows: RepairReportRow[]
  revenue: number
  parts: number
  profit: number
}

function downloadCsv(groups: Group[], from: string, to: string) {
  const lines = [['Сотрудник', 'Заказ', 'Прибор', 'Готов', 'Сумма', 'Запчасти', 'Прибыль', 'Маржа %']]
  for (const group of groups) {
    for (const row of group.rows) {
      const profit = row.total - row.purchaseCost
      const value = margin(profit, row.total)
      lines.push([
        group.name,
        row.number,
        row.deviceLabel,
        shortDate(row.doneAt),
        String(Math.round(row.total)),
        String(Math.round(row.purchaseCost)),
        String(Math.round(profit)),
        value === null ? '' : value.toFixed(1).replace('.', ','),
      ])
    }
  }
  const text = lines.map((line) => line.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(';')).join('\r\n')
  const blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `Отчёт по ремонтам ${from} — ${to}.csv`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Отчёт по ремонтам (18.12.2026): кто какие ремонты сделал за период, на какую сумму и с какой маржой.
 * Ремонт сделан — заказ перешёл в «Готово». Прибыль — как в карточке заказа: сумма минус закупка
 * списанных запчастей. Открыт только с правом «Отчёт по ремонтам».
 */
export function RepairReportScreen() {
  const openSheet = useOpenEntitySheet()
  const [period, setPeriod] = useState<Period>('month')
  const [custom, setCustom] = useState(() => periodRange('month'))
  const range = period === 'custom' ? custom : periodRange(period)
  const reportQuery = useRepairReport(range.from, range.to, true)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  const groups = useMemo<Group[]>(() => {
    const byKey = new Map<string, Group>()
    for (const row of reportQuery.data ?? []) {
      const key = row.responsibleId ?? NONE
      const group = byKey.get(key) ?? {
        key,
        name: row.responsibleId ? row.responsibleName || 'Сотрудник' : 'Без ответственного',
        rows: [],
        revenue: 0,
        parts: 0,
        profit: 0,
      }
      group.rows.push(row)
      group.revenue += row.total
      group.parts += row.purchaseCost
      group.profit += row.total - row.purchaseCost
      byKey.set(key, group)
    }
    return [...byKey.values()].sort((a, b) => b.profit - a.profit)
  }, [reportQuery.data])

  const totals = groups.reduce(
    (sum, group) => ({
      count: sum.count + group.rows.length,
      revenue: sum.revenue + group.revenue,
      parts: sum.parts + group.parts,
      profit: sum.profit + group.profit,
    }),
    { count: 0, revenue: 0, parts: 0, profit: 0 },
  )
  const maxShare = Math.max(...groups.map((group) => group.profit), 1)
  const selected = groups.find((group) => group.key === selectedKey) ?? groups[0] ?? null

  const tiles = [
    { label: 'Ремонтов', value: String(totals.count), hint: 'готовых за период' },
    { label: 'Выручка', value: rub(totals.revenue), hint: 'сумма заказов' },
    { label: 'Запчасти', value: rub(totals.parts), hint: 'по закупочной цене' },
    { label: 'Прибыль', value: rub(totals.profit), hint: 'выручка минус запчасти' },
    { label: 'Маржа', value: percent(margin(totals.profit, totals.revenue)), hint: 'прибыль к выручке' },
  ]

  const th = 'px-3 py-2.5 text-xs font-semibold whitespace-nowrap text-muted-foreground'
  const td = 'px-3 py-2.5 text-sm'
  const num = 'px-3 py-2.5 text-right text-sm tabular-nums whitespace-nowrap'

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <PageHeader
        title="Отчёт по ремонтам"
        description="Кто какие ремонты сделал за период, на какую сумму и с какой маржой. Ремонт считается сделанным, когда заказ перешёл в «Готово»."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={groups.length === 0}
            onClick={() => downloadCsv(groups, range.from, range.to)}
          >
            <Download className="size-4" aria-hidden="true" />
            Выгрузить в Excel
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedFilter
          aria-label="Период"
          value={period}
          options={[
            { value: 'week', label: 'Неделя' },
            { value: 'month', label: 'Месяц' },
            { value: 'quarter', label: 'Квартал' },
            { value: 'custom', label: 'Свой период' },
          ]}
          onChange={(next) => {
            if (next === 'custom') setCustom(range)
            setPeriod(next)
          }}
        />
        {period === 'custom' ? (
          <div className="flex items-center gap-2">
            <DatePicker
              aria-label="С даты"
              value={custom.from}
              allowClear={false}
              onChange={(value) => value && setCustom((current) => ({ ...current, from: value.slice(0, 10) }))}
              className="w-36"
            />
            <span className="text-muted-foreground">—</span>
            <DatePicker
              aria-label="По дату"
              value={custom.to}
              allowClear={false}
              onChange={(value) => value && setCustom((current) => ({ ...current, to: value.slice(0, 10) }))}
              className="w-36"
            />
          </div>
        ) : (
          <span className="text-sm text-muted-foreground tabular-nums">
            {shortDate(range.from)} — {shortDate(range.to)}
          </span>
        )}
      </div>

      {reportQuery.error ? (
        <ErrorState title="Отчёт не построился" description={getErrorMessage(reportQuery.error)} />
      ) : reportQuery.isLoading ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {tiles.map((tile) => (
              <div key={tile.label} className="rounded-xl border bg-card p-4">
                <p className="text-[13px] text-muted-foreground">{tile.label}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{tile.value}</p>
                <p className="mt-1 text-xs text-[#495057]">{tile.hint}</p>
              </div>
            ))}
          </div>

          {groups.length === 0 ? (
            <p className="rounded-xl border bg-card py-12 text-center text-sm text-muted-foreground">
              За этот период готовых ремонтов нет.
            </p>
          ) : (
            <>
              <section className="flex flex-col gap-2">
                <h2 className="text-base font-semibold">По ответственным</h2>
                <div className="overflow-x-auto rounded-xl border bg-card">
                  <table className="w-full min-w-[56rem] border-separate border-spacing-0">
                    <thead className="bg-muted/40">
                      <tr>
                        <th scope="col" className={cn(th, 'w-[24%] text-left')}>Сотрудник</th>
                        <th scope="col" className={cn(th, 'text-right')}>Ремонтов</th>
                        <th scope="col" className={cn(th, 'text-right')}>Выручка</th>
                        <th scope="col" className={cn(th, 'text-right')}>Запчасти</th>
                        <th scope="col" className={cn(th, 'text-right')}>Прибыль</th>
                        <th scope="col" className={cn(th, 'text-right')}>Маржа</th>
                        <th scope="col" className={cn(th, 'text-right')}>Средний чек</th>
                        <th scope="col" className={cn(th, 'w-[15%] text-left')}>Доля прибыли</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map((group) => {
                        const active = group.key === selected?.key
                        const share = totals.profit > 0 ? (group.profit / totals.profit) * 100 : 0
                        return (
                          <tr
                            key={group.key}
                            className={cn('cursor-pointer border-t', active ? 'bg-[#E7F0FB]' : 'hover:bg-[#F8F9FA]')}
                            onClick={() => setSelectedKey(group.key)}
                          >
                            <th scope="row" className={cn(td, 'border-t text-left font-normal')}>
                              <button
                                type="button"
                                className={cn('text-left', active ? 'font-semibold text-[#174EA6]' : 'font-medium')}
                                onClick={() => setSelectedKey(group.key)}
                              >
                                {group.name}
                              </button>
                            </th>
                            <td className={cn(num, 'border-t')}>{group.rows.length}</td>
                            <td className={cn(num, 'border-t')}>{rub(group.revenue)}</td>
                            <td className={cn(num, 'border-t text-[#495057]')}>{rub(group.parts)}</td>
                            <td className={cn(num, 'border-t font-semibold')}>{rub(group.profit)}</td>
                            <td className={cn(num, 'border-t')}>{percent(margin(group.profit, group.revenue))}</td>
                            <td className={cn(num, 'border-t')}>{rub(group.revenue / group.rows.length)}</td>
                            <td className={cn(td, 'border-t')}>
                              <div className="flex items-center gap-2">
                                <div className="h-2 flex-1 overflow-hidden rounded bg-[#E9ECEF]">
                                  <div
                                    className="h-full rounded bg-primary"
                                    style={{ width: `${Math.max(0, (group.profit / maxShare) * 100)}%` }}
                                  />
                                </div>
                                <span className="w-14 text-right text-xs whitespace-nowrap text-[#495057] tabular-nums">
                                  {percent(share)}
                                </span>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot className="bg-muted/40">
                      <tr>
                        <th scope="row" className={cn(td, 'border-t text-left font-bold')}>Итого</th>
                        <td className={cn(num, 'border-t font-bold')}>{totals.count}</td>
                        <td className={cn(num, 'border-t font-bold')}>{rub(totals.revenue)}</td>
                        <td className={cn(num, 'border-t font-bold')}>{rub(totals.parts)}</td>
                        <td className={cn(num, 'border-t font-bold')}>{rub(totals.profit)}</td>
                        <td className={cn(num, 'border-t font-bold')}>{percent(margin(totals.profit, totals.revenue))}</td>
                        <td className={cn(num, 'border-t font-bold')}>{rub(totals.count ? totals.revenue / totals.count : 0)}</td>
                        <td className="border-t" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>

              {selected ? (
                <section className="flex flex-col gap-2">
                  <h2 className="text-base font-semibold">
                    {selected.name}: ремонты ({selected.rows.length})
                  </h2>
                  <div className="overflow-x-auto rounded-xl border bg-card">
                    <table className="w-full min-w-[48rem] border-separate border-spacing-0">
                      <thead className="bg-muted/40">
                        <tr>
                          <th scope="col" className={cn(th, 'text-left')}>Заказ</th>
                          <th scope="col" className={cn(th, 'w-[30%] text-left')}>Прибор</th>
                          <th scope="col" className={cn(th, 'text-left')}>Готов</th>
                          <th scope="col" className={cn(th, 'text-right')}>Сумма</th>
                          <th scope="col" className={cn(th, 'text-right')}>Запчасти</th>
                          <th scope="col" className={cn(th, 'text-right')}>Прибыль</th>
                          <th scope="col" className={cn(th, 'text-right')}>Маржа</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.rows.map((row) => {
                          const profit = row.total - row.purchaseCost
                          return (
                            <tr key={row.orderId}>
                              <th scope="row" className={cn(td, 'border-t text-left font-normal')}>
                                <button
                                  type="button"
                                  className="font-bold text-primary hover:underline"
                                  onClick={() => openSheet('order', row.orderId)}
                                >
                                  {row.number}
                                </button>
                              </th>
                              <td className={cn(td, 'border-t')}>{row.deviceLabel}</td>
                              <td className={cn(td, 'border-t text-[#495057] tabular-nums')}>{shortDate(row.doneAt)}</td>
                              <td className={cn(num, 'border-t')}>{rub(row.total)}</td>
                              <td className={cn(num, 'border-t text-[#495057]')}>{rub(row.purchaseCost)}</td>
                              <td className={cn(num, 'border-t font-semibold')}>{rub(profit)}</td>
                              <td className={cn(num, 'border-t')}>{percent(margin(profit, row.total))}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    Прибыль считается так же, как в карточке заказа: сумма заказа минус закупочная цена списанных запчастей.
                  </p>
                </section>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  )
}
