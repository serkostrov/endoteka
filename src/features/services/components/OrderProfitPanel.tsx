import { useQuery } from '@tanstack/react-query'
import { TrendingUp } from 'lucide-react'

import { TableCell, TableRow } from '@/components/ui/table'
import { useHasPermission } from '@/features/auth'
import { formatMoney } from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'

async function getOrderPurchaseCost(orderId: string): Promise<number> {
  const { data, error } = await getSupabase().rpc('get_order_profit', { target_order_id: orderId })
  if (error) {
    throw toAppError(error, 'Не удалось посчитать прибыль.')
  }
  return Number(data?.[0]?.purchase_cost ?? 0)
}

/**
 * Расчётная прибыль заказа: сумма заказа − закупка запчастей по партиям склада
 * − закупочная стоимость, указанная вручную у услуг и позиций «только для заказа».
 * По праву «Деньги и прибыль»; остальным — null (строка не показывается).
 */
function useOrderProfit(orderId: string, total: number) {
  const canSeeProfit = useHasPermission(Permission.FinanceRead)
  const query = useQuery({
    queryKey: ['orders', 'profit', orderId],
    queryFn: () => getOrderPurchaseCost(orderId),
    enabled: canSeeProfit,
    refetchOnWindowFocus: true,
    // Закупка меняется после сохранения состава работ — подтягиваем сами.
    refetchInterval: 15_000,
  })
  if (!canSeeProfit || query.data === undefined) {
    return null
  }
  const profit = total - query.data
  const margin = total > 0 ? Math.round((profit / total) * 100) : null
  return { profit, margin }
}

function ProfitLabel({ margin }: { margin: number | null }) {
  return (
    <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
      <TrendingUp className="size-4 shrink-0 text-[#868E96]" aria-hidden="true" />
      <span className="font-medium text-[#495057]">Расчётная прибыль</span>
      {margin !== null ? <span className="tabular-nums">{margin} %</span> : null}
    </span>
  )
}

/**
 * Строка под таблицей «Состав работы»: отделена отступом, оформлена «таблеткой».
 * Подпись начинается там же, где значки запчасть/работа; сумма — ровно под колонкой «Сумма».
 */
export function OrderProfitRow({ orderId, total, cellPad }: { orderId: string; total: number; cellPad: string }) {
  const result = useOrderProfit(orderId, total)
  if (!result) {
    return null
  }
  return (
    <TableRow className="border-0 hover:bg-transparent">
      <TableCell colSpan={5} className="px-0 pt-4 pb-1">
        <div className="flex items-center justify-between gap-3 rounded-full border border-[#E9ECEF] bg-[#F8F9FA] py-1.5 pr-2 pl-2">
          <ProfitLabel margin={result.margin} />
          <span className="text-sm whitespace-nowrap text-[#495057] tabular-nums">{formatMoney(result.profit)}</span>
        </div>
      </TableCell>
      <TableCell className={cellPad} aria-hidden />
    </TableRow>
  )
}

/** То же для телефона (там вместо таблицы карточки). */
export function OrderProfitLine({ orderId, total }: { orderId: string; total: number }) {
  const result = useOrderProfit(orderId, total)
  if (!result) {
    return null
  }
  return (
    <div className="mt-1 flex items-center justify-between gap-3 rounded-full border border-[#E9ECEF] bg-[#F8F9FA] py-1.5 pr-3 pl-2 md:hidden">
      <ProfitLabel margin={result.margin} />
      <span className="text-sm text-[#495057] tabular-nums">{formatMoney(result.profit)} ₽</span>
    </div>
  )
}
