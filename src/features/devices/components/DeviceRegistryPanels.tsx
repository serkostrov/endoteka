import { ChevronDown, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'

import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { LoadingState } from '@/components/shared/LoadingState'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/utils/date'

import { useDeviceRegistryPage, useDeviceRegistryTree } from '../hooks/use-devices'
import type { Device, DeviceRegistryWarrantyFilter } from '../services/devices-service'
import { WarrantyBadge } from './WarrantyBadge'

const PAGE_SIZE = 25

type Selection = { groupKey: string | null; brandKey: string | null; modelKey: string | null }

const ALL: Selection = { groupKey: null, brandKey: null, modelKey: null }

const warrantyOptions: { id: DeviceRegistryWarrantyFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'active', label: 'На гарантии' },
  { id: 'none', label: 'Без гарантии' },
]

function devicesWord(n: number) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'прибор'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'прибора'
  return 'приборов'
}

/** Реестр приборов: слева дерево «группа → бренд», справа таблица. Поиск — сразу по всем приборам. */
export function DeviceRegistryPanels({
  search,
  onOpenDevice,
}: {
  search: string
  onOpenDevice: (id: string) => void
}) {
  const searching = Boolean(search.trim())
  const treeQuery = useDeviceRegistryTree(search)
  const [selection, setSelection] = useState<Selection>(ALL)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [warranty, setWarranty] = useState<DeviceRegistryWarrantyFilter>('all')
  const [page, setPage] = useState(1)

  // Новый поиск — снова по всем приборам; дерево покажет, где нашлось.
  const [lastSearch, setLastSearch] = useState(search)
  if (lastSearch !== search) {
    setLastSearch(search)
    setSelection(ALL)
    setExpanded({})
    setPage(1)
  }

  const pageQuery = useDeviceRegistryPage({
    search,
    groupKey: selection.groupKey,
    brandKey: selection.brandKey,
    modelKey: selection.modelKey,
    warranty,
    page,
    pageSize: PAGE_SIZE,
  })

  const groups = useMemo(() => treeQuery.data?.groups ?? [], [treeQuery.data])
  const total = treeQuery.data?.total ?? 0
  const selectedGroup = groups.find((group) => group.key === selection.groupKey)
  const selectedBrand = selectedGroup?.brands.find((brand) => brand.key === selection.brandKey)
  const selectedModel = selectedBrand?.models.find((model) => model.key === selection.modelKey)

  function select(next: Selection) {
    setSelection(next)
    setPage(1)
  }

  if (treeQuery.isLoading) {
    return <LoadingState label="Загрузка приборов" className="min-h-40" />
  }
  if (treeQuery.error) {
    return <ErrorState description={getErrorMessage(treeQuery.error)} />
  }

  const title =
    selectedModel?.name ?? selectedBrand?.name ?? selectedGroup?.name ?? (searching ? 'Результаты поиска' : 'Все приборы')
  const crumbs = selectedModel
    ? `Приборы › ${selectedGroup?.name} › ${selectedBrand?.name}`
    : selectedBrand
      ? `Приборы › ${selectedGroup?.name}`
      : selectedGroup
        ? 'Приборы'
        : null
  const shownCount = pageQuery.data?.total ?? 0
  const pages = Math.max(1, Math.ceil(shownCount / PAGE_SIZE))
  const showGroupColumn = !selectedBrand

  return (
    <div className="flex flex-wrap items-start gap-4">
      <aside
        className="flex w-full flex-col gap-0.5 rounded-xl bg-card p-2.5 shadow-[0_1px_3px_rgba(33,37,41,.08)] md:w-[22rem] md:shrink-0"
        aria-label="Группы и бренды"
      >
        <span className="px-2.5 pt-1 pb-2 text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
          {searching ? 'Где найдено' : 'Группы и бренды'}
        </span>
        <TreeButton
          label={searching ? 'Все найденные' : 'Все приборы'}
          count={total}
          active={!selection.groupKey}
          highlight={searching}
          onClick={() => select(ALL)}
        />
        {groups.length === 0 ? (
          <p className="px-2.5 py-2 text-sm text-muted-foreground">Ничего не найдено</p>
        ) : null}
        {groups.map((group) => {
          const open = expanded[group.key] ?? (searching || selection.groupKey === group.key)
          return (
            <div key={group.key} className="flex flex-col gap-0.5">
              <TreeButton
                label={group.name}
                count={group.count}
                bold
                chevron={open ? 'down' : 'right'}
                active={selection.groupKey === group.key && !selection.brandKey}
                highlight={searching}
                onClick={() => {
                  select({ groupKey: group.key, brandKey: null, modelKey: null })
                  setExpanded((current) => ({ ...current, [group.key]: true }))
                }}
                onChevron={() => setExpanded((current) => ({ ...current, [group.key]: !open }))}
              />
              {open
                ? group.brands.map((brand) => {
                    const brandSelected = selection.groupKey === group.key && selection.brandKey === brand.key
                    // Модели видны у выбранного бренда, а при поиске — у всех брендов, где нашлось.
                    const showModels = brandSelected || searching
                    return (
                      <div key={brand.key} className="flex flex-col gap-0.5">
                        <TreeButton
                          label={brand.name}
                          count={brand.count}
                          level={1}
                          chevron={showModels ? 'down' : 'right'}
                          active={brandSelected && !selection.modelKey}
                          highlight={searching}
                          onClick={() => select({ groupKey: group.key, brandKey: brand.key, modelKey: null })}
                          onChevron={() =>
                            brandSelected
                              ? select({ groupKey: group.key, brandKey: null, modelKey: null })
                              : select({ groupKey: group.key, brandKey: brand.key, modelKey: null })
                          }
                        />
                        {showModels
                          ? brand.models.map((model) => (
                              <TreeButton
                                key={model.key}
                                label={model.name}
                                count={model.count}
                                level={2}
                                active={brandSelected && selection.modelKey === model.key}
                                highlight={searching}
                                onClick={() =>
                                  select({ groupKey: group.key, brandKey: brand.key, modelKey: model.key })
                                }
                              />
                            ))
                          : null}
                      </div>
                    )
                  })
                : null}
            </div>
          )
        })}
      </aside>

      <section className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {crumbs ? <p className="text-[13px] text-muted-foreground">{crumbs}</p> : null}
            <h2 className="text-xl font-bold">
              {title}{' '}
              <span className="font-medium text-muted-foreground">
                · {shownCount} {devicesWord(shownCount)}
              </span>
            </h2>
          </div>
          <div className="flex gap-1 rounded-[10px] bg-[#E2E5E9] p-[3px]" role="group" aria-label="Гарантия">
            {warrantyOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={warranty === option.id}
                onClick={() => {
                  setWarranty(option.id)
                  setPage(1)
                }}
                className={cn(
                  'h-8 rounded-lg px-3 text-[13px] font-medium text-[#495057]',
                  warranty === option.id && 'bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,.08)]',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl bg-card shadow-[0_1px_3px_rgba(33,37,41,.08)]">
          {pageQuery.error ? (
            <ErrorState description={getErrorMessage(pageQuery.error)} />
          ) : pageQuery.isLoading ? (
            <LoadingState label="Загрузка приборов" className="min-h-40" />
          ) : (pageQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              title="Приборы не найдены"
              description="Измените запрос или фильтр гарантии."
              className="border-0 py-12"
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="bg-[#F8F9FA] text-left text-xs font-semibold text-[#495057]">
                    <th scope="col" className="border-b border-[#DEE2E6] px-3.5 py-2.5">Серийный номер</th>
                    <th scope="col" className="border-b border-[#DEE2E6] px-3.5 py-2.5">Модель / модификация</th>
                    {showGroupColumn ? (
                      <th scope="col" className="border-b border-[#DEE2E6] px-3.5 py-2.5">Группа · бренд</th>
                    ) : null}
                    <th scope="col" className="border-b border-[#DEE2E6] px-3.5 py-2.5">Гарантия</th>
                    <th scope="col" className="border-b border-[#DEE2E6] px-3.5 py-2.5 text-right">Обновлён</th>
                  </tr>
                </thead>
                <tbody>
                  {pageQuery.data?.items.map((device) => (
                    <DeviceTableRow
                      key={device.id}
                      device={device}
                      showGroup={showGroupColumn}
                      onOpen={() => onOpenDevice(device.id)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {shownCount > PAGE_SIZE ? (
            <div className="flex items-center justify-between border-t border-[#E9ECEF] px-4 py-2.5 text-[13px] text-muted-foreground">
              <span className="tabular-nums">
                {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, shownCount)} из {shownCount}
              </span>
              <span className="flex gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                  className="h-8 rounded-lg border border-[#DEE2E6] bg-card px-3 font-medium text-foreground disabled:opacity-40"
                >
                  Назад
                </button>
                <button
                  type="button"
                  disabled={page >= pages}
                  onClick={() => setPage((value) => value + 1)}
                  className="h-8 rounded-lg border border-[#DEE2E6] bg-card px-3 font-medium text-foreground disabled:opacity-40"
                >
                  Далее
                </button>
              </span>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  )
}

function TreeButton({
  label,
  count,
  active,
  highlight,
  bold,
  level = 0,
  chevron,
  onClick,
  onChevron,
}: {
  label: string
  count: number
  active: boolean
  highlight?: boolean
  bold?: boolean
  /** 0 — группа, 1 — бренд, 2 — модель. */
  level?: 0 | 1 | 2
  chevron?: 'down' | 'right'
  onClick: () => void
  onChevron?: () => void
}) {
  const Chevron = chevron === 'down' ? ChevronDown : ChevronRight
  return (
    <div
      className={cn(
        'flex h-[34px] items-center rounded-lg text-sm',
        level === 1 && 'ml-5',
        level === 2 && 'ml-10 h-[30px] text-[13px]',
        active ? 'bg-[#E7F0FB] text-[#174EA6] shadow-[inset_0_0_0_1px_#BCD3F0]' : 'text-[#343A40] hover:bg-[#F1F3F5]',
      )}
    >
      {chevron ? (
        <button
          type="button"
          aria-label={chevron === 'down' ? `Свернуть «${label}»` : `Развернуть «${label}»`}
          onClick={onChevron}
          className="flex h-full w-7 shrink-0 items-center justify-center text-muted-foreground"
        >
          <Chevron className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? 'true' : undefined}
        className={cn(
          'flex h-full min-w-0 flex-1 items-center gap-2 pr-2.5 text-left',
          !chevron && 'pl-2.5',
          bold ? 'font-bold' : 'font-medium',
        )}
      >
        <span className="truncate">{label}</span>
        <span
          className={cn(
            'ml-auto shrink-0 text-xs tabular-nums',
            highlight
              ? 'rounded-full bg-[#1C64D8] px-1.5 py-px font-semibold text-white'
              : active
                ? 'text-[#174EA6]'
                : 'text-muted-foreground',
          )}
        >
          {count}
        </span>
      </button>
    </div>
  )
}

function DeviceTableRow({
  device,
  showGroup,
  onOpen,
}: {
  device: Device
  showGroup: boolean
  onOpen: () => void
}) {
  const model = [device.modelName, device.modificationName].map((value) => value.trim()).filter(Boolean)
  return (
    <tr className="cursor-pointer hover:bg-[#F8FAFF]" onClick={onOpen}>
      <td className="border-b border-[#EDEFF2] px-3.5 py-2.5">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onOpen()
          }}
          className="font-semibold text-foreground hover:text-primary hover:underline"
        >
          {device.serialNumber.trim() || 'Без серийного номера'}
        </button>
      </td>
      <td className="border-b border-[#EDEFF2] px-3.5 py-2.5">
        {model[0] || '—'}
        {model[1] ? <span className="text-muted-foreground"> · {model[1]}</span> : null}
      </td>
      {showGroup ? (
        <td className="border-b border-[#EDEFF2] px-3.5 py-2.5 text-[13px] text-muted-foreground">
          {[device.groupName, device.brandName].filter((value) => value.trim()).join(' · ') || '—'}
        </td>
      ) : null}
      <td className="border-b border-[#EDEFF2] px-3.5 py-2.5 text-[13px]">
        <WarrantyBadge warranty={device.warranty} />
      </td>
      <td className="border-b border-[#EDEFF2] px-3.5 py-2.5 text-right text-[13px] text-muted-foreground tabular-nums">
        {formatDate(device.updatedAt)}
      </td>
    </tr>
  )
}
