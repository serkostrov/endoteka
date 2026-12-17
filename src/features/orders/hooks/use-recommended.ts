import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'

import {
  getOrderRecommended,
  saveRecommended,
  writeOffRecommendedLine,
  type OrderRecommended,
  type RecommendedChanges,
} from '../services/recommended-service'

const recommendedKey = (orderId: string) => ['orders', 'recommended', orderId] as const

export function useOrderRecommended(orderId: string) {
  return useQuery({
    queryKey: recommendedKey(orderId),
    queryFn: () => getOrderRecommended(orderId),
    refetchOnWindowFocus: true,
    // Галочку мог поставить другой сотрудник при смене статуса.
    refetchInterval: 15_000,
  })
}

/**
 * Сколько сохранённый рекомендованный ремонт добавляет к сумме: 0, пока клиент его не согласовал.
 * Берём из кэша в момент сохранения: оба черновика карточки сохраняются подряд.
 */
export function savedRecommendedTotal(queryClient: QueryClient, orderId: string) {
  const data = queryClient.getQueryData<OrderRecommended>(recommendedKey(orderId))
  return data?.approved ? data.lines.reduce((total, line) => total + line.quantity * line.unitPrice, 0) : 0
}

export function useRecommendedMutations(orderId: string) {
  const queryClient = useQueryClient()
  const onSuccess = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['orders'] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all }),
    ])
  }
  return {
    save: useMutation({ mutationFn: (changes: RecommendedChanges) => saveRecommended(orderId, changes), onSuccess }),
    writeOff: useMutation({ mutationFn: writeOffRecommendedLine, onSuccess }),
  }
}
