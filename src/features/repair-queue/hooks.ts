import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'

import {
  getRepairReport,
  listRepairEngineers,
  listRepairQueue,
  setRepairQueue,
} from './services/repair-queue-service'

// Ключи внутри заказов: любая правка заказа обновляет и очередь, и отчёт.
const queueKey = [...queryKeys.orders.all, 'repair-queue'] as const
const engineersKey = [...queryKeys.orders.all, 'repair-engineers'] as const

export function useRepairQueue() {
  return useQuery({ queryKey: queueKey, queryFn: listRepairQueue, refetchOnWindowFocus: true, refetchInterval: 60_000 })
}

export function useRepairEngineers() {
  return useQuery({ queryKey: engineersKey, queryFn: listRepairEngineers, staleTime: 5 * 60_000 })
}

export function useSetRepairQueue() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { responsibleId: string | null; orderIds: string[] }) =>
      setRepairQueue(input.responsibleId, input.orderIds),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.orders.all })
    },
  })
}

export function useRepairReport(from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.orders.all, 'repair-report', from, to],
    queryFn: () => getRepairReport(from, to),
    enabled: enabled && Boolean(from) && Boolean(to),
  })
}
