import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { useSheetDirty } from '@/components/ui/sheet'
import { useOrderLineCosts } from '@/features/services/hooks/use-line-costs'
import { getErrorMessage } from '@/lib/errors'

import { useOrderRecommended, useRecommendedMutations } from '../hooks/use-recommended'
import type { RecommendedLine, RecommendedLineInput } from '../services/recommended-service'
import { useRegisterOrderCardSave } from './order-card-save-context'

/** Позиция на экране; saved = false — добавлена, но ещё не сохранена. */
export type RecommendedDraftLine = RecommendedLine & { saved: boolean }

/** name, description и unitCost — только у позиций «только для заказа». */
type LinePatch = { quantity?: number; unitPrice?: number; unitCost?: number; name?: string; description?: string }

type Draft = {
  added: RecommendedDraftLine[]
  patches: Record<string, LinePatch>
  removed: string[]
  approved: boolean | null
}

const EMPTY_DRAFT: Draft = { added: [], patches: {}, removed: [], approved: null }

type RecommendedDraftValue = {
  loaded: boolean
  lines: RecommendedDraftLine[]
  approved: boolean
  /** Клиентское согласование уже сохранено: только тогда можно списывать со склада. */
  approvedSaved: boolean
  dirty: boolean
  saving: boolean
  sum: number
  /** Сколько добавляется к сумме заказа: 0, пока галочки нет. */
  added: number
  /** Возвращает id новой строки. */
  addLine: (input: RecommendedLineInput & { name: string; code?: string; unitName?: string; stockQuantity?: number }) => string
  updateLine: (id: string, patch: LinePatch) => void
  removeLine: (id: string) => void
  setApproved: (approved: boolean) => void
}

const RecommendedDraftContext = createContext<RecommendedDraftValue | null>(null)

/**
 * Черновик рекомендованного ремонта: правки копятся на экране и уходят одним сохранением
 * по кнопке «Сохранить» карточки заказа — в истории тогда одна запись.
 */
export function RecommendedDraftProvider({ orderId, children }: { orderId: string; children: ReactNode }) {
  const { data } = useOrderRecommended(orderId)
  const { save } = useRecommendedMutations(orderId)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)

  // Правки накладываем на свежие данные сервера: чужие изменения при этом видны сразу.
  const { canSee: canSeeCosts, costs } = useOrderLineCosts(orderId)
  const serverLines = useMemo(
    () => (data?.lines ?? []).map((line) => ({ ...line, unitCost: costs[line.id] ?? 0 })),
    [costs, data],
  )
  const approvedSaved = data?.approved ?? false
  const approved = draft.approved ?? approvedSaved
  const lines = useMemo<RecommendedDraftLine[]>(
    () => [
      ...serverLines
        .filter((line) => !draft.removed.includes(line.id))
        .map((line) => ({ ...line, ...draft.patches[line.id], saved: true })),
      ...draft.added,
    ],
    [draft, serverLines],
  )
  const sum = lines.reduce((total, line) => total + line.quantity * line.unitPrice, 0)

  const changes = useMemo(() => {
    const known = new Set(serverLines.map((line) => line.id))
    return {
      added: draft.added.map((line) => ({
        kind: line.kind,
        itemId: line.itemId ?? undefined,
        templateId: line.templateId ?? undefined,
        name: line.name,
        description: line.description,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        unitCost: canSeeCosts ? line.unitCost : undefined,
      })),
      updated: serverLines.flatMap((line) => {
        const patch = draft.patches[line.id]
        if (!patch || draft.removed.includes(line.id)) return []
        const quantity = patch.quantity !== undefined && patch.quantity !== line.quantity ? patch.quantity : undefined
        const unitPrice = patch.unitPrice !== undefined && patch.unitPrice !== line.unitPrice ? patch.unitPrice : undefined
        const unitCost =
          canSeeCosts && patch.unitCost !== undefined && patch.unitCost !== line.unitCost ? patch.unitCost : undefined
        const name = patch.name !== undefined && patch.name.trim() !== line.name ? patch.name.trim() : undefined
        const description =
          patch.description !== undefined && patch.description.trim() !== line.description
            ? patch.description.trim()
            : undefined
        const unchanged = [quantity, unitPrice, unitCost, name, description].every((value) => value === undefined)
        return unchanged ? [] : [{ id: line.id, quantity, unitPrice, unitCost, name, description }]
      }),
      removed: draft.removed.filter((id) => known.has(id)),
      approved: draft.approved !== null && draft.approved !== approvedSaved ? draft.approved : null,
    }
  }, [approvedSaved, canSeeCosts, draft, serverLines])
  const dirty =
    changes.added.length > 0 || changes.updated.length > 0 || changes.removed.length > 0 || changes.approved !== null

  const addLine = useCallback<RecommendedDraftValue['addLine']>((input) => {
    const id = `local:${crypto.randomUUID()}`
    setDraft((current) => {
      const same = current.added.find(
        (line) =>
          (input.itemId && line.itemId === input.itemId) || (input.templateId && line.templateId === input.templateId),
      )
      if (same) {
        return {
          ...current,
          added: current.added.map((line) =>
            line.id === same.id ? { ...line, quantity: line.quantity + input.quantity } : line,
          ),
        }
      }
      return {
        ...current,
        added: [
          ...current.added,
          {
            id,
            kind: input.kind,
            itemId: input.itemId ?? null,
            templateId: input.templateId ?? null,
            name: input.name.trim(),
            code: input.code ?? '',
            description: input.description ?? '',
            quantity: input.quantity,
            unitPrice: input.unitPrice,
            unitCost: input.unitCost ?? 0,
            unitName: input.unitName || 'шт',
            writtenOff: false,
            stockQuantity: input.stockQuantity ?? null,
            saved: false,
          },
        ],
      }
    })
    return id
  }, [])

  const updateLine = useCallback((id: string, patch: LinePatch) => {
    setDraft((current) =>
      current.added.some((line) => line.id === id)
        ? { ...current, added: current.added.map((line) => (line.id === id ? { ...line, ...patch } : line)) }
        : { ...current, patches: { ...current.patches, [id]: { ...current.patches[id], ...patch } } },
    )
  }, [])

  const removeLine = useCallback((id: string) => {
    setDraft((current) =>
      current.added.some((line) => line.id === id)
        ? { ...current, added: current.added.filter((line) => line.id !== id) }
        : { ...current, removed: [...current.removed, id] },
    )
  }, [])

  const setApproved = useCallback((next: boolean) => setDraft((current) => ({ ...current, approved: next })), [])

  async function persist() {
    if (!dirty) return
    try {
      // Убрали все позиции — отмечать согласованным нечего.
      await save.mutateAsync(lines.length === 0 && changes.approved ? { ...changes, approved: null } : changes)
      setDraft(EMPTY_DRAFT)
      toast.success('Рекомендованный ремонт сохранён')
    } catch (error) {
      toast.error(getErrorMessage(error))
      throw error
    }
  }

  useSheetDirty(dirty, dirty ? persist : undefined)
  useRegisterOrderCardSave('recommended', {
    dirty,
    saving: save.isPending,
    // Ошибка уже показана; черновик остаётся на экране.
    save: () => persist().catch(() => undefined),
  })

  const value: RecommendedDraftValue = {
    loaded: Boolean(data),
    lines,
    approved,
    approvedSaved,
    dirty,
    saving: save.isPending,
    sum,
    added: approved ? sum : 0,
    addLine,
    updateLine,
    removeLine,
    setApproved,
  }
  return <RecommendedDraftContext.Provider value={value}>{children}</RecommendedDraftContext.Provider>
}

/** Есть ли несохранённые правки рекомендованного ремонта; вне карточки заказа — всегда нет. */
export function useRecommendedUnsaved() {
  return useContext(RecommendedDraftContext)?.dirty ?? false
}

export function useRecommendedDraft() {
  const value = useContext(RecommendedDraftContext)
  if (!value) {
    throw new Error('useRecommendedDraft must be used within RecommendedDraftProvider')
  }
  return value
}
