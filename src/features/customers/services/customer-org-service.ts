import { AppError, toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'
import type { Json } from '@/types/database'

const MEDIA_BUCKET = 'customer-media'
const MEDIA_MIME = ['image/jpeg', 'image/png', 'image/webp']
const MEDIA_MAX_BYTES = 5 * 1024 * 1024

export type PhoneType = 'mobile' | 'landline'

export type ContactPhone = { type: PhoneType; number: string; ext: string }

export type CustomerOrgDetails = {
  fullName: string
  okved: string
  oktmo: string
  directorName: string
  directorPosition: string
  okpo: string
  legalAddress: string
  actualAddress: string
  postalAddress: string
  postalSameAsActual: boolean
  bankName: string
  bankBik: string
  bankAccount: string
  bankCorrAccount: string
  /** Телефоны физлица (у организации пусто). */
  phones: ContactPhone[]
  logoUrl: string | null
  logoPath: string | null
}

export type CustomerContact = {
  id: string
  lastName: string
  firstName: string
  middleName: string
  position: string
  email: string
  phones: ContactPhone[]
  comment: string
  photoPath: string | null
  photoUrl: string | null
}

/** Связь «человек — компания»; other* — вторая сторона относительно открытой карточки. */
export type CustomerLink = {
  personId: string
  orgId: string
  role: string
  otherId: string
  otherName: string
  otherPhone: string
  otherCity: string
  otherImageUrl: string | null
}

export type CustomerLinkInput = Pick<CustomerLink, 'personId' | 'orgId' | 'role'>

export type CustomerContactInput = Omit<CustomerContact, 'id' | 'photoUrl'>

export const emptyOrgDetails: CustomerOrgDetails = {
  fullName: '',
  okved: '',
  oktmo: '',
  directorName: '',
  directorPosition: '',
  okpo: '',
  legalAddress: '',
  actualAddress: '',
  postalAddress: '',
  postalSameAsActual: false,
  bankName: '',
  bankBik: '',
  bankAccount: '',
  bankCorrAccount: '',
  phones: [],
  logoUrl: null,
  logoPath: null,
}

function str(value: unknown) {
  return typeof value === 'string' ? value : ''
}

export function mediaUrl(path: string | null): string | null {
  if (!path) return null
  return getSupabase().storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl || null
}

function mapPhones(value: unknown): ContactPhone[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => {
    const row = (item ?? {}) as Record<string, unknown>
    return {
      type: row.type === 'landline' ? 'landline' : 'mobile',
      number: str(row.number),
      ext: str(row.ext),
    }
  })
}

export async function getCustomerOrg(
  customerId: string,
): Promise<{ details: CustomerOrgDetails; contacts: CustomerContact[]; links: CustomerLink[] }> {
  const { data, error } = await getSupabase().rpc('get_customer_org', { p_customer_id: customerId })
  if (error) {
    throw toAppError(error, 'Не удалось загрузить реквизиты организации.')
  }
  const root = (data ?? {}) as Record<string, unknown>
  const d = (root.details ?? null) as Record<string, unknown> | null
  const logoPath = d && typeof d.logo_path === 'string' ? d.logo_path : null
  const details: CustomerOrgDetails = d
    ? {
        fullName: str(d.full_name),
        okved: str(d.okved),
        oktmo: str(d.oktmo),
        directorName: str(d.director_name),
        directorPosition: str(d.director_position),
        okpo: str(d.okpo),
        legalAddress: str(d.legal_address),
        actualAddress: str(d.actual_address),
        postalAddress: str(d.postal_address),
        postalSameAsActual: d.postal_same_as_actual === true,
        bankName: str(d.bank_name),
        bankBik: str(d.bank_bik),
        bankAccount: str(d.bank_account),
        bankCorrAccount: str(d.bank_corr_account),
        phones: mapPhones(d.phones),
        logoPath,
        logoUrl: mediaUrl(logoPath),
      }
    : emptyOrgDetails
  const contacts = (Array.isArray(root.contacts) ? root.contacts : []).map((item) => {
    const c = (item ?? {}) as Record<string, unknown>
    const photoPath = typeof c.photo_path === 'string' ? c.photo_path : null
    return {
      id: str(c.id),
      lastName: str(c.last_name),
      firstName: str(c.first_name),
      middleName: str(c.middle_name),
      position: str(c.position),
      email: str(c.email),
      phones: mapPhones(c.phones),
      comment: str(c.comment),
      photoPath,
      photoUrl: mediaUrl(photoPath),
    }
  })
  const links = (Array.isArray(root.links) ? root.links : []).map((item) => {
    const l = (item ?? {}) as Record<string, unknown>
    return {
      personId: str(l.person_id),
      orgId: str(l.org_id),
      role: str(l.role),
      otherId: str(l.other_id),
      otherName: str(l.other_name),
      otherPhone: str(l.other_phone),
      otherCity: str(l.other_city),
      otherImageUrl: mediaUrl(str(l.other_image) || null),
    }
  })
  return { details, contacts, links }
}

/** Блок «Данные и адреса» физлица. */
export type PersonCardDraft = {
  name: string
  phones: ContactPhone[]
  email: string
  contactName: string
  city: string
  actualAddress: string
  postalAddress: string
  postalSameAsActual: boolean
  inn: string
  ogrn: string
  bankName: string
  bankBik: string
  bankAccount: string
  bankCorrAccount: string
  notes: string
}

export async function saveCustomerPersonCard(customerId: string, draft: PersonCardDraft): Promise<void> {
  const payload: Json = {
    name: draft.name,
    phones: draft.phones.map((phone) => ({ type: phone.type, number: phone.number, ext: phone.ext })),
    email: draft.email,
    contact_name: draft.contactName,
    city: draft.city,
    actual_address: draft.actualAddress,
    postal_address: draft.postalAddress,
    postal_same_as_actual: draft.postalSameAsActual,
    inn: draft.inn,
    ogrn: draft.ogrn,
    bank_name: draft.bankName,
    bank_bik: draft.bankBik,
    bank_account: draft.bankAccount,
    bank_corr_account: draft.bankCorrAccount,
    notes: draft.notes,
  }
  const { error } = await getSupabase().rpc('save_customer_person_card', {
    p_customer_id: customerId,
    p_data: payload,
  })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить данные.')
  }
}

export async function saveCustomerLink(link: CustomerLinkInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_customer_link', {
    p_person_id: link.personId,
    p_org_id: link.orgId,
    p_role: link.role,
  })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить связь.')
  }
}

export async function deleteCustomerLink(link: CustomerLinkInput): Promise<void> {
  const { error } = await getSupabase().rpc('delete_customer_link', {
    p_person_id: link.personId,
    p_org_id: link.orgId,
  })
  if (error) {
    throw toAppError(error, 'Не удалось убрать связь.')
  }
}

/** Весь блок «Реквизиты и адреса»: поля из карточки клиента + реквизиты организации. */
export type OrgCardDraft = CustomerOrgDetails & {
  name: string
  inn: string
  kpp: string
  ogrn: string
  phone: string
  email: string
  city: string
  notes: string
}

export async function saveCustomerOrgCard(customerId: string, draft: OrgCardDraft): Promise<void> {
  const payload: Json = {
    name: draft.name,
    inn: draft.inn,
    kpp: draft.kpp,
    ogrn: draft.ogrn,
    phone: draft.phone,
    email: draft.email,
    city: draft.city,
    notes: draft.notes,
    full_name: draft.fullName,
    okved: draft.okved,
    oktmo: draft.oktmo,
    director_name: draft.directorName,
    director_position: draft.directorPosition,
    okpo: draft.okpo,
    legal_address: draft.legalAddress,
    actual_address: draft.actualAddress,
    postal_address: draft.postalAddress,
    postal_same_as_actual: draft.postalSameAsActual,
    bank_name: draft.bankName,
    bank_bik: draft.bankBik,
    bank_account: draft.bankAccount,
    bank_corr_account: draft.bankCorrAccount,
  }
  const { error } = await getSupabase().rpc('save_customer_org_card', { p_customer_id: customerId, p_data: payload })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить реквизиты.')
  }
}

export async function setCustomerKind(customerId: string, kind: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_customer_kind', { p_customer_id: customerId, p_kind: kind })
  if (error) {
    throw toAppError(error, 'Не удалось сменить тип.')
  }
}

export async function saveCustomerOrgDetails(customerId: string, details: CustomerOrgDetails): Promise<void> {
  const payload: Json = {
    full_name: details.fullName,
    okved: details.okved,
    oktmo: details.oktmo,
    director_name: details.directorName,
    director_position: details.directorPosition,
    okpo: details.okpo,
    legal_address: details.legalAddress,
    actual_address: details.actualAddress,
    postal_address: details.postalAddress,
    postal_same_as_actual: details.postalSameAsActual,
    bank_name: details.bankName,
    bank_bik: details.bankBik,
    bank_account: details.bankAccount,
    bank_corr_account: details.bankCorrAccount,
  }
  const { error } = await getSupabase().rpc('save_customer_org_details', { p_customer_id: customerId, p_data: payload })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить реквизиты.')
  }
}

/** Загрузить картинку (логотип или фото) в хранилище; вернуть путь. */
export async function uploadCustomerImage(customerId: string, file: File): Promise<string> {
  const type = file.type === 'image/jpg' ? 'image/jpeg' : file.type
  if (!MEDIA_MIME.includes(type)) {
    throw new AppError('VALIDATION', 'Подойдёт картинка JPG, PNG или WebP.')
  }
  if (file.size > MEDIA_MAX_BYTES) {
    throw new AppError('VALIDATION', 'Картинка больше 5 МБ.')
  }
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'
  const path = `${customerId}/${crypto.randomUUID()}.${ext}`
  const { error } = await getSupabase().storage.from(MEDIA_BUCKET).upload(path, file, {
    contentType: type,
    cacheControl: '3600',
  })
  if (error) {
    throw toAppError(error, 'Не удалось загрузить картинку.')
  }
  return path
}

export async function removeCustomerImage(path: string | null): Promise<void> {
  if (!path) return
  // Не мешаем основному действию, если старый файл уже удалён.
  await getSupabase().storage.from(MEDIA_BUCKET).remove([path])
}

export async function setCustomerLogo(customerId: string, path: string | null): Promise<void> {
  const { data, error } = await getSupabase().rpc('set_customer_logo', { p_customer_id: customerId, p_path: path })
  if (error) {
    if (path) await removeCustomerImage(path)
    throw toAppError(error, 'Не удалось сохранить логотип.')
  }
  if (data && data !== path) {
    await removeCustomerImage(data)
  }
}

export async function saveCustomerContact(
  customerId: string,
  contactId: string | null,
  input: CustomerContactInput,
): Promise<void> {
  const payload: Json = {
    last_name: input.lastName,
    first_name: input.firstName,
    middle_name: input.middleName,
    position: input.position,
    email: input.email,
    phones: input.phones.map((phone) => ({ type: phone.type, number: phone.number, ext: phone.ext })),
    comment: input.comment,
    photo_path: input.photoPath,
  }
  const { error } = await getSupabase().rpc('save_customer_contact', {
    p_customer_id: customerId,
    p_contact_id: contactId,
    p_data: payload,
  })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить контакт.')
  }
}

export async function deleteCustomerContact(contactId: string): Promise<void> {
  const { data, error } = await getSupabase().rpc('delete_customer_contact', { p_contact_id: contactId })
  if (error) {
    throw toAppError(error, 'Не удалось удалить контакт.')
  }
  await removeCustomerImage(data)
}
