import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { IconActionButton } from '@/components/shared/IconActionButton'
import { Button } from '@/components/ui/button'
import { useHasPermission } from '@/features/auth'
import { InventoryWriteOffStatus } from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'

import { useDeleteInventoryWriteOff, type InventoryWriteOffDeleteMode } from '../hooks/use-inventory'

type WriteOffDeleteTarget = {
  id: string
  reason: string
  status?: string
}

type WriteOffDeleteControlProps = {
  writeOff: WriteOffDeleteTarget
  onDeleted?: () => void
  size?: 'icon' | 'icon-sm'
  variant?: 'icon' | 'button'
}

export function WriteOffDeleteControl({
  writeOff,
  onDeleted,
  size = 'icon-sm',
  variant = 'icon',
}: WriteOffDeleteControlProps) {
  const canWriteOff = useHasPermission(Permission.InventoryWriteOff)
  // Скрыть документ без отмены может только тот, кому можно удалять со склада.
  const canHide = useHasPermission(Permission.InventoryDelete)
  const remove = useDeleteInventoryWriteOff()
  const [open, setOpen] = useState(false)
  const [pendingMode, setPendingMode] = useState<InventoryWriteOffDeleteMode | null>(null)
  const isDraft = writeOff.status === InventoryWriteOffStatus.Draft

  if (!canWriteOff) {
    return null
  }

  async function runDelete(mode: InventoryWriteOffDeleteMode) {
    setPendingMode(mode)
    try {
      await remove.mutateAsync({ id: writeOff.id, mode })
      onDeleted?.()
      toast.success(
        isDraft
          ? 'Черновик удалён'
          : mode === 'hide'
            ? 'Запись списания скрыта'
            : 'Списание отменено, остаток возвращён',
      )
      setOpen(false)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setPendingMode(null)
    }
  }

  const trigger =
    variant === 'button' ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="text-destructive hover:text-destructive"
        onClick={() => setOpen(true)}
      >
        Удалить
      </Button>
    ) : (
      <IconActionButton
        label="Удалить"
        variant="ghost"
        size={size}
        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={() => setOpen(true)}
      >
        <Trash2 />
      </IconActionButton>
    )

  const reasonLabel = writeOff.reason || 'без причины'

  return (
    <div
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {trigger}
      {isDraft ? (
        <ConfirmDialog
          open={open}
          title="Удалить черновик?"
          description={`${reasonLabel}: черновик будет удалён без изменений на складе.`}
          cancelLabel="Отмена"
          confirmLabel="Удалить"
          isPending={pendingMode === 'reverse'}
          onOpenChange={setOpen}
          onConfirm={() => void runDelete('reverse')}
        />
      ) : (
        <ConfirmDialog
          open={open}
          title="Удалить списание?"
          description={
            canHide
              ? `${reasonLabel}: «Удалить запись» скроет документ без изменения остатка. «Отменить списание» вернёт количество на склад.`
              : `${reasonLabel}: количество вернётся на склад. Отменить списание может тот, кто его оформил, в течение суток.`
          }
          cancelLabel="Отменить"
          confirmLabel="Отменить списание"
          extraAction={
            canHide
              ? {
                label: 'Удалить запись',
                variant: 'outline',
                isPending: pendingMode === 'hide',
                onClick: () => void runDelete('hide'),
                }
              : undefined
          }
          isPending={pendingMode === 'reverse'}
          onOpenChange={setOpen}
          onConfirm={() => void runDelete('reverse')}
        />
      )}
    </div>
  )
}
