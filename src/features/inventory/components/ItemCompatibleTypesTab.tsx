import { useMemo, useState } from 'react'
import { ChevronDown, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'

import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { IconActionButton } from '@/components/shared/IconActionButton'
import { LoadingState } from '@/components/shared/LoadingState'
import { SectionCard } from '@/components/shared/SectionCard'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useHasPermission } from '@/features/auth'
import {
  DeviceTypeSearchField,
  type DeviceTypePick,
} from '@/features/devices/components/DeviceTypeSearchField'
import {
  useDeviceCompatiblePartGroups,
  useInventoryItemCompatibleTypes,
  useLinkInventoryItemCompatibleType,
  useSetInventoryItemCompatibleGroup,
  useUnlinkInventoryItemCompatibleType,
} from '@/features/devices/hooks/use-compatible-parts'
import type { CompatibleDeviceType, CompatiblePartGroup } from '@/features/devices/services/compatible-parts-service'
import { InventoryItemCoverThumb } from '@/features/inventory/components/InventoryItemCoverThumb'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

type ItemCompatibleTypesTabProps = {
  itemId: string
  itemName: string
}

/**
 * Подсказка группы. Сначала — где эта деталь уже стоит у других приборов,
 * потом — по словам в названии («Дистальная насадка» → «Дистальная группа»).
 */
function suggestGroup(
  groups: CompatiblePartGroup[],
  linked: CompatibleDeviceType[],
  itemName: string,
): { groupId: string; reason: string } | null {
  const counts = new Map<string, number>()
  for (const row of linked) {
    if (row.groupId) counts.set(row.groupId, (counts.get(row.groupId) ?? 0) + 1)
  }
  const best = [...counts].sort((a, b) => b[1] - a[1])[0]
  if (best) {
    const sample = linked.find((row) => row.groupId === best[0])
    return { groupId: best[0], reason: sample ? `как у ${sample.name}` : 'как у других приборов' }
  }
  const name = itemName.toLocaleLowerCase('ru')
  const byName = groups.find((group) =>
    group.name
      .toLocaleLowerCase('ru')
      .split(/[^а-яёa-z0-9]+/)
      // «группа», «часть» ни о чём не говорят; у остальных слов сравниваем начало.
      .some((word) => word.length >= 6 && word !== 'группа' && name.includes(word.slice(0, 6))),
  )
  return byName ? { groupId: byName.id, reason: 'по названию детали' } : null
}

export function ItemCompatibleTypesTab({ itemId, itemName }: ItemCompatibleTypesTabProps) {
  const canUpdate = useHasPermission(Permission.DevicesEditModels)
  const typesQuery = useInventoryItemCompatibleTypes(itemId)
  const linkType = useLinkInventoryItemCompatibleType(itemId)
  const moveType = useSetInventoryItemCompatibleGroup(itemId)
  const groupsQuery = useDeviceCompatiblePartGroups(null)
  const groups = groupsQuery.data ?? []
  const unlinkType = useUnlinkInventoryItemCompatibleType(itemId)
  const [adding, setAdding] = useState(false)
  // Прибор выбран, ждём выбора группы.
  const [picked, setPicked] = useState<DeviceTypePick | null>(null)
  const types = typesQuery.data ?? []
  const linkedIds = useMemo(
    () => new Set((typesQuery.data ?? []).map((row) => row.id)),
    [typesQuery.data],
  )

  function handlePick(pick: DeviceTypePick) {
    if (linkedIds.has(pick.id)) {
      toast.message('Этот вид уже в списке')
      return
    }
    setPicked(pick)
  }

  function closeAdding() {
    setAdding(false)
    setPicked(null)
  }

  async function handleAdd(pick: DeviceTypePick, group: CompatiblePartGroup) {
    try {
      await linkType.mutateAsync({ referenceItemId: pick.id, groupId: group.id })
      toast.success(`${pick.name}: добавлено в «${group.name}»`)
      closeAdding()
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  async function handleMove(row: CompatibleDeviceType, group: CompatiblePartGroup) {
    try {
      await moveType.mutateAsync({ referenceItemId: row.id, groupId: group.id })
      toast.success(`${row.name}: перенесено в «${group.name}»`)
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  async function handleRemove(row: CompatibleDeviceType) {
    try {
      await unlinkType.mutateAsync(row.id)
      toast.success('Прибор убран')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <SectionCard
      title="Совместимость"
      description="К каким приборам подходит деталь и в какой группе запасных частей она у них стоит."
      actions={
        canUpdate ? (
          <Button
            type="button"
            variant={adding ? 'secondary' : 'outline'}
            size="sm"
            className="shrink-0"
            onClick={() => (adding ? closeAdding() : setAdding(true))}
          >
            {adding ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
            {adding ? 'Закрыть' : 'Добавить'}
          </Button>
        ) : null
      }
    >
      <div className="space-y-3">
        {adding ? (
          <div className="rounded-lg border bg-muted/30 p-3">
            {picked ? (
              <GroupChoice
                pick={picked}
                groupsFallback={groups}
                suggestion={suggestGroup(groups, types, itemName)}
                pending={linkType.isPending}
                onBack={() => setPicked(null)}
                onChoose={(group) => void handleAdd(picked, group)}
              />
            ) : (
              <DeviceTypeSearchField
                excludeIds={linkedIds}
                suggestSide="bottom"
                searchPlaceholder="Найти модель или модификацию"
                onSelect={handlePick}
              />
            )}
          </div>
        ) : null}

        {typesQuery.isLoading ? (
          <LoadingState label="Загрузка приборов" className="min-h-24 py-6" />
        ) : typesQuery.error ? (
          <ErrorState description={getErrorMessage(typesQuery.error)} />
        ) : types.length === 0 ? (
          <EmptyState
            title="Подходящих приборов нет"
            description={
              canUpdate ? 'Добавьте виды приборов.' : 'Для этой детали ещё не указали виды.'
            }
            className="py-12"
          />
        ) : (
          <ul className="overflow-hidden rounded-lg border divide-y">
            {types.map((row) => (
              <li key={row.id} className="group relative">
                <div className="flex w-full items-center gap-3 px-3 py-2.5">
                  <InventoryItemCoverThumb src={row.coverUrl} alt={row.name} className="size-11" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{row.name}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      {row.setName ? <span>{row.setName}</span> : null}
                      {row.pathLabel && row.pathLabel !== row.name ? (
                        <span className="truncate">{row.pathLabel}</span>
                      ) : null}
                      {row.code ? <span className="font-mono">{row.code}</span> : null}
                    </span>
                  </span>
                  <GroupBadge
                    group={groups.find((group) => group.id === row.groupId)}
                    groups={groups}
                    canUpdate={canUpdate}
                    pending={moveType.isPending}
                    onMove={(group) => void handleMove(row, group)}
                  />
                  {canUpdate ? <span className="size-7 shrink-0" aria-hidden="true" /> : null}
                </div>
                {canUpdate ? (
                  <div className="absolute top-1/2 right-3 -translate-y-1/2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <IconActionButton
                      label="Убрать"
                      size="icon-sm"
                      className="bg-card text-destructive shadow-sm hover:text-destructive"
                      disabled={unlinkType.isPending}
                      onClick={() => {
                        void handleRemove(row)
                      }}
                    >
                      <Trash2 />
                    </IconActionButton>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </SectionCard>
  )
}

/** Второй шаг добавления: в какую группу прибора поставить деталь. */
function GroupChoice({
  pick,
  groupsFallback,
  suggestion,
  pending,
  onBack,
  onChoose,
}: {
  pick: DeviceTypePick
  groupsFallback: CompatiblePartGroup[]
  suggestion: { groupId: string; reason: string } | null
  pending: boolean
  onBack: () => void
  onChoose: (group: CompatiblePartGroup) => void
}) {
  // Те же группы, но со счётчиком деталей именно у выбранного прибора.
  const forDevice = useDeviceCompatiblePartGroups(pick.id)
  const groups = forDevice.data ?? groupsFallback

  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">В какую группу добавить?</p>
          <p className="text-[13px] break-words text-muted-foreground">{pick.pathLabel || pick.name}</p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="shrink-0 text-[13px] font-medium text-primary hover:underline"
        >
          Другой прибор
        </button>
      </div>
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {forDevice.isLoading
            ? 'Загрузка групп…'
            : 'Групп пока нет. Создайте их: Настройки › Параметры › Группы запасных частей.'}
        </p>
      ) : (
        <ul className="grid gap-1.5">
          {groups.map((group) => {
            const suggested = suggestion?.groupId === group.id
            return (
              <li key={group.id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onChoose(group)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-left text-sm transition-colors hover:bg-[#F8F9FA] disabled:opacity-50',
                    suggested && 'border-primary bg-[#F8FAFF] hover:bg-[#E7F0FB]',
                  )}
                >
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: group.color }} />
                  <span className="min-w-0 flex-1 font-medium">
                    {group.name}
                    {suggested ? (
                      <span className="ml-2 rounded-md bg-[#E7F0FB] px-1.5 py-0.5 text-[11.5px] font-semibold text-[#174EA6]">
                        подходит, {suggestion.reason}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-[12.5px] text-muted-foreground">
                    {forDevice.data ? `деталей: ${group.partCount}` : ''}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Группа детали у прибора; с правом на изменение — меню «перенести в другую». */
function GroupBadge({
  group,
  groups,
  canUpdate,
  pending,
  onMove,
}: {
  group: CompatiblePartGroup | undefined
  groups: CompatiblePartGroup[]
  canUpdate: boolean
  pending: boolean
  onMove: (group: CompatiblePartGroup) => void
}) {
  const content = (
    <>
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: group?.color ?? '#ADB5BD' }}
        aria-hidden="true"
      />
      <span className="truncate">{group?.name ?? 'Без группы'}</span>
    </>
  )
  const badgeClass =
    'inline-flex h-7 max-w-48 shrink-0 items-center gap-1.5 rounded-lg bg-[#F1F3F5] px-2.5 text-[12.5px] font-medium'

  if (!canUpdate) {
    return <span className={badgeClass}>{content}</span>
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={pending}
          title="Перенести в другую группу"
          className={cn(badgeClass, 'hover:bg-[#E9ECEF] disabled:opacity-50')}
        >
          {content}
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {groups.map((item) => (
          <DropdownMenuItem key={item.id} disabled={item.id === group?.id} onSelect={() => onMove(item)}>
            <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
            {item.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
