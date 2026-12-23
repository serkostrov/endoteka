import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { useHasPermission } from '@/features/auth'
import { Permission } from '@/lib/constants/permissions'

import { getOrderLineCosts, setOrderLineCosts, type OrderLineCosts } from '../services/line-costs-service'

const lineCostsKey = (orderId: string) => ['orders', 'line-costs', orderId] as const
const NO_COSTS: OrderLineCosts = {}

/** Закупочные цены видят те же, кто видит склад. То же проверяет база. */
export function useCanSeeLineCosts() {
  return useHasPermission(Permission.InventoryRead)
}

export function useOrderLineCosts(orderId: string) {
  const canSee = useCanSeeLineCosts()
  const query = useQuery({
    queryKey: lineCostsKey(orderId),
    queryFn: () => getOrderLineCosts(orderId),
    enabled: canSee && Boolean(orderId),
  })
  return { canSee, costs: query.data ?? NO_COSTS, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

/** После сохранения стоимости пересчитываем и прибыль. */
export async function invalidateLineCosts(queryClient: QueryClient, orderId: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: lineCostsKey(orderId) }),
    queryClient.invalidateQueries({ queryKey: ['orders', 'profit', orderId] }),
  ])
}

export function useSetOrderLineCost(orderId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { lineId: string; unitCost: number }) => setOrderLineCosts(orderId, [input]),
    onSuccess: () => invalidateLineCosts(queryClient, orderId),
  })
}
