import { useCurrentUser, useHasPermission } from '@/features/auth'
import { Permission } from '@/lib/constants/permissions'

/**
 * Что можно в заказе. То же самое проверяет база, здесь — только чтобы не показывать лишние кнопки.
 * Закрытый заказ меняют те, у кого есть «Менять закрытые».
 */
export function useOrderRights(order?: { isTerminal: boolean } | null) {
  const update = useHasPermission(Permission.OrdersUpdate)
  const work = useHasPermission(Permission.OrdersEditWork)
  const prices = useHasPermission(Permission.OrdersEditPrices)
  const closed = useHasPermission(Permission.OrdersEditClosed)
  const assign = useHasPermission(Permission.OrdersAssign)
  const seeCustomer = useHasPermission(Permission.CustomersRead)
  const seePrices = useHasPermission(Permission.OrdersReadPrices)
  const changeStatus = useHasPermission(Permission.OrdersChangeStatus)
  const open = !order?.isTerminal || closed

  return {
    /** Записка, комплектация, прибор и клиент. */
    canEditCard: update && open,
    canEditWork: work && open,
    canEditPrices: prices && open,
    canEditDates: update && prices && open,
    canChangeStatus: changeStatus && open,
    canAssign: assign && update && open,
    seeCustomer,
    seePrices,
  }
}

/** Файл удаляет тот, кто его добавил, или тот, кому можно удалять заказы. */
export function useCanDeleteFile() {
  const user = useCurrentUser()
  const canDeleteAny = useHasPermission(Permission.OrdersDelete)
  const canComment = useHasPermission(Permission.OrdersComment)
  return (file: { createdBy?: string | null } | undefined) =>
    Boolean(file) && (canDeleteAny || (canComment && Boolean(user?.id) && file?.createdBy === user?.id))
}
