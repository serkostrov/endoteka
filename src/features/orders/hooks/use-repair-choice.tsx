import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { getErrorMessage } from '@/lib/errors'
import { formatMoney } from '@/lib/utils/number'
import { cn } from '@/lib/utils'

import { listRepairChoiceRequests, setRepairChoice, type RepairChoiceRequest } from '../services/recommended-service'

type Choice = 'minimal' | 'recommended'

/**
 * Проверка при смене статуса (17.12.2026): из согласования в работу — только с ответом,
 * какой ремонт согласовал клиент. Один и тот же код для карточки заказа, доски и массовой смены.
 * askRepairChoice вернёт false, если человек нажал «Отмена»: статус тогда не меняем.
 */
export function useRepairChoice() {
  const queryClient = useQueryClient()
  const [orders, setOrders] = useState<RepairChoiceRequest[]>([])
  const [statusName, setStatusName] = useState('')
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [saving, setSaving] = useState(false)
  const resolver = useRef<((ok: boolean) => void) | null>(null)
  const ready = orders.every((order) => choices[order.orderId])

  async function askRepairChoice(orderIds: string[], status: { id: string; name: string }): Promise<boolean> {
    const requests = await listRepairChoiceRequests(orderIds, status.id)
    if (requests.length === 0) {
      return true
    }
    // Заранее ничего не выбрано: человек должен ответить сам.
    setChoices({})
    setStatusName(status.name)
    setOrders(requests)
    return new Promise((resolve) => {
      resolver.current = resolve
    })
  }

  function finish(ok: boolean) {
    setOrders([])
    resolver.current?.(ok)
    resolver.current = null
  }

  async function confirm() {
    setSaving(true)
    try {
      for (const order of orders) {
        await setRepairChoice(order.orderId, choices[order.orderId] === 'recommended', true)
      }
      await queryClient.invalidateQueries({ queryKey: ['orders'] })
      finish(true)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const single = orders.length === 1 ? orders[0] : null

  const repairChoiceDialog = (
    <Dialog
      open={orders.length > 0}
      onOpenChange={(open) => {
        if (!open && !saving) {
          finish(false)
        }
      }}
    >
      <DialogContent className="sm:max-w-[29rem]" onClick={(event) => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>Какой ремонт согласовал клиент?</DialogTitle>
          <DialogDescription>
            {single
              ? `Заказ ${single.number} перейдёт из «${single.fromStatus}» в «${statusName}».`
              : `Выберите для каждого заказа. Новый статус: «${statusName}».`}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto">
          {orders.map((order) => (
            <fieldset key={order.orderId} className="space-y-2">
              {single ? null : <legend className="mb-2 text-sm font-semibold">Заказ {order.number}</legend>}
              <ChoiceOption
                name={order.orderId}
                title="Минимальный ремонт"
                hint={positions(order.minimalCount)}
                total={order.minimalTotal}
                checked={choices[order.orderId] === 'minimal'}
                onSelect={() => setChoices((current) => ({ ...current, [order.orderId]: 'minimal' }))}
              />
              <ChoiceOption
                name={order.orderId}
                title="Рекомендованный ремонт"
                hint={`${positions(order.minimalCount + order.recommendedCount)}, вместе с минимальным`}
                total={order.recommendedTotal}
                checked={choices[order.orderId] === 'recommended'}
                onSelect={() => setChoices((current) => ({ ...current, [order.orderId]: 'recommended' }))}
              />
            </fieldset>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={() => finish(false)}>
            Отмена
          </Button>
          <Button type="button" disabled={!ready || saving} onClick={() => void confirm()}>
            {saving ? 'Сохранение…' : 'Сменить статус'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  return { askRepairChoice, repairChoiceDialog }
}

function ChoiceOption({
  name,
  title,
  hint,
  total,
  checked,
  onSelect,
}: {
  name: string
  title: string
  hint: string
  total: number | null
  checked: boolean
  onSelect: () => void
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-3 rounded-[10px] border px-3.5 py-3',
        checked ? 'border-primary bg-[#F3F8FE]' : 'border-input bg-card hover:bg-[#F8F9FA]',
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="size-4 shrink-0 accent-primary" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      {total === null ? null : (
        <span className="text-sm font-semibold whitespace-nowrap tabular-nums">{formatMoney(total)} ₽</span>
      )}
    </label>
  )
}

function positions(count: number) {
  const tail = count % 100
  const last = count % 10
  const word =
    tail >= 11 && tail <= 14 ? 'позиций' : last === 1 ? 'позиция' : last >= 2 && last <= 4 ? 'позиции' : 'позиций'
  return `${count} ${word}`
}
