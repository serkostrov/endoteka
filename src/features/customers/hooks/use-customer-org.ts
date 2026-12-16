import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  deleteCustomerContact,
  deleteCustomerLink,
  getCustomerOrg,
  saveCustomerContact,
  saveCustomerLink,
  saveCustomerOrgCard,
  saveCustomerOrgDetails,
  saveCustomerPersonCard,
  setCustomerKind,
  setCustomerLogo,
  uploadCustomerImage,
  type CustomerContactInput,
  type CustomerLinkInput,
  type CustomerOrgDetails,
  type OrgCardDraft,
  type PersonCardDraft,
} from '../services/customer-org-service'

const orgKey = (customerId: string) => ['customers', 'org', customerId] as const

export function useCustomerOrg(customerId: string, enabled = true) {
  return useQuery({ queryKey: orgKey(customerId), queryFn: () => getCustomerOrg(customerId), enabled })
}

export function useCustomerOrgMutations(customerId: string) {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: orgKey(customerId) })
  // Реквизиты меняют и саму карточку клиента (ИНН, телефон, тип…) — обновляем всё по клиентам.
  const refreshAll = () => queryClient.invalidateQueries({ queryKey: ['customers'] })
  return {
    saveCard: useMutation({
      mutationFn: (draft: OrgCardDraft) => saveCustomerOrgCard(customerId, draft),
      onSuccess: refreshAll,
    }),
    savePerson: useMutation({
      mutationFn: (draft: PersonCardDraft) => saveCustomerPersonCard(customerId, draft),
      onSuccess: refreshAll,
    }),
    // Связь видна в двух карточках — обновляем обе.
    saveLink: useMutation({ mutationFn: (link: CustomerLinkInput) => saveCustomerLink(link), onSuccess: refreshAll }),
    deleteLink: useMutation({ mutationFn: (link: CustomerLinkInput) => deleteCustomerLink(link), onSuccess: refreshAll }),
    setKind: useMutation({ mutationFn: (kind: string) => setCustomerKind(customerId, kind), onSuccess: refreshAll }),
    saveDetails: useMutation({
      mutationFn: (details: CustomerOrgDetails) => saveCustomerOrgDetails(customerId, details),
      onSuccess: refresh,
    }),
    setLogo: useMutation({
      mutationFn: async (file: File | null) => {
        const path = file ? await uploadCustomerImage(customerId, file) : null
        await setCustomerLogo(customerId, path)
      },
      onSuccess: refresh,
    }),
    saveContact: useMutation({
      mutationFn: (input: { id: string | null; data: CustomerContactInput }) =>
        saveCustomerContact(customerId, input.id, input.data),
      onSuccess: refresh,
    }),
    deleteContact: useMutation({ mutationFn: (id: string) => deleteCustomerContact(id), onSuccess: refresh }),
    uploadImage: (file: File) => uploadCustomerImage(customerId, file),
  }
}
