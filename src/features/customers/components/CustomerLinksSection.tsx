import { Pencil, Plus, Unlink } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { EntitySheetLink } from '@/components/shared/EntitySheetLink'
import { SearchInput } from '@/components/shared/SearchInput'
import { SearchCreateAction, SearchSuggestOverlay, SearchSuggestPanel } from '@/components/shared/SearchSuggestOverlay'
import { SectionCard } from '@/components/shared/SectionCard'
import { showUndoToast } from '@/components/shared/UndoToast'
import { Button } from '@/components/ui/button'
import { useSheetDirty } from '@/components/ui/sheet'
import { useHasPermission } from '@/features/auth'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { CUSTOMER_PICKER_PAGE_SIZE, CUSTOMER_SEARCH_DEBOUNCE_MS, CustomerKind } from '@/lib/constants/customers'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'

import { useCustomerOrg, useCustomerOrgMutations } from '../hooks/use-customer-org'
import { useCustomers } from '../hooks/use-customers'
import type { CustomerLink } from '../services/customer-org-service'
import type { Customer } from '../services/customers-service'
import { CreateCustomerDialog } from './CreateCustomerDialog'
import { EntityImage, Field, RoleTag } from './CustomerOrgSections'

type Target = { id: string; name: string }

/** Ключ строки «новая связь» в состоянии формы. */
const NEW = 'new'

/**
 * Связи «человек — компания». У человека — список компаний, у компании — список людей.
 * Связь одна и та же, поэтому видна и правится с обеих сторон.
 */
export function CustomerLinksSection({ customer, canEdit }: { customer: Customer; canEdit: boolean }) {
  const links = useCustomerOrg(customer.id).data?.links ?? []
  const mutations = useCustomerOrgMutations(customer.id)
  const [editing, setEditing] = useState<string | null>(null)
  const isPerson = customer.kind === CustomerKind.Individual
  const title = isPerson ? 'Компании' : 'Связанные физлица'

  async function unlink(link: CustomerLink) {
    try {
      await mutations.deleteLink.mutateAsync(link)
      showUndoToast({
        heading: 'Связь убрана',
        title: link.otherName,
        actionLabel: 'Вернуть',
        seconds: 15,
        onUndo: async () => {
          try {
            await mutations.saveLink.mutateAsync(link)
          } catch (error) {
            toast.error(getErrorMessage(error))
          }
        },
      })
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <SectionCard
      title={`${title}${links.length ? ` · ${links.length}` : ''}`}
      actions={
        canEdit && editing !== NEW ? (
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(NEW)}>
            <Plus className="size-4" aria-hidden="true" />
            {isPerson ? 'Компания' : 'Физлицо'}
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col">
        {links.length === 0 && editing !== NEW ? (
          <p className="text-sm text-muted-foreground">
            {isPerson ? 'Связанных компаний пока нет.' : 'Связанных физлиц пока нет.'}
          </p>
        ) : null}
        {links.map((link) =>
          editing === link.otherId ? (
            <LinkForm
              key={link.otherId}
              customer={customer}
              link={link}
              excludeIds={[]}
              onDone={() => setEditing(null)}
            />
          ) : (
            <div
              key={link.otherId}
              className="group flex items-center gap-3 border-b border-[#F1F3F5] py-2.5 last:border-b-0"
            >
              <EntityImage name={link.otherName} url={link.otherImageUrl} round={!isPerson} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5 text-sm">
                  <EntitySheetLink kind="customer" id={link.otherId} className="font-semibold break-words">
                    {link.otherName}
                  </EntitySheetLink>
                  {link.role ? <RoleTag>{link.role}</RoleTag> : null}
                </span>
                <span className="text-[12.5px] break-words text-[#495057]">
                  {[link.otherPhone, link.otherCity].filter(Boolean).join(' · ') || '—'}
                </span>
              </div>
              {canEdit ? (
                <span className="flex shrink-0 gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                  <button
                    type="button"
                    onClick={() => setEditing(link.otherId)}
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-[#E9ECEF] hover:text-foreground"
                    aria-label={`Изменить роль: ${link.otherName}`}
                    title="Изменить роль"
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void unlink(link)}
                    disabled={mutations.deleteLink.isPending}
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-[#FFF5F5] hover:text-destructive"
                    aria-label={`Убрать связь: ${link.otherName}`}
                    title="Убрать связь (карточка останется)"
                  >
                    <Unlink className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
              ) : null}
            </div>
          ),
        )}
        {editing === NEW ? (
          <LinkForm
            customer={customer}
            link={null}
            excludeIds={links.map((link) => link.otherId)}
            onDone={() => setEditing(null)}
          />
        ) : null}
      </div>
    </SectionCard>
  )
}

function LinkForm({
  customer,
  link,
  excludeIds,
  onDone,
}: {
  customer: Customer
  link: CustomerLink | null
  excludeIds: string[]
  onDone: () => void
}) {
  const mutations = useCustomerOrgMutations(customer.id)
  const isPerson = customer.kind === CustomerKind.Individual
  const [target, setTarget] = useState<Target | null>(link ? { id: link.otherId, name: link.otherName } : null)
  const [role, setRole] = useState(link?.role ?? '')
  const dirty = link ? role.trim() !== link.role : target !== null || role.trim() !== ''

  async function save(): Promise<boolean> {
    if (!target) {
      toast.error(isPerson ? 'Выберите компанию из списка.' : 'Выберите человека из списка.')
      return false
    }
    try {
      await mutations.saveLink.mutateAsync({
        personId: link?.personId ?? (isPerson ? customer.id : target.id),
        orgId: link?.orgId ?? (isPerson ? target.id : customer.id),
        role,
      })
      toast.success(link ? 'Роль сохранена' : 'Связь добавлена')
      onDone()
      return true
    } catch (error) {
      toast.error(getErrorMessage(error))
      return false
    }
  }

  useSheetDirty(dirty, async () => {
    if (!(await save())) throw new Error('not saved')
  })

  return (
    <div className="my-2 flex flex-col gap-2.5 rounded-xl border border-[#9DBCE8] bg-[#F8FAFF] p-3.5">
      <span className="text-[13.5px] font-bold">
        {link ? link.otherName : isPerson ? 'Связать с компанией' : 'Связать с физлицом'}
      </span>
      {link ? null : target ? (
        <div className="flex min-h-9 items-center justify-between gap-2 rounded-md border border-input bg-card px-3 text-sm">
          <span className="min-w-0 font-medium break-words">{target.name}</span>
          <button
            type="button"
            onClick={() => setTarget(null)}
            className="shrink-0 text-[13px] font-medium text-primary hover:underline"
          >
            Сменить
          </button>
        </div>
      ) : (
        <LinkTargetSearch
          kind={isPerson ? CustomerKind.Organization : CustomerKind.Individual}
          excludeIds={excludeIds}
          onSelect={setTarget}
        />
      )}
      <Field
        label="Кем работает или как связан"
        value={role}
        onChange={setRole}
        placeholder="Например: врач, закупки, владелец"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Отмена
        </Button>
        <Button type="button" disabled={mutations.saveLink.isPending} onClick={() => void save()}>
          {mutations.saveLink.isPending ? 'Сохранение…' : 'Сохранить'}
        </Button>
      </div>
    </div>
  )
}

function LinkTargetSearch({
  kind,
  excludeIds,
  onSelect,
}: {
  kind: CustomerKind
  excludeIds: string[]
  onSelect: (target: Target) => void
}) {
  const canCreate = useHasPermission(Permission.CustomersCreate)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const debounced = useDebouncedValue(query.trim(), CUSTOMER_SEARCH_DEBOUNCE_MS)
  const search = useCustomers(debounced, 1, CUSTOMER_PICKER_PAGE_SIZE, kind)
  const items = (search.data?.items ?? []).filter((item) => !excludeIds.includes(item.id))
  const searching = search.isFetching || query.trim() !== debounced
  const isOrg = kind === CustomerKind.Organization

  return (
    <>
      <SearchSuggestOverlay
        open={open}
        onOpenChange={setOpen}
        panel={
          <SearchSuggestPanel
            footer={
              canCreate ? (
                <SearchCreateAction
                  label={isOrg ? 'Новая организация' : 'Новое физлицо'}
                  size="comfortable"
                  onCreate={() => {
                    setOpen(false)
                    setCreateOpen(true)
                  }}
                />
              ) : null
            }
          >
            {items.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">{searching ? 'Поиск…' : 'Ничего не найдено'}</p>
            ) : (
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-sm hover:bg-accent"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setOpen(false)
                        onSelect({ id: item.id, name: item.name })
                      }}
                    >
                      <span className="font-medium">{item.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {[isOrg && item.inn ? `ИНН ${item.inn}` : item.phone, item.city].filter(Boolean).join(' · ') || '—'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </SearchSuggestPanel>
        }
      >
        <SearchInput
          value={query}
          onChange={(next) => {
            setQuery(next)
            setOpen(true)
          }}
          onClick={() => setOpen(true)}
          label={isOrg ? 'Поиск компании' : 'Поиск физлица'}
          placeholder={isOrg ? 'Название или ИНН компании' : 'ФИО или телефон'}
          className="max-w-none"
        />
      </SearchSuggestOverlay>
      <CreateCustomerDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        defaultKind={kind}
        hideKind
        title={isOrg ? 'Новая организация' : 'Новое физлицо'}
        description="После сохранения останется указать роль и сохранить связь."
        initialName={query}
        onCreated={(created) => onSelect({ id: created.id, name: created.name })}
      />
    </>
  )
}
