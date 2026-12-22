import { Building2, Pencil, Plus, Trash2, UserRound, X } from 'lucide-react'
import { normalizeQuotes } from '@/lib/utils/quotes'
import { useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { SectionCard } from '@/components/shared/SectionCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useSheetDirty } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { CustomerKind } from '@/lib/constants/customers'
import { getErrorMessage } from '@/lib/errors'
import { getInitials } from '@/lib/utils/initials'
import { formatJobTitle } from '@/lib/utils/job-title'
import { formatRuPhone, RU_PHONE_PLACEHOLDER } from '@/lib/utils/phone'
import { cn } from '@/lib/utils'

import { useCustomerOrg, useCustomerOrgMutations } from '../hooks/use-customer-org'
import type { Customer } from '../services/customers-service'
import { InnLookupButton } from './InnLookupDialog'
import {
  emptyOrgDetails,
  mediaUrl,
  type OrgCardDraft,
  type ContactPhone,
  type CustomerContact,
  type CustomerContactInput,
} from '../services/customer-org-service'

/** Пастельные пары «фон / текст» для плашек с инициалами, когда нет фото или логотипа. */
const PALETTE: [string, string][] = [
  ['#E7F0FB', '#174EA6'],
  ['#EDE7FA', '#5C3D99'],
  ['#E6F4EA', '#1E6B30'],
  ['#FFF0D6', '#8A4B00'],
  ['#FDECEC', '#9B2C22'],
  ['#E3F2F4', '#0B5966'],
]

function paletteFor(key: string): [string, string] {
  let hash = 0
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return PALETTE[Math.abs(hash) % PALETTE.length] ?? PALETTE[0]!
}

/** Название без формы собственности и кавычек — для инициалов. */
function shortOrgName(name: string) {
  return name.replace(/^(ООО|АО|ПАО|ЗАО|ИП|ОАО)\s*/i, '').replace(/[«»"]/g, '')
}

/** Сколько телефонов можно указать у контактного лица. */
const MAX_PHONES = 6

const capClass = 'text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase'

// ---------------------------------------------------------------------------
// Логотип и руководитель (в шапке карточки)
// ---------------------------------------------------------------------------

export function OrgLogo({
  customerId,
  name,
  canEdit,
  person = false,
}: {
  customerId: string
  name: string
  canEdit: boolean
  /** Физлицо: круглое фото вместо квадратного логотипа. */
  person?: boolean
}) {
  const orgQuery = useCustomerOrg(customerId)
  const mutations = useCustomerOrgMutations(customerId)
  const inputRef = useRef<HTMLInputElement>(null)
  const logoUrl = orgQuery.data?.details.logoUrl ?? null

  async function pick(file: File | undefined) {
    if (!file) return
    try {
      await mutations.setLogo.mutateAsync(file)
      toast.success(person ? 'Фото обновлено' : 'Логотип обновлён')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  const shape = person ? 'rounded-full' : 'rounded-[14px]'
  const noun = person ? 'фото' : 'логотип'
  const [personBg, personFg] = paletteFor(name)

  const tile = logoUrl ? (
    <img
      src={logoUrl}
      alt={person ? name : `Логотип ${name}`}
      className={cn('size-full bg-card', shape, person ? 'object-cover' : 'object-contain')}
    />
  ) : person ? (
    <span
      className={cn('flex size-full items-center justify-center text-[21px] font-bold', shape)}
      style={{ backgroundColor: personBg, color: personFg }}
    >
      {getInitials(name)}
    </span>
  ) : (
    <span className="flex size-full items-center justify-center rounded-[14px] bg-[#343A40] text-[21px] font-bold text-white">
      {getInitials(shortOrgName(name)) || '—'}
    </span>
  )

  if (!canEdit) {
    return <span className="size-[60px] shrink-0">{tile}</span>
  }

  return (
    <span className="group relative size-[60px] shrink-0">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={mutations.setLogo.isPending}
        className={cn('size-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', shape)}
        aria-label={logoUrl ? `Заменить ${noun}` : `Загрузить ${noun}`}
        title={logoUrl ? `Заменить ${noun}` : `Загрузить ${noun}`}
      >
        {tile}
      </button>
      {logoUrl ? (
        <button
          type="button"
          onClick={() => void mutations.setLogo.mutateAsync(null).catch((error) => toast.error(getErrorMessage(error)))}
          className="absolute -top-1.5 -right-1.5 hidden size-5 items-center justify-center rounded-full bg-card text-muted-foreground shadow-[0_1px_3px_rgba(0,0,0,.25)] group-hover:flex"
          aria-label={`Убрать ${noun}`}
        >
          <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => {
          void pick(event.target.files?.[0])
          event.target.value = ''
        }}
      />
    </span>
  )
}

export function OrgDirectorLine({ customerId }: { customerId: string }) {
  const details = useCustomerOrg(customerId).data?.details
  if (!details?.directorName) return null
  return (
    <p className="text-[13px] text-[#495057]">
      {formatJobTitle(details.directorPosition) || 'Руководитель'}: <span className="font-semibold">{details.directorName}</span>
    </p>
  )
}

// ---------------------------------------------------------------------------
// Реквизиты: руководитель, ОКПО, адреса, банк
// ---------------------------------------------------------------------------

export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 font-medium break-words">{value || <span className="font-normal text-muted-foreground">—</span>}</dd>
    </>
  )
}

export function Field({
  label,
  value,
  onChange,
  className,
  phone,
  placeholder,
  format,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  className?: string
  /** Поле телефона: маска «+7 (XXX) XXX-XX-XX». */
  phone?: boolean
  placeholder?: string
  /** Привести к нужному виду при выходе из поля. */
  format?: (value: string) => string
}) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1 text-xs font-medium text-[#495057]', className)}>
      {label}
      <Input
        value={value}
        onChange={(event) => onChange(phone ? formatRuPhone(event.target.value) : event.target.value)}
        onBlur={() => {
          const fixed = phone ? value : normalizeQuotes(format ? format(value) : value)
          if (fixed !== value) onChange(fixed)
        }}
        inputMode={phone ? 'tel' : undefined}
        placeholder={phone ? RU_PHONE_PLACEHOLDER : placeholder}
        className="h-9"
      />
    </label>
  )
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-[#E9ECEF] pt-3 first:border-t-0 first:pt-0">
      <span className={capClass}>{title}</span>
      {children}
    </div>
  )
}

export function Rows({ children }: { children: ReactNode }) {
  return <dl className="m-0 grid grid-cols-[10rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">{children}</dl>
}

/** Переключатель типа: две «таблетки» в серой подложке, выбранная — белая. */
export function KindSwitch({
  value,
  locked,
  onChange,
}: {
  value: string
  locked: boolean
  onChange: (kind: string) => void
}) {
  const kindOptions = [
    { value: CustomerKind.Organization, label: 'Организация', icon: Building2 },
    { value: CustomerKind.Individual, label: 'Физлицо', icon: UserRound },
  ]

  return (
    <div className="flex items-center gap-3">
      <span className="text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">Тип</span>
      <div className="inline-flex gap-1 rounded-[10px] bg-[#E9ECEF] p-[3px]" role="radiogroup" aria-label="Тип контакта">
        {kindOptions.map((option) => {
          const active = value === option.value
          const Icon = option.icon
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={locked && !active}
              title={locked && !active ? 'Сменить тип можно в режиме «Изменить»' : undefined}
              onClick={() => {
                if (!active && !locked) onChange(option.value)
              }}
              className={cn(
                'flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors',
                active
                  ? 'bg-card text-[#212529] shadow-[0_1px_2px_rgba(0,0,0,.1)]'
                  : 'text-[#495057] hover:text-[#212529] disabled:cursor-not-allowed disabled:opacity-50',
              )}
            >
              <Icon className={cn('size-3.5', active ? 'text-[#1C64D8]' : 'text-[#868E96]')} aria-hidden="true" />
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * «Реквизиты и адреса»: тип (организация / физлицо) и все реквизиты организации в одном блоке.
 * Сохраняется кнопкой «Сохранить» внутри блока (save_customer_org_card).
 */
export function OrgDetailsSection({ customer, canEdit }: { customer: Customer; canEdit: boolean }) {
  const orgQuery = useCustomerOrg(customer.id)
  const mutations = useCustomerOrgMutations(customer.id)
  const [draft, setDraft] = useState<OrgCardDraft | null>(null)
  // Тип меняется только в режиме «Изменить» и сохраняется вместе с реквизитами.
  const [draftKind, setDraftKind] = useState<string>(customer.kind)
  const details = orgQuery.data?.details ?? emptyOrgDetails
  const current: OrgCardDraft = {
    ...details,
    directorPosition: formatJobTitle(details.directorPosition),
    name: customer.name,
    inn: customer.inn,
    kpp: customer.kpp,
    ogrn: customer.ogrn,
    phone: customer.phone,
    email: customer.email,
    city: customer.city,
    notes: customer.notes,
  }

  function set<K extends keyof OrgCardDraft>(key: K, value: OrgCardDraft[K]) {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev))
  }

  async function persist() {
    if (!draft) return
    await mutations.saveCard.mutateAsync(draft)
    if (draftKind !== customer.kind) {
      await mutations.setKind.mutateAsync(draftKind)
    }
    setDraft(null)
    toast.success('Реквизиты сохранены')
  }

  async function save() {
    try {
      await persist()
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  // Несохранённые реквизиты: при закрытии карточки — стандартный вопрос «Сохранить изменения?».
  const detailsDirty =
    draft !== null &&
    (draftKind !== customer.kind ||
      (Object.keys(draft) as (keyof OrgCardDraft)[]).some((key) => draft[key] !== current[key]))
  useSheetDirty(detailsDirty, async () => {
    try {
      await persist()
    } catch (error) {
      toast.error(getErrorMessage(error))
      throw error
    }
  })

  const postalView = current.postalSameAsActual ? (
    <span className="font-normal text-muted-foreground">совпадает с фактическим</span>
  ) : (
    current.postalAddress
  )

  return (
    <SectionCard
      title="Реквизиты и адреса"
      actions={
        canEdit && !draft ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setDraftKind(customer.kind)
              setDraft(current)
            }}
          >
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
          <Group title="Наименование">
            <Field label="Сокращённое наименование" value={draft.name} onChange={(v) => set('name', v)} />
            <Field label="Полное наименование" value={draft.fullName} onChange={(v) => set('fullName', v)} />
          </Group>
          <Group title="Руководитель">
            <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field label="ФИО" value={draft.directorName} onChange={(v) => set('directorName', v)} />
              <Field
                label="Должность"
                value={draft.directorPosition}
                onChange={(v) => set('directorPosition', v)}
                format={formatJobTitle}
              />
            </div>
          </Group>
          <Group title="Коды">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] text-muted-foreground">
                Введите ИНН и нажмите — подтянем реквизиты из ЕГРЮЛ (по БИК — банк).
              </span>
              <InnLookupButton draft={draft} onApply={(patch) => setDraft((prev) => (prev ? { ...prev, ...patch } : prev))} />
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="ИНН" value={draft.inn} onChange={(v) => set('inn', v)} />
              <Field label="КПП" value={draft.kpp} onChange={(v) => set('kpp', v)} />
              <Field label="ОГРН" value={draft.ogrn} onChange={(v) => set('ogrn', v)} />
              <Field label="ОКВЭД" value={draft.okved} onChange={(v) => set('okved', v)} />
              <Field label="ОКПО" value={draft.okpo} onChange={(v) => set('okpo', v)} />
              <Field label="ОКТМО" value={draft.oktmo} onChange={(v) => set('oktmo', v)} />
            </div>
          </Group>
          <Group title="Связь">
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Контактный телефон" value={draft.phone} onChange={(v) => set('phone', v)} phone />
              <Field label="Электронная почта" value={draft.email} onChange={(v) => set('email', v)} />
            </div>
          </Group>
          <Group title="Адреса">
            <Field label="Город" value={draft.city} onChange={(v) => set('city', v)} />
            <Field label="Юридический адрес" value={draft.legalAddress} onChange={(v) => set('legalAddress', v)} />
            <Field label="Фактический адрес" value={draft.actualAddress} onChange={(v) => set('actualAddress', v)} />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.postalSameAsActual}
                onChange={(event) => set('postalSameAsActual', event.target.checked)}
                className="size-4"
              />
              Почтовый адрес совпадает с фактическим
            </label>
            {!draft.postalSameAsActual ? (
              <Field
                label="Почтовый адрес для корреспонденции"
                value={draft.postalAddress}
                onChange={(v) => set('postalAddress', v)}
              />
            ) : null}
          </Group>
          <Group title="Банк">
            <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field label="Банк" value={draft.bankName} onChange={(v) => set('bankName', v)} />
              <Field label="БИК" value={draft.bankBik} onChange={(v) => set('bankBik', v)} />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Расчётный счёт" value={draft.bankAccount} onChange={(v) => set('bankAccount', v)} />
              <Field label="Корреспондентский счёт" value={draft.bankCorrAccount} onChange={(v) => set('bankCorrAccount', v)} />
            </div>
          </Group>
          <Group title="Заметка">
            <Textarea
              value={draft.notes}
              onChange={(event) => set('notes', event.target.value)}
              onBlur={() => set('notes', normalizeQuotes(draft.notes))}
              rows={3}
              aria-label="Заметка"
            />
          </Group>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDraft(null)}>
              Отмена
            </Button>
            <Button type="button" disabled={mutations.saveCard.isPending} onClick={() => void save()}>
              {mutations.saveCard.isPending ? 'Сохранение…' : 'Сохранить'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-[13.5px]">
          <Group title="Наименование">
            <Rows>
              <Row label="Сокращённое" value={current.name} />
              <Row label="Полное" value={current.fullName} />
            </Rows>
          </Group>
          <Group title="Руководитель">
            <Rows>
              <Row
                label={current.directorPosition || 'Руководитель'}
                value={current.directorName}
              />
            </Rows>
          </Group>
          <Group title="Коды">
            <Rows>
              <Row label="ИНН / КПП" value={[current.inn, current.kpp].filter(Boolean).join(' / ')} />
              <Row label="ОГРН" value={current.ogrn} />
              <Row label="ОКВЭД" value={current.okved} />
              <Row label="ОКПО" value={current.okpo} />
              <Row label="ОКТМО" value={current.oktmo} />
            </Rows>
          </Group>
          <Group title="Связь">
            <Rows>
              <Row label="Телефон" value={current.phone} />
              <Row label="Почта" value={current.email} />
            </Rows>
          </Group>
          <Group title="Адреса">
            <Rows>
              <Row label="Город" value={current.city} />
              <Row label="Юридический" value={current.legalAddress} />
              <Row label="Фактический" value={current.actualAddress} />
              <Row label="Почтовый" value={postalView} />
            </Rows>
          </Group>
          <Group title="Банк">
            <Rows>
              <Row label="Банк" value={current.bankName} />
              <Row label="БИК" value={current.bankBik} />
              <Row label="Расчётный счёт" value={current.bankAccount} />
              <Row label="Корр. счёт" value={current.bankCorrAccount} />
            </Rows>
          </Group>
          <Group title="Заметка">
            <p className="whitespace-pre-wrap">
              {current.notes || <span className="text-muted-foreground">—</span>}
            </p>
          </Group>
        </div>
      )}
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------
// Контактные лица
// ---------------------------------------------------------------------------

function fullName(contact: Pick<CustomerContact, 'lastName' | 'firstName' | 'middleName'>) {
  return [contact.lastName, contact.firstName, contact.middleName].filter(Boolean).join(' ')
}

function phoneText(phone: ContactPhone) {
  return phone.type === 'landline' && phone.ext ? `${phone.number} доб. ${phone.ext}` : phone.number
}

function ContactAvatar({ contact, size = 40 }: { contact: { photoUrl: string | null } & Parameters<typeof fullName>[0]; size?: number }) {
  const name = fullName(contact)
  if (contact.photoUrl) {
    return (
      <img
        src={contact.photoUrl}
        alt={name}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  const [bg, fg] = paletteFor(name)
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full font-bold"
      style={{ width: size, height: size, backgroundColor: bg, color: fg, fontSize: size * 0.35 }}
      aria-hidden="true"
    >
      {getInitials([contact.lastName, contact.firstName].filter(Boolean).join(' ')) || '?'}
    </span>
  )
}

/** Плитка связи: логотип компании (квадрат) или фото человека (круг), иначе инициалы. */
export function EntityImage({ name, url, round }: { name: string; url: string | null; round: boolean }) {
  const shape = round ? 'rounded-full' : 'rounded-[10px]'
  if (url) {
    return <img src={url} alt="" className={cn('size-10 shrink-0 bg-card', shape, round ? 'object-cover' : 'object-contain')} />
  }
  const [bg, fg] = round ? paletteFor(name) : ['#343A40', '#FFFFFF']
  return (
    <span
      className={cn('flex size-10 shrink-0 items-center justify-center text-sm font-bold', shape)}
      style={{ backgroundColor: bg, color: fg }}
      aria-hidden="true"
    >
      {getInitials(round ? name : shortOrgName(name)) || '—'}
    </span>
  )
}

/** Цветной ярлык роли или должности. */
export function RoleTag({ children }: { children: string }) {
  const [bg, fg] = paletteFor(children)
  return (
    <span className="rounded-md px-1.5 py-px text-[11px] font-semibold" style={{ backgroundColor: bg, color: fg }}>
      {children}
    </span>
  )
}

const emptyContact: CustomerContactInput = {
  lastName: '',
  firstName: '',
  middleName: '',
  position: '',
  email: '',
  phones: [{ type: 'mobile', number: '', ext: '' }],
  comment: '',
  photoPath: null,
}

export function OrgContactsSection({
  customerId,
  canEdit,
  person = false,
}: {
  customerId: string
  canEdit: boolean
  /** У физлица это «Связанные лица»: водитель, помощник, родственник. */
  person?: boolean
}) {
  const orgQuery = useCustomerOrg(customerId)
  const mutations = useCustomerOrgMutations(customerId)
  const contacts = orgQuery.data?.contacts ?? []
  // null — форма закрыта; 'new' — новый контакт; иначе id редактируемого.
  const [editing, setEditing] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<CustomerContact | null>(null)

  return (
    <SectionCard
      title={`${person ? 'Связанные лица' : 'Контакты'}${contacts.length ? ` (${contacts.length})` : ''}`}
      actions={
        canEdit && editing !== 'new' ? (
          <Button type="button" size="sm" onClick={() => setEditing('new')}>
            <Plus className="size-4" aria-hidden="true" />
            Контакт
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col">
        {contacts.length === 0 && editing !== 'new' ? (
          <p className="text-sm text-muted-foreground">{person ? 'Связанных лиц пока нет.' : 'Контактных лиц пока нет.'}</p>
        ) : null}
        {contacts.map((contact) =>
          editing === contact.id ? (
            <ContactForm
              key={contact.id}
              customerId={customerId}
              contactId={contact.id}
              initial={contact}
              onDone={() => setEditing(null)}
            />
          ) : (
            <div key={contact.id} className="group flex items-start gap-3 border-b border-[#F1F3F5] py-2.5 last:border-b-0">
              <ContactAvatar contact={contact} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                  {fullName(contact)}
                  {contact.position ? <RoleTag>{contact.position}</RoleTag> : null}
                </span>
                <span className="text-[12.5px] break-words text-[#495057]">
                  {[...contact.phones.map(phoneText), contact.email].filter(Boolean).join(', ') || '—'}
                </span>
                {contact.comment ? (
                  <p className="mt-1 rounded-lg bg-[#F1F3F5] px-2.5 py-1.5 text-[12.5px] leading-5 break-words whitespace-pre-wrap text-[#495057]">
                    {contact.comment}
                  </p>
                ) : null}
              </div>
              {canEdit ? (
                <span className="flex shrink-0 gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                  <button
                    type="button"
                    onClick={() => setEditing(contact.id)}
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-[#E9ECEF] hover:text-foreground"
                    aria-label={`Изменить контакт ${fullName(contact)}`}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setToDelete(contact)}
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-[#FFF5F5] hover:text-destructive"
                    aria-label={`Удалить контакт ${fullName(contact)}`}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
              ) : null}
            </div>
          ),
        )}
        {editing === 'new' ? (
          <ContactForm customerId={customerId} contactId={null} initial={emptyContact} onDone={() => setEditing(null)} />
        ) : null}
      </div>
      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Удалить контакт"
        description={toDelete ? `${fullName(toDelete)} будет удалён из ${person ? 'карточки' : 'организации'}.` : ''}
        confirmLabel="Удалить"
        isPending={mutations.deleteContact.isPending}
        onOpenChange={(open) => {
          if (!open) setToDelete(null)
        }}
        onConfirm={async () => {
          if (!toDelete) return
          try {
            await mutations.deleteContact.mutateAsync(toDelete.id)
            setToDelete(null)
            toast.success('Контакт удалён')
          } catch (error) {
            toast.error(getErrorMessage(error))
          }
        }}
      />
    </SectionCard>
  )
}

/** Список телефонов: тип, номер, добавочный; до шести. */
export function PhonesEditor({
  phones,
  onChange,
}: {
  phones: ContactPhone[]
  onChange: (phones: ContactPhone[]) => void
}) {
  function setPhone(index: number, patch: Partial<ContactPhone>) {
    onChange(phones.map((phone, i) => (i === index ? { ...phone, ...patch } : phone)))
  }

  return (
    <>
      <span className="text-xs font-medium text-[#495057]">Телефоны (до {MAX_PHONES})</span>
      {phones.map((phone, index) => (
        <div key={index} className="grid grid-cols-[7.5rem_minmax(0,1fr)_5.5rem_2rem] items-center gap-1.5">
          <select
            value={phone.type}
            onChange={(event) => setPhone(index, { type: event.target.value as ContactPhone['type'] })}
            aria-label={`Тип телефона ${index + 1}`}
            className="h-9 rounded-md border border-input bg-card px-2 text-sm"
          >
            <option value="mobile">Мобильный</option>
            <option value="landline">Городской</option>
          </select>
          <Input
            value={phone.number}
            onChange={(event) => setPhone(index, { number: formatRuPhone(event.target.value) })}
            aria-label={`Телефон ${index + 1}`}
            inputMode="tel"
            placeholder={RU_PHONE_PLACEHOLDER}
            className="h-9"
          />
          {phone.type === 'landline' ? (
            <Input
              value={phone.ext}
              onChange={(event) => setPhone(index, { ext: event.target.value })}
              aria-label={`Добавочный ${index + 1}`}
              placeholder="доб."
              className="h-9"
            />
          ) : (
            <span />
          )}
          {phones.length > 1 ? (
            <button
              type="button"
              onClick={() => onChange(phones.filter((_, i) => i !== index))}
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-[#E9ECEF]"
              aria-label={`Убрать телефон ${index + 1}`}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : (
            <span />
          )}
        </div>
      ))}
      {phones.length < MAX_PHONES ? (
        <button
          type="button"
          onClick={() => onChange([...phones, { type: 'mobile', number: '', ext: '' }])}
          className="self-start text-[13px] font-medium text-primary hover:underline"
        >
          + ещё телефон
        </button>
      ) : null}
    </>
  )
}

function ContactForm({
  customerId,
  contactId,
  initial,
  onDone,
}: {
  customerId: string
  contactId: string | null
  initial: CustomerContactInput
  onDone: () => void
}) {
  const mutations = useCustomerOrgMutations(customerId)
  const [form, setForm] = useState<CustomerContactInput>({
    ...initial,
    phones: initial.phones.length ? initial.phones : [{ type: 'mobile', number: '', ext: '' }],
  })
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const photoUrl = mediaUrl(form.photoPath)
  const [initialSnapshot] = useState(() => JSON.stringify(form))
  const contactDirty = JSON.stringify(form) !== initialSnapshot

  // Несохранённый контакт: при закрытии карточки — стандартный вопрос «Сохранить изменения?».
  useSheetDirty(contactDirty, async () => {
    const ok = await save()
    if (!ok) throw new Error('not saved')
  })

  function set<K extends keyof CustomerContactInput>(key: K, value: CustomerContactInput[K]) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return
    setUploading(true)
    try {
      set('photoPath', await mutations.uploadImage(file))
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setUploading(false)
    }
  }

  async function save(): Promise<boolean> {
    if (!fullName(form).trim()) {
      toast.error('Укажите хотя бы фамилию или имя.')
      return false
    }
    try {
      await mutations.saveContact.mutateAsync({
        id: contactId,
        data: { ...form, phones: form.phones.filter((phone) => phone.number.trim()) },
      })
      toast.success(contactId ? 'Контакт сохранён' : 'Контакт добавлен')
      onDone()
      return true
    } catch (error) {
      toast.error(getErrorMessage(error))
      return false
    }
  }

  return (
    <div className="my-2 flex flex-col gap-2.5 rounded-xl border border-[#9DBCE8] bg-[#F8FAFF] p-3.5">
      <span className="text-[13.5px] font-bold">{contactId ? 'Изменить контакт' : 'Новый контакт'}</span>
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-[1.5px] border-dashed border-[#ADB5BD] bg-card text-[10.5px] leading-tight text-muted-foreground"
          aria-label={photoUrl ? 'Заменить фото' : 'Добавить фото'}
        >
          {photoUrl ? (
            <img src={photoUrl} alt="" className="size-full object-cover" />
          ) : uploading ? (
            'Загрузка…'
          ) : (
            '+ фото'
          )}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(event) => {
            void pickPhoto(event.target.files?.[0])
            event.target.value = ''
          }}
        />
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-3">
          <Field label="Фамилия" value={form.lastName} onChange={(v) => set('lastName', v)} />
          <Field label="Имя" value={form.firstName} onChange={(v) => set('firstName', v)} />
          <Field label="Отчество" value={form.middleName} onChange={(v) => set('middleName', v)} />
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Должность / ярлык" value={form.position} onChange={(v) => set('position', v)} />
        <Field label="Почта" value={form.email} onChange={(v) => set('email', v)} />
      </div>
      <PhonesEditor phones={form.phones} onChange={(phones) => set('phones', phones)} />
      <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-[#495057]">
        Комментарий
        {/* Высота растёт вместе с текстом (field-sizing-content). */}
        <Textarea
          value={form.comment}
          onChange={(event) => set('comment', event.target.value)}
          onBlur={() => set('comment', normalizeQuotes(form.comment))}
          rows={1}
          placeholder="Например: звонить после 14:00"
          className="min-h-9 py-1.5 leading-5 font-normal text-foreground"
        />
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Отмена
        </Button>
        <Button type="button" disabled={mutations.saveContact.isPending || uploading} onClick={() => void save()}>
          {mutations.saveContact.isPending ? 'Сохранение…' : 'Сохранить'}
        </Button>
      </div>
    </div>
  )
}
