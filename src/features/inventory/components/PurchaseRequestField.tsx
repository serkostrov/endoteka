import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { InlineEditField } from '@/components/shared/InlineEditField'
import { Checkbox } from '@/components/ui/checkbox'
import { formatQuantity } from '@/lib/constants/inventory'
import { AppError, getErrorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/utils/date'

import { useItemPurchaseRequest, useSetItemPurchaseRequest, useSetPurchaseStatus } from '../hooks/use-purchase'

type PurchaseRequestFieldProps = {
  itemId: string
  unitName?: string
  canEdit: boolean
}

/**
 * Галочка «В закупку»: ставит позицию в список на закупку и убирает из него.
 * Пока позиция в списке, количество и комментарий правятся на месте.
 */
export function PurchaseRequestField({ itemId, unitName = '', canEdit }: PurchaseRequestFieldProps) {
  const query = useItemPurchaseRequest(itemId)
  const save = useSetItemPurchaseRequest(itemId)
  const setStatus = useSetPurchaseStatus()
  const [toggling, setToggling] = useState(false)
  const request = query.data ?? null

  // База принимает количество и комментарий вместе. Держим последние значения и пишем по очереди,
  // чтобы правка одного поля не вернула старое значение другого.
  const latest = useRef({ quantity: 1, comment: '' })
  const queue = useRef<Promise<void>>(Promise.resolve())
  useEffect(() => {
    latest.current = { quantity: request?.quantity ?? 1, comment: request?.comment ?? '' }
  }, [request])

  function change(patch: { quantity?: number; comment?: string }) {
    const next = { ...latest.current, ...patch }
    latest.current = next
    const run = queue.current.then(async () => {
      try {
        await save.mutateAsync({ inList: true, ...next })
        toast.success('Сохранено')
      } catch (error) {
        toast.error(getErrorMessage(error))
        throw error
      }
    })
    queue.current = run.catch(() => undefined)
    return run
  }

  async function toggle(inList: boolean) {
    const before = request
    setToggling(true)
    try {
      await save.mutateAsync({ inList, quantity: 1, comment: '' })
      if (inList) {
        toast.success('Добавлено в список на закупку')
      } else {
        toast.success('Убрано из списка на закупку', {
          action: before
            ? {
                label: 'Вернуть',
                onClick: () => {
                  void (async () => {
                    try {
                      await save.mutateAsync({ inList: true, quantity: before.quantity, comment: before.comment })
                      if (before.status === 'ordered') {
                        await setStatus.mutateAsync({ itemId, status: before.status })
                      }
                    } catch (error) {
                      toast.error(getErrorMessage(error))
                    }
                  })()
                },
              }
            : undefined,
        })
      }
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setToggling(false)
    }
  }

  if (query.error) {
    return <p className="text-sm text-destructive">{getErrorMessage(query.error)}</p>
  }

  return (
    <div>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox
          checked={request !== null}
          disabled={!canEdit || toggling || query.isLoading}
          onCheckedChange={(next) => void toggle(next === true)}
          className="mt-0.5"
        />
        <span className="min-w-0">
          <span className="font-medium">В закупку</span>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">
            {query.isLoading
              ? 'Загрузка…'
              : request
                ? [
                    `${request.status === 'ordered' ? 'Заказано' : 'В списке на закупку'}, добавил ${request.addedByName || 'неизвестно'}`,
                    request.addedAt ? formatDateTime(request.addedAt) : '',
                  ]
                    .filter(Boolean)
                    .join(', ')
                : 'Нет в списке на закупку.'}
          </span>
        </span>
      </label>
      {request ? (
        <div className="mt-1 ml-4 grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-1 text-[13.5px] [&>span]:py-[5px] [&>span]:pl-2 [&>span]:leading-5 [&>span]:text-muted-foreground">
          <span>Купить</span>
          <InlineEditField
            ariaLabel="Количество для закупки"
            value={String(request.quantity)}
            format={(text) => `${formatQuantity(Number(text.replace(',', '.')) || 0)} ${unitName}`.trim()}
            inputMode="decimal"
            disabled={!canEdit}
            className="font-medium"
            onSave={async (text) => {
              const quantity = Number(text.replace(/\s/g, '').replace(',', '.'))
              if (!Number.isFinite(quantity) || quantity <= 0) {
                const error = new AppError('VALIDATION', 'Количество для закупки должно быть больше нуля.')
                toast.error(error.message)
                throw error
              }
              await change({ quantity })
            }}
          />
          <span>Комментарий</span>
          <InlineEditField
            ariaLabel="Комментарий к закупке"
            value={request.comment}
            placeholder="У кого брать, срочность"
            disabled={!canEdit}
            onSave={(comment) => change({ comment })}
          />
        </div>
      ) : null}
    </div>
  )
}
