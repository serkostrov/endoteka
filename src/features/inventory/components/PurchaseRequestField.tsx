import { useState } from 'react'
import { toast } from 'sonner'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { getErrorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/utils/date'

import { useItemPurchaseRequest, useSetItemPurchaseRequest } from '../hooks/use-purchase'
import type { PurchaseRequest } from '../services/purchase-service'

type PurchaseRequestFieldProps = {
  itemId: string
  unitName?: string
  disabled?: boolean
}

/**
 * Галочка «Список на закупку» в карточке позиции.
 * Сохраняется сразу, без кнопки «Сохранить»: галочка — при нажатии,
 * количество и комментарий — когда уходишь из поля.
 */
export function PurchaseRequestField({ itemId, unitName, disabled = false }: PurchaseRequestFieldProps) {
  const query = useItemPurchaseRequest(itemId)
  const request = query.data ?? null

  if (query.isLoading) {
    return <div className="h-12 animate-pulse rounded-lg bg-muted" aria-busy="true" />
  }

  // key: при смене данных с сервера поля берут свежие значения.
  return (
    <PurchaseRequestEditor
      key={request ? `${request.itemId}|${request.quantity}|${request.comment}` : 'none'}
      itemId={itemId}
      request={request}
      unitName={unitName}
      disabled={disabled}
    />
  )
}

function PurchaseRequestEditor({
  itemId,
  request,
  unitName,
  disabled,
}: {
  itemId: string
  request: PurchaseRequest | null
  unitName?: string
  disabled: boolean
}) {
  const save = useSetItemPurchaseRequest(itemId)
  const inList = Boolean(request)
  const [quantityText, setQuantityText] = useState(request ? String(request.quantity) : '1')
  const [comment, setComment] = useState(request?.comment ?? '')
  const busy = disabled || save.isPending

  async function persist(next: { inList: boolean; quantity: number; comment: string }, okMessage?: string) {
    try {
      await save.mutateAsync(next)
      if (okMessage) {
        toast.success(okMessage)
      }
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  function parsedQuantity() {
    const value = Number(quantityText.replace(',', '.'))
    return Number.isFinite(value) && value > 0 ? value : null
  }

  function handleToggle(checked: boolean) {
    if (checked) {
      void persist({ inList: true, quantity: parsedQuantity() ?? 1, comment }, 'Добавлено в список на закупку')
    } else {
      void persist({ inList: false, quantity: 1, comment: '' }, 'Убрано из списка на закупку')
    }
  }

  function handleBlurSave() {
    if (!request) {
      return
    }
    const quantity = parsedQuantity()
    if (quantity === null) {
      toast.error('Количество для закупки должно быть больше нуля')
      setQuantityText(String(request.quantity))
      return
    }
    if (quantity === request.quantity && comment.trim() === request.comment) {
      return
    }
    void persist({ inList: true, quantity, comment: comment.trim() })
  }

  return (
    <div className="space-y-3">
      <label className="flex items-start gap-2 text-sm">
        <Checkbox
          checked={inList}
          onCheckedChange={(next) => handleToggle(next === true)}
          disabled={busy}
          className="mt-0.5"
        />
        <span className="min-w-0">
          <span className="font-medium">Список на закупку</span>
          <span className="mt-0.5 block text-muted-foreground">
            Позиция появится на складе во вкладке «Список на закупку».
          </span>
        </span>
      </label>

      {inList ? (
        <div className="space-y-2 pl-6">
          <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <label className="grid gap-1 text-sm">
              <span className="text-muted-foreground">Сколько купить{unitName ? `, ${unitName}` : ''}</span>
              <Input
                inputMode="decimal"
                value={quantityText}
                disabled={busy}
                onChange={(event) => setQuantityText(event.target.value)}
                onBlur={handleBlurSave}
              />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-muted-foreground">Комментарий</span>
              <Input
                value={comment}
                disabled={busy}
                placeholder="Необязательно: у кого брать, срочность"
                onChange={(event) => setComment(event.target.value)}
                onBlur={handleBlurSave}
              />
            </label>
          </div>
          {request?.addedAt ? (
            <p className="text-xs text-muted-foreground">
              Добавил: {request.addedByName || 'неизвестно'}, {formatDateTime(request.addedAt)}
              {request.status === 'ordered' ? ' · заказано' : ''}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
