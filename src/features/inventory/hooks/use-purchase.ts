import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'

import {
  getItemPurchaseRequest,
  listPurchaseRequests,
  setItemPurchaseRequest,
  setPurchaseRequestStatus,
  type PurchaseRequestInput,
  type PurchaseStatus,
} from '../services/purchase-service'

export function usePurchaseList() {
  return useQuery({
    queryKey: queryKeys.inventory.purchaseList,
    queryFn: listPurchaseRequests,
  })
}

export function useItemPurchaseRequest(itemId: string) {
  return useQuery({
    queryKey: queryKeys.inventory.purchaseRequest(itemId),
    queryFn: () => getItemPurchaseRequest(itemId),
  })
}

function invalidatePurchase(queryClient: ReturnType<typeof useQueryClient>, itemId?: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.purchaseList }),
    itemId
      ? queryClient.invalidateQueries({ queryKey: queryKeys.inventory.purchaseRequest(itemId) })
      : Promise.resolve(),
  ])
}

export function useSetItemPurchaseRequest(itemId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: PurchaseRequestInput) => setItemPurchaseRequest(itemId, input),
    onSuccess: async () => {
      await invalidatePurchase(queryClient, itemId)
    },
  })
}

export function useSetPurchaseStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ itemId, status }: { itemId: string; status: PurchaseStatus }) =>
      setPurchaseRequestStatus(itemId, status),
    onSuccess: async (_data, variables) => {
      await invalidatePurchase(queryClient, variables.itemId)
    },
  })
}
