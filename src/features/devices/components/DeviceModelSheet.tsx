import { useState } from 'react'

import { EmptyState } from '@/components/shared/EmptyState'
import { KeepAliveTab } from '@/components/shared/KeepAliveTab'
import { LoadingState } from '@/components/shared/LoadingState'
import { PageTabs } from '@/components/shared/PageTabs'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, useSheetExitPresence } from '@/components/ui/sheet'
import { useReferenceItemsBySetCode } from '@/features/references/hooks/use-references'
import { ReferenceSetCode } from '@/lib/constants/references'

import { useDeviceDocs } from '../hooks/use-device-docs'
import { DeviceDocsPanel } from './DeviceDocsPanel'
import { DeviceModelCard } from './DeviceModelCard'
import { buildClassificationPath } from './DeviceTypesBrowser'

/** Модель поверх текущего экрана (например, из задачи): сразу открыта техническая документация. */
export function DeviceModelSheet({
  modelId,
  open,
  onOpenChange,
}: {
  modelId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const presence = useSheetExitPresence(open, modelId)
  return (
    <Sheet open={presence.open} onOpenChange={onOpenChange}>
      {presence.id ? <ModelSheetContent key={presence.id} modelId={presence.id} /> : null}
    </Sheet>
  )
}

function ModelSheetContent({ modelId }: { modelId: string }) {
  const [tab, setTab] = useState<'card' | 'docs'>('docs')
  const groupsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceGroups)
  const brandsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceBrands)
  const modelsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceModels)
  const docsQuery = useDeviceDocs('model', modelId)
  const models = modelsQuery.data ?? []
  const model = models.find((row) => row.id === modelId)
  const kind = model
    ? buildClassificationPath('model', model, groupsQuery.data ?? [], brandsQuery.data ?? [], models)
        .slice(0, -1)
        .map((step) => step.value)
        .join(' ')
    : ''

  return (
    <SheetContent
      side="right"
      className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[min(96vw,76rem)]"
      onOpenAutoFocus={(event) => event.preventDefault()}
    >
      <SheetHeader className="sr-only">
        <SheetTitle>{model?.name ?? 'Модель'}</SheetTitle>
        <SheetDescription>Карточка модели и её техническая документация.</SheetDescription>
      </SheetHeader>
      <div className="flex flex-1 flex-col gap-4 p-5 pr-14">
        {modelsQuery.isLoading ? (
          <LoadingState label="Загрузка модели" className="min-h-40" />
        ) : !model ? (
          <EmptyState title="Модель не найдена" description="Возможно, её удалили из справочника или у вас нет доступа." />
        ) : (
          <>
            <div>
              <h2 className="text-[22px] leading-snug font-semibold tracking-tight">{model.name}</h2>
              <p className="text-[13.5px] text-[#495057]">{kind}</p>
            </div>
            <PageTabs
              aria-label="Разделы карточки модели"
              value={tab}
              onChange={setTab}
              items={[
                { id: 'card', label: 'Карточка прибора' },
                { id: 'docs', label: 'Техническая документация', count: docsQuery.data?.files.length },
              ]}
            />
            <KeepAliveTab active={tab === 'card'}>
              <DeviceModelCard modelId={model.id} modificationId={null} />
            </KeepAliveTab>
            <KeepAliveTab active={tab === 'docs'}>
              <DeviceDocsPanel itemId={model.id} name={model.name} active={tab === 'docs'} />
            </KeepAliveTab>
          </>
        )}
      </div>
    </SheetContent>
  )
}
