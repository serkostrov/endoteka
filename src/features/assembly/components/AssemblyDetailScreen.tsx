import { useCallback, useState, type ReactNode } from 'react'
import { ExternalLink, History, Cpu, UserSquare2, X } from 'lucide-react'
import { toast } from 'sonner'

import { EntitySheetLink } from '@/components/shared/EntitySheetLink'
import { ErrorState } from '@/components/shared/ErrorState'
import { IconActionButton } from '@/components/shared/IconActionButton'
import { LoadingState } from '@/components/shared/LoadingState'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  useSheetDirty,
  useSheetExitPresence,
} from '@/components/ui/sheet'
import { deviceSerialLine } from '@/features/devices/classification'
import { useHasPermission } from '@/features/auth'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { useAssembly, useSaveAssemblyParts } from '../hooks/use-assembly'
import { AssemblyPartsDraftProvider, useAssemblyPartsDraft } from '../lib/assembly-parts-draft'
import { getAssembly, type AssemblyDetail } from '../services/assembly-service'
import { AssemblyActivityFeed } from './AssemblyActivityFeed'
import { AssemblyCompletenessBar } from './AssemblyCompletenessBar'
import { AssemblyPartsBlock } from './AssemblyPartsBlock'
import { AssemblyPrintButton } from './AssemblyPrintButton'

export function AssemblyDetailSheet({
  orderId,
  open,
  onOpenChange,
}: {
  orderId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const presence = useSheetExitPresence(open, orderId)
  return (
    <Sheet open={presence.open} onOpenChange={onOpenChange}>
      {presence.id ? <AssemblyDetailSheetContent key={presence.id} orderId={presence.id} /> : null}
    </Sheet>
  )
}

function AssemblyDetailSheetContent({ orderId }: { orderId: string }) {
  const assemblyQuery = useAssembly(orderId)
  const [historyOpen, setHistoryOpen] = useState(false)

  return (
    <SheetContent
      side="right"
      showCloseButton={false}
      className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,80rem)]"
    >
      <SheetHeader className="sr-only">
        <SheetTitle>Сборка заказа</SheetTitle>
        <SheetDescription>Подготовка запасных частей к ремонту.</SheetDescription>
      </SheetHeader>
      {assemblyQuery.isLoading ? (
        <LoadingState label="Загрузка сборки" className="min-h-64" />
      ) : assemblyQuery.error ? (
        <ErrorState description={getErrorMessage(assemblyQuery.error)} />
      ) : !assemblyQuery.data ? (
        <ErrorState description="Сборка не найдена." />
      ) : (
        <AssemblyPartsDraftProvider serverParts={assemblyQuery.data.parts}>
          <AssemblyDetailCard
            assembly={assemblyQuery.data}
            historyOpen={historyOpen}
            onHistoryOpenChange={setHistoryOpen}
          />
        </AssemblyPartsDraftProvider>
      )}
    </SheetContent>
  )
}

function AssemblyDetailCard({
  assembly,
  historyOpen,
  onHistoryOpenChange,
}: {
  assembly: AssemblyDetail
  historyOpen: boolean
  onHistoryOpenChange: (open: boolean) => void
}) {
  const canEdit = useHasPermission(Permission.OrdersEditWork)
  const { parts, dirty, completenessPct, toSavePayload, resetFromServer } = useAssemblyPartsDraft()
  const saveParts = useSaveAssemblyParts(assembly.id)
  const [saving, setSaving] = useState(false)
  const serial = deviceSerialLine(assembly.serialNumber)

  const persist = useCallback(async () => {
    if (!dirty) {
      return
    }
    setSaving(true)
    try {
      await saveParts.mutateAsync(toSavePayload())
      const detail = await getAssembly(assembly.id)
      resetFromServer(detail.parts)
      toast.success('Сборка сохранена')
    } catch (error) {
      toast.error(getErrorMessage(error))
      throw error
    } finally {
      setSaving(false)
    }
  }, [assembly.id, dirty, resetFromServer, saveParts, toSavePayload])

  useSheetDirty(dirty, persist)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        {/* Как в карточке заказа: светлая подложка, содержимое в белой карточке, история справа серая. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#F8F9FA]">
          <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-6">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <h2 className="truncate text-xl font-semibold tracking-tight">Сборка заказа {assembly.number}</h2>
              <AssemblyCompletenessBar pct={completenessPct} className="w-44" />
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <EntitySheetLink
                kind="order"
                id={assembly.id}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#CED4DA] bg-card px-3 text-sm font-medium text-foreground hover:bg-[#F1F3F5]"
              >
                Открыть заказ
                <ExternalLink className="size-3.5 text-muted-foreground" />
              </EntitySheetLink>
              <AssemblyPrintButton
                assembly={{
                  ...assembly,
                  completenessPct,
                  parts: parts.map((part) => ({
                    id: part.serverId ?? part.key,
                    name: part.name,
                    qtyRequired: part.qtyRequired,
                    qtyCollected: part.qtyCollected,
                    comment: part.comment,
                    sortOrder: part.sortOrder,
                    createdAt: '',
                    updatedAt: '',
                  })),
                }}
              />
              <IconActionButton className="lg:hidden" label="История" onClick={() => onHistoryOpenChange(true)}>
                <History className="size-4" />
              </IconActionButton>
              <SheetClose asChild>
                <IconActionButton label="Закрыть">
                  <X className="size-4" />
                </IconActionButton>
              </SheetClose>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-6">
            <div className="flex flex-col gap-5 rounded-[14px] bg-card px-4 py-4 shadow-[0_1px_3px_rgba(33,37,41,.08),0_0_0_1px_#E9ECEF] sm:px-5">
              <div className="grid divide-y divide-[#DEE2E6] border-y border-[#DEE2E6] md:grid-cols-2 md:divide-x md:divide-y-0">
                <InfoCell icon={<Cpu className="size-3.5" aria-hidden="true" />} title="Прибор">
                  <p className="truncate text-sm font-semibold">{assembly.deviceLabel || '—'}</p>
                  {serial ? <p className="truncate text-xs text-muted-foreground">{serial}</p> : null}
                </InfoCell>
                <InfoCell icon={<UserSquare2 className="size-3.5" aria-hidden="true" />} title="Клиент">
                  <p className="truncate text-sm font-semibold">{assembly.customerName || '—'}</p>
                </InfoCell>
              </div>

              <section className="flex flex-col gap-1">
                <p className="text-[11.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                  Заключение
                </p>
                <p className={cn('text-sm whitespace-pre-wrap', !assembly.conclusion && 'text-muted-foreground')}>
                  {assembly.conclusion || 'Заключение диагностики не заполнено.'}
                </p>
              </section>

              <AssemblyPartsBlock orderId={assembly.id} />
            </div>
          </div>
        </div>

        <aside className="hidden w-96 shrink-0 border-l bg-background lg:flex lg:flex-col xl:w-[440px]">
          <AssemblyActivityFeed orderId={assembly.id} orderNumber={assembly.number} />
        </aside>
      </div>

      {canEdit && (dirty || saving) ? (
        <footer className="flex items-center justify-between gap-3 border-t bg-[#F8F9FA] px-4 py-3 sm:px-6">
          <Button
            type="button"
            disabled={saving || !dirty}
            onClick={() => {
              void persist().catch(() => undefined)
            }}
          >
            {saving ? 'Сохранение…' : 'Сохранить'}
          </Button>
          <p className="text-xs text-muted-foreground">Есть несохранённые изменения</p>
        </footer>
      ) : null}

      {historyOpen ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-background lg:hidden">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <p className="text-sm font-medium">История сборки</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => onHistoryOpenChange(false)}>
              Закрыть
            </Button>
          </div>
          <div className="min-h-0 flex-1">
            <AssemblyActivityFeed
              orderId={assembly.id}
              orderNumber={assembly.number}
              hideHeader
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}

function InfoCell({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[11.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
        <span className="shrink-0 text-[#6C757D]">{icon}</span>
        {title}
      </p>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
