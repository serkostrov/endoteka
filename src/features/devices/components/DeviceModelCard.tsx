import { toast } from 'sonner'

import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { LoadingState } from '@/components/shared/LoadingState'
import { useHasPermission } from '@/features/auth'
import { useDynamicFieldValues } from '@/features/dynamic-fields/hooks/use-fields'
import {
  useReferenceItemsBySetCode,
  useReferenceSets,
  useUpsertReferenceItem,
} from '@/features/references/hooks/use-references'
import { FieldEntity } from '@/lib/constants/fields'
import { Permission } from '@/lib/constants/permissions'
import { ReferenceSetCode } from '@/lib/constants/references'
import { getErrorMessage } from '@/lib/errors'

import { isFlexibleEndoscopeGroup } from '../classification'
import { useDeviceCompatibleParts } from '../hooks/use-compatible-parts'
import { useReferenceItemPhotos } from '../hooks/use-reference-item-photos'
import { buildClassificationPath } from './DeviceTypesBrowser'
import { EndoscopeModelCard, isFilled, type ModelDataDraft } from './EndoscopeModelCard'

/**
 * Карточка модели внутри карточки прибора из реестра (17.12.2026): тот же вид, что в «Видах».
 * Если у прибора указана модификация, показывается она; чего у неё нет (фото, характеристики,
 * запасные части) — берётся у модели, поэтому у всех серийных номеров данные одинаковые.
 */
export function DeviceModelCard({
  modelId,
  modificationId,
}: {
  modelId: string | null
  modificationId: string | null
}) {
  const canUpdate = useHasPermission(Permission.DevicesEditModels)
  const column = modificationId ? 'modification' : 'model'
  const setCode = modificationId ? ReferenceSetCode.DeviceModifications : ReferenceSetCode.DeviceModels
  const setsQuery = useReferenceSets()
  const groupsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceGroups)
  const brandsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceBrands)
  const modelsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceModels)
  const modsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceModifications)
  const setId = setsQuery.data?.find((set) => set.code === setCode)?.id ?? ''
  const save = useUpsertReferenceItem(setId)
  const modPhotos = useReferenceItemPhotos(modificationId ?? undefined)
  const modValues = useDynamicFieldValues(FieldEntity.Devices, modificationId ?? undefined)
  const modParts = useDeviceCompatibleParts(modificationId)

  const queries = [setsQuery, groupsQuery, brandsQuery, modelsQuery, modsQuery]
  const error = queries.find((query) => query.error)?.error
  if (error) {
    return <ErrorState description={getErrorMessage(error)} />
  }
  if (queries.some((query) => query.isLoading) || modValues.isLoading || modParts.isLoading) {
    return <LoadingState label="Загрузка модели" className="min-h-40" />
  }

  const groups = groupsQuery.data ?? []
  const brands = brandsQuery.data ?? []
  const models = modelsQuery.data ?? []
  const items = modificationId ? (modsQuery.data ?? []) : models
  const item = items.find((row) => row.id === (modificationId ?? modelId))

  if (!item || !setId) {
    return (
      <EmptyState
        title="Модель не указана"
        description="Нажмите карандаш сверху и выберите модель: здесь появятся фото, характеристики и запасные части."
      />
    )
  }

  const path = buildClassificationPath(column, item, groups, brands, models)
  const groupName = path.find((step) => step.label === 'Группа')?.value ?? ''
  const parents = modificationId ? models : brands
  // Переносить модель можно внутри своей группы, модификацию — внутри своего бренда.
  const grandParentId = parents.find((row) => row.id === item.parentId)?.parentId
  const parentOptions = parents.filter(
    (row) => row.id === item.parentId || (row.isActive && Boolean(grandParentId) && row.parentId === grandParentId),
  )
  const parentLabel = modificationId ? 'Модель' : 'Бренд'
  // Чего нет у модификации — показываем от модели (и правим тоже у модели).
  const fallbackId = modificationId ? (item.parentId ?? modelId) : null
  const photosItemId = fallbackId && modPhotos.data?.length === 0 ? fallbackId : item.id
  const fieldsItemId = fallbackId && !Object.values(modValues.data ?? {}).some(isFilled) ? fallbackId : item.id
  const partsItemId = fallbackId && modParts.data?.length === 0 ? fallbackId : item.id

  async function saveModelData(draft: ModelDataDraft) {
    if (!item) return false
    const name = draft.name.trim()
    if (!name) {
      toast.error('Укажите название')
      return false
    }
    if (!draft.parentId) {
      toast.error(`Выберите ${parentLabel.toLowerCase()}`)
      return false
    }
    const taken = items.some(
      (row) =>
        row.id !== item.id &&
        row.parentId === draft.parentId &&
        row.name.trim().toLowerCase() === name.toLowerCase(),
    )
    if (taken) {
      toast.error('Запись с таким названием уже есть на этом уровне.')
      return false
    }
    try {
      await save.mutateAsync({
        id: item.id,
        setId,
        code: item.code,
        name,
        description: draft.description.trim(),
        parentId: draft.parentId,
      })
      toast.success('Сохранено')
      return true
    } catch (saveError) {
      toast.error(getErrorMessage(saveError))
      return false
    }
  }

  return (
    <EndoscopeModelCard
      key={item.id}
      item={item}
      path={path}
      parentLabel={parentLabel}
      parentOptions={parentOptions}
      canUpdate={canUpdate}
      saving={save.isPending}
      onSave={saveModelData}
      hideEmptyFields={!isFlexibleEndoscopeGroup(groupName)}
      photosItemId={photosItemId}
      fieldsItemId={fieldsItemId}
      partsItemId={partsItemId}
      sharedNote="Изменения увидят все приборы этой модели."
    />
  )
}
