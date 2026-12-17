import { useState } from 'react'
import { toast } from 'sonner'

import { EntitySheetLink } from '@/components/shared/EntitySheetLink'
import { SectionCard } from '@/components/shared/SectionCard'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useSheetDirty } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { CUSTOMER_SEARCH_DEBOUNCE_MS, CustomerKind } from '@/lib/constants/customers'
import { AppError, getErrorMessage } from '@/lib/errors'

import { useCustomerOrg, useCustomerOrgMutations } from '../hooks/use-customer-org'
import { useCustomerInnMatches } from '../hooks/use-customers'
import { customerFormSchema } from '../schemas'
import {
  emptyOrgDetails,
  type ContactPhone,
  type CustomerOrgDetails,
  type PersonCardDraft,
} from '../services/customer-org-service'
import type { Customer } from '../services/customers-service'
import { Field, Group, KindSwitch, PhonesEditor, Row, Rows } from './CustomerOrgSections'
import { normalizeQuotes } from '@/lib/utils/quotes'

/** Под ФИО в шапке: «Врач, ООО «…»; Консультант, АО «…»». */
export function PersonWorkLine({ customerId }: { customerId: string }) {
  const links = useCustomerOrg(customerId).data?.links ?? []
  if (links.length === 0) return null
  return (
    <p className="flex flex-wrap gap-x-1.5 text-[13px] text-[#495057]">
      {links.map((link, index) => (
        <span key={link.otherId}>
          {link.role ? `${link.role}, ` : ''}
          <EntitySheetLink kind="customer" id={link.otherId}>
            {link.otherName}
          </EntitySheetLink>
          {index < links.length - 1 ? ';' : ''}
        </span>
      ))}
    </p>
  )
}

/**
 * Телефоны человека. Первый номер хранится в customers.phone (его могли поменять в другом месте),
 * тип, добавочный и остальные номера — в customer_org_details.phones.
 */
function personPhones(customer: Customer, details: CustomerOrgDetails): ContactPhone[] {
  const [first, ...rest] = details.phones
  const main: ContactPhone =
    first && first.number === customer.phone ? first : { type: 'mobile', number: customer.phone, ext: '' }
  return [main, ...rest].filter((phone) => phone.number)
}

/** Блок «Данные и адреса» физлица: просмотр и правка по кнопке «Изменить», как у организации. */
export function PersonDetailsSection({ customer, canEdit }: { customer: Customer; canEdit: boolean }) {
  const orgQuery = useCustomerOrg(customer.id)
  const mutations = useCustomerOrgMutations(customer.id)
  const [draft, setDraft] = useState<PersonCardDraft | null>(null)
  const [draftKind, setDraftKind] = useState<string>(customer.kind)
  const details = orgQuery.data?.details ?? emptyOrgDetails
  const current: PersonCardDraft = {
    name: customer.name,
    phones: personPhones(customer, details),
    email: customer.email,
    contactName: customer.contactName,
    city: customer.city,
    actualAddress: details.actualAddress,
    postalAddress: details.postalAddress,
    postalSameAsActual: details.postalSameAsActual,
    inn: customer.inn,
    ogrn: customer.ogrn,
    bankName: details.bankName,
    bankBik: details.bankBik,
    bankAccount: details.bankAccount,
    bankCorrAccount: details.bankCorrAccount,
    notes: customer.notes,
  }
  const [initialDraft, setInitialDraft] = useState('')
  const innTerm = useDebouncedValue(draft?.inn.trim() ?? '', CUSTOMER_SEARCH_DEBOUNCE_MS)
  const innMatches = useCustomerInnMatches(innTerm, customer.id).data ?? []

  function set<K extends keyof PersonCardDraft>(key: K, value: PersonCardDraft[K]) {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev))
  }

  function startEditing() {
    const next = {
      ...current,
      phones: current.phones.length ? current.phones : [{ type: 'mobile' as const, number: '', ext: '' }],
    }
    setDraftKind(customer.kind)
    setInitialDraft(JSON.stringify(next))
    setDraft(next)
  }

  async function persist() {
    if (!draft) return
    const checked = customerFormSchema.safeParse({
      kind: CustomerKind.Individual,
      name: draft.name,
      contactName: draft.contactName,
      phone: '',
      email: draft.email,
      city: draft.city,
      inn: draft.inn,
      kpp: '',
      ogrn: draft.ogrn,
      notes: draft.notes,
    })
    if (!checked.success) {
      throw new AppError('VALIDATION', checked.error.issues[0]?.message ?? 'Проверьте заполнение полей.')
    }
    await mutations.savePerson.mutateAsync(draft)
    if (draftKind !== customer.kind) {
      await mutations.setKind.mutateAsync(draftKind)
    }
    setDraft(null)
    toast.success('Данные сохранены')
  }

  async function save() {
    try {
      await persist()
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  const dirty = draft !== null && (draftKind !== customer.kind || JSON.stringify(draft) !== initialDraft)
  useSheetDirty(dirty, async () => {
    try {
      await persist()
    } catch (error) {
      toast.error(getErrorMessage(error))
      throw error
    }
  })

  const saving = mutations.savePerson.isPending || mutations.setKind.isPending

  return (
    <SectionCard
      title="Данные и адреса"
      actions={
        canEdit && !draft ? (
          // Пока реквизиты не загрузились, правку не открываем: иначе сохранились бы пустые адреса.
          <Button type="button" variant="outline" size="sm" disabled={!orgQuery.data} onClick={startEditing}>
            Изменить
          </Button>
        ) : null
      }
    >
      <div className="mb-4">
        <KindSwitch value={draft ? draftKind : customer.kind} locked={!draft} onChange={setDraftKind} />
      </div>
      {draft ? (
        <div className="flex flex-col gap-4">
          <Group title="Связь">
            <Field label="ФИО" value={draft.name} onChange={(v) => set('name', v)} />
            <PhonesEditor phones={draft.phones} onChange={(phones) => set('phones', phones)} />
            <Field label="Почта" value={draft.email} onChange={(v) => set('email', v)} />
            {current.contactName ? (
              <Field label="Доп. контакт" value={draft.contactName} onChange={(v) => set('contactName', v)} />
            ) : null}
          </Group>
          <Group title="Адреса">
            <Field label="Город" value={draft.city} onChange={(v) => set('city', v)} />
            <Field label="Адрес" value={draft.actualAddress} onChange={(v) => set('actualAddress', v)} />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.postalSameAsActual}
                onChange={(event) => set('postalSameAsActual', event.target.checked)}
                className="size-4"
              />
              Адрес доставки совпадает с адресом
            </label>
            {!draft.postalSameAsActual ? (
              <Field label="Адрес доставки" value={draft.postalAddress} onChange={(v) => set('postalAddress', v)} />
            ) : null}
          </Group>
          <Group title="Реквизиты ИП">
            {innMatches.length > 0 ? (
              <Alert>
                <AlertTitle>Похожий ИНН уже есть</AlertTitle>
                <AlertDescription>
                  <p className="mb-2">Сохранить можно. Проверьте, что это не тот же контакт.</p>
                  <ul className="space-y-1">
                    {innMatches.map((item) => (
                      <li key={item.id}>
                        <EntitySheetLink kind="customer" id={item.id}>
                          Открыть {item.name}
                        </EntitySheetLink>
                      </li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="ИНН" value={draft.inn} onChange={(v) => set('inn', v)} />
              <Field label="ОГРНИП" value={draft.ogrn} onChange={(v) => set('ogrn', v)} />
            </div>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field label="Банк" value={draft.bankName} onChange={(v) => set('bankName', v)} />
              <Field label="БИК" value={draft.bankBik} onChange={(v) => set('bankBik', v)} />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Расчётный счёт" value={draft.bankAccount} onChange={(v) => set('bankAccount', v)} />
              <Field label="Корреспондентский счёт" value={draft.bankCorrAccount} onChange={(v) => set('bankCorrAccount', v)} />
            </div>
          </Group>
          <Group title="Комментарий">
            <Textarea
              value={draft.notes}
              onChange={(event) => set('notes', event.target.value)}
              onBlur={() => set('notes', normalizeQuotes(draft.notes))}
              rows={2}
              aria-label="Комментарий"
            />
          </Group>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDraft(null)}>
              Отмена
            </Button>
            <Button type="button" disabled={saving} onClick={() => void save()}>
              {saving ? 'Сохранение…' : 'Сохранить'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-[13.5px]">
          <Group title="Связь">
            <Rows>
              {current.phones.length === 0 ? <Row label="Телефон" value="" /> : null}
              {current.phones.map((phone, index) => (
                <Row
                  key={index}
                  label={phone.type === 'landline' ? 'Городской' : 'Мобильный'}
                  value={phone.ext ? `${phone.number} доб. ${phone.ext}` : phone.number}
                />
              ))}
              <Row label="Почта" value={current.email} />
              {current.contactName ? <Row label="Доп. контакт" value={current.contactName} /> : null}
            </Rows>
          </Group>
          <Group title="Адреса">
            <Rows>
              <Row label="Город" value={current.city} />
              <Row label="Адрес" value={current.actualAddress} />
              <Row
                label="Для доставки"
                value={
                  current.postalSameAsActual ? (
                    <span className="font-normal text-muted-foreground">совпадает с адресом</span>
                  ) : (
                    current.postalAddress
                  )
                }
              />
            </Rows>
          </Group>
          <Group title="Реквизиты ИП">
            <Rows>
              <Row label="ИНН" value={current.inn} />
              <Row label="ОГРНИП" value={current.ogrn} />
              <Row label="Банк" value={current.bankName} />
              {current.bankBik ? <Row label="БИК" value={current.bankBik} /> : null}
              {current.bankAccount ? <Row label="Расчётный счёт" value={current.bankAccount} /> : null}
              {current.bankCorrAccount ? <Row label="Корр. счёт" value={current.bankCorrAccount} /> : null}
            </Rows>
          </Group>
          <Group title="Комментарий">
            {current.notes ? (
              <p className="rounded-lg bg-[#F1F3F5] px-2.5 py-1.5 leading-5 break-words whitespace-pre-wrap text-[#495057]">
                {current.notes}
              </p>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </Group>
        </div>
      )}
    </SectionCard>
  )
}
