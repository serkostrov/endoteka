import { SectionCard } from '@/components/shared/SectionCard'
import { useOrderRights } from '@/features/orders/hooks/use-order-rights'
import { useOrder } from '@/features/orders/hooks/use-orders'

import { OrderWorkCompositionSearch } from './OrderWorkCompositionSearch'
import { OrderWorkCompositionTable } from './OrderWorkCompositionTable'

export function OrderWorkScopeTab({ orderId }: { orderId: string }) {
  const orderQuery = useOrder(orderId)
  const { canEditWork } = useOrderRights(orderQuery.data)
  return (
    <SectionCard title="Состав работы" flat className="space-y-4">
      {canEditWork ? <OrderWorkCompositionSearch orderId={orderId} /> : null}
      <OrderWorkCompositionTable orderId={orderId} />
    </SectionCard>
  )
}
