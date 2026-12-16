import { useMemo } from 'react'

import { formatMoney } from '@/lib/constants/inventory'
import { formatDate } from '@/lib/utils/date'
import { cn } from '@/lib/utils'

import type { InventoryBatch } from '../services/inventory-service'

/** Больше точек не помещается так, чтобы подписи читались; остальное — во вкладке «Партии». */
const MAX_POINTS = 6

/** Партии без настоящей покупки: их цена ничего не говорит о ценах поставщиков. */
const NOT_PURCHASE = new Set(['Недостача', 'Инвентаризация', 'Возврат из заказа'])

function rub(value: number) {
  return `${formatMoney(value).replace(/[,.]00$/, '')} ₽`
}

/** Динамика цены закупки по приходам: точка — приход, подпись — цена и дата. */
export function ItemPurchasePrices({
  batches,
  onShowBatches,
}: {
  /** По дате, от старых к новым. */
  batches: InventoryBatch[]
  onShowBatches: () => void
}) {
  const purchases = useMemo(
    () => batches.filter((row) => row.receiptId && row.purchasePrice > 0 && !NOT_PURCHASE.has(row.supplier)),
    [batches],
  )
  const points = purchases.slice(-MAX_POINTS)
  const last = points.at(-1)
  const previous = points.at(-2)
  const change = last && previous ? last.purchasePrice - previous.purchasePrice : 0

  return (
    <div className="mt-4 border-t border-[#E9ECEF] pt-3.5">
      <div className="mb-2 flex min-h-7 items-center justify-between gap-3">
        <h3 className="text-[13.5px] font-semibold">Цена закупки по приходам</h3>
        {last && previous ? (
          <span
            className={cn(
              'inline-flex h-7 items-center rounded-lg px-2.5 text-[12.5px] font-semibold tabular-nums',
              change > 0
                ? 'bg-[#FFF0D6] text-[#8A4B00]'
                : change < 0
                  ? 'bg-[#E6F4EA] text-[#1E6B30]'
                  : 'bg-[#F1F3F5] text-[#495057]',
            )}
          >
            {change === 0
              ? 'Как в прошлый раз'
              : `${change > 0 ? '+' : '−'}${rub(Math.abs(change))} к прошлой закупке`}
          </span>
        ) : null}
      </div>
      {!last ? (
        <p className="text-[13.5px] text-muted-foreground">Приходов ещё не было. График появится после первых закупок.</p>
      ) : points.length === 1 ? (
        <p className="text-[13.5px]">
          <span className="font-semibold tabular-nums">{rub(last.purchasePrice)}</span>
          <span className="ml-2 text-muted-foreground">
            {[formatDate(last.receiptDate), last.supplier].filter(Boolean).join(' · ')}
          </span>
        </p>
      ) : (
        <PriceLine points={points} />
      )}
      {purchases.length > points.length ? (
        <button
          type="button"
          onClick={onShowBatches}
          className="mt-3 text-[13px] font-medium text-primary hover:underline"
        >
          Последние {points.length} из {purchases.length}, все в «Партиях»
        </button>
      ) : null}
    </div>
  )
}

function PriceLine({ points }: { points: InventoryBatch[] }) {
  const prices = points.map((row) => row.purchasePrice)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  // Проценты от площадки графика. Сверху запас под подпись цены, по бокам — под половину подписи.
  const coords = points.map((row, index) => ({
    row,
    x: 8 + (84 * index) / (points.length - 1),
    y: max === min ? 60 : 92 - (62 * (row.purchasePrice - min)) / (max - min),
  }))
  const line = coords.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x} ${y}`).join(' ')

  return (
    <div
      role="img"
      aria-label={`Цена закупки: ${points
        .map((row) => `${formatDate(row.receiptDate)} ${rub(row.purchasePrice)}`)
        .join(', ')}`}
    >
      <div className="relative h-32">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
          <path d={`${line} L92 100 L8 100 Z`} fill="#E7F0FB" />
          <path d={line} fill="none" stroke="#0B63B3" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {coords.map(({ row, x, y }) => (
          <div
            key={row.id}
            className="absolute -translate-x-1/2 -translate-y-1/2 p-2"
            style={{ left: `${x}%`, top: `${y}%` }}
            title={[formatDate(row.receiptDate), row.supplier, rub(row.purchasePrice)].filter(Boolean).join(' · ')}
          >
            <span className="block size-2.5 rounded-full bg-[#0B63B3] ring-2 ring-card" />
            <span className="absolute bottom-full left-1/2 -translate-x-1/2 text-[13px] leading-none font-semibold whitespace-nowrap tabular-nums">
              {rub(row.purchasePrice)}
            </span>
          </div>
        ))}
      </div>
      <div className="relative mt-1.5 h-5" aria-hidden="true">
        {coords.map(({ row, x }) => (
          <span
            key={row.id}
            className="absolute -translate-x-1/2 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
            style={{ left: `${x}%` }}
          >
            {formatDate(row.receiptDate)}
          </span>
        ))}
      </div>
    </div>
  )
}
