import { Search } from 'lucide-react'
import { useState } from 'react'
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
import { invokeEdgeFunction } from '@/lib/supabase/invoke-function'
import { cn } from '@/lib/utils'
import { formatJobTitle } from '@/lib/utils/job-title'

import type { OrgCardDraft } from '../services/customer-org-service'
import { normalizeQuotes } from '@/lib/utils/quotes'

type FoundParty = {
  shortName: string
  fullName: string
  kpp: string
  ogrn: string
  okved: string
  okpo: string
  oktmo: string
  directorName: string
  directorPosition: string
  legalAddress: string
  status: string
}

type FoundBank = { name: string; bik: string; corrAccount: string }

/** Какие поля карточки можно заполнить из DaData и откуда берётся значение. */
const ROWS: { key: keyof OrgCardDraft; label: string; pick: (p?: FoundParty, b?: FoundBank) => string }[] = [
  { key: 'name', label: 'Сокращённое наименование', pick: (p) => p?.shortName ?? '' },
  { key: 'fullName', label: 'Полное наименование', pick: (p) => p?.fullName ?? '' },
  { key: 'kpp', label: 'КПП', pick: (p) => p?.kpp ?? '' },
  { key: 'ogrn', label: 'ОГРН', pick: (p) => p?.ogrn ?? '' },
  { key: 'okved', label: 'ОКВЭД', pick: (p) => p?.okved ?? '' },
  { key: 'okpo', label: 'ОКПО', pick: (p) => p?.okpo ?? '' },
  { key: 'oktmo', label: 'ОКТМО', pick: (p) => p?.oktmo ?? '' },
  { key: 'directorName', label: 'Руководитель', pick: (p) => p?.directorName ?? '' },
  { key: 'directorPosition', label: 'Должность руководителя', pick: (p) => formatJobTitle(p?.directorPosition ?? '') },
  { key: 'legalAddress', label: 'Юридический адрес', pick: (p) => p?.legalAddress ?? '' },
  { key: 'bankName', label: 'Банк (по БИК)', pick: (_p, b) => b?.name ?? '' },
  { key: 'bankCorrAccount', label: 'Корр. счёт (по БИК)', pick: (_p, b) => b?.corrAccount ?? '' },
]

type Row = { key: keyof OrgCardDraft; label: string; before: string; after: string }

/**
 * Кнопка «Заполнить по ИНН» + окно «было → стало» с галочками.
 * Ничего не меняет без «Применить»; применённое попадает в черновик реквизитов (сохранение — как обычно).
 */
export function InnLookupButton({
  draft,
  onApply,
}: {
  draft: OrgCardDraft
  onApply: (patch: Partial<OrgCardDraft>) => void
}) {
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [status, setStatus] = useState('')

  async function lookup() {
    const inn = draft.inn.replace(/\D/g, '')
    if (!inn) {
      toast.error('Сначала введите ИНН.')
      return
    }
    setLoading(true)
    try {
      const data = await invokeEdgeFunction<{ party?: FoundParty; bank?: FoundBank }>(
        'dadata-party',
        { inn, bik: draft.bankBik },
        'Не удалось получить данные по ИНН.',
      )
      const found = ROWS.map((row) => ({
        key: row.key,
        label: row.label,
        before: String(draft[row.key] ?? ''),
        after: normalizeQuotes(row.pick(data.party, data.bank).trim()),
      })).filter((row) => row.after && row.after !== row.before)
      setStatus(data.party?.status ?? '')
      if (found.length === 0) {
        toast.success('Данные в карточке совпадают с ЕГРЮЛ — менять нечего.')
        return
      }
      setRows(found)
      setChecked(new Set(found.map((row) => row.key)))
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  function apply() {
    if (!rows) return
    const patch: Partial<OrgCardDraft> = {}
    for (const row of rows) {
      if (checked.has(row.key)) {
        ;(patch as Record<string, string>)[row.key] = row.after
      }
    }
    onApply(patch)
    setRows(null)
    toast.success('Данные подставлены. Не забудьте «Сохранить».')
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void lookup()}>
        <Search className="size-3.5" aria-hidden="true" />
        {loading ? 'Ищу…' : 'Заполнить по ИНН'}
      </Button>
      <Dialog open={Boolean(rows)} onOpenChange={(open) => !open && setRows(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Данные из ЕГРЮЛ</DialogTitle>
            <DialogDescription>
              Отметьте, что подставить в карточку. Снятые галочки останутся как есть.
              {status && status !== 'ACTIVE' ? (
                <span className="mt-1 block font-medium text-destructive">
                  Внимание: статус организации в ЕГРЮЛ — {status === 'LIQUIDATED' ? 'ликвидирована' : status === 'LIQUIDATING' ? 'ликвидируется' : status === 'BANKRUPT' ? 'банкротство' : status}.
                </span>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-[#E9ECEF]">
            {rows?.map((row) => {
              const on = checked.has(row.key)
              return (
                <label
                  key={row.key}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 border-b border-[#F1F3F5] px-3 py-2.5 text-sm last:border-b-0',
                    on ? 'bg-[#F8FAFF]' : 'hover:bg-[#F8F9FA]',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(event) =>
                      setChecked((current) => {
                        const next = new Set(current)
                        if (event.target.checked) next.add(row.key)
                        else next.delete(row.key)
                        return next
                      })
                    }
                    className="mt-0.5 size-4 shrink-0"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-xs font-semibold text-muted-foreground">{row.label}</span>
                    {row.before ? (
                      <span className="break-words text-[#868E96] line-through">{row.before}</span>
                    ) : null}
                    <span className="break-words font-medium text-[#174EA6]">{row.after}</span>
                  </span>
                </label>
              )
            })}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRows(null)}>
              Отмена
            </Button>
            <Button type="button" disabled={checked.size === 0} onClick={apply}>
              Применить ({checked.size})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
