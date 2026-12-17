import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'

import {
  addRecommendedLine,
  getOrderRecommended,
  removeRecommendedLine,
  setRepairChoice,
  updateRecommendedLine,
  writeOffRecommendedLine,
  type RecommendedLineInput,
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

/** Сколько рекомендованный ремонт добавляет к сумме заказа: 0, пока клиент его не согласовал. */
export function useRecommendedTotal(orderId: string) {
  const { data } = useOrderRecommended(orderId)
  const sum = (data?.lines ?? []).reduce((total, line) => total + line.quantity * line.unitPrice, 0)
  return { hasLines: (data?.lines.length ?? 0) > 0, approved: data?.approved ?? false, sum, added: data?.approved ? sum : 0 }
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
    add: useMutation({ mutationFn: (input: RecommendedLineInput) => addRecommendedLine(orderId, input), onSuccess }),
    update: useMutation({
      mutationFn: (input: { id: string; quantity: number; unitPrice: number }) =>
        updateRecommendedLine(input.id, input.quantity, input.unitPrice),
      onSuccess,
    }),
    remove: useMutation({ mutationFn: removeRecommendedLine, onSuccess }),
    writeOff: useMutation({ mutationFn: writeOffRecommendedLine, onSuccess }),
    approve: useMutation({ mutationFn: (approved: boolean) => setRepairChoice(orderId, approved, false), onSuccess }),
  }
}
