import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'

import { listActiveEmployees, listEmployeeAvatars, listUsers, type UserListFilters } from '../services/users-service'

export function useUsers(filters: UserListFilters) {
  return useQuery({
    queryKey: queryKeys.users.list(filters),
    queryFn: () => listUsers(filters),
    placeholderData: keepPreviousData,
  })
}

export function useActiveEmployees() {
  return useQuery({
    queryKey: queryKeys.employees.active,
    queryFn: listActiveEmployees,
  })
}

/** Фото сотрудников для истории заказа. Если функции ещё нет в базе — просто инициалы. */
export function useEmployeeAvatars() {
  return useQuery({
    queryKey: queryKeys.employees.avatars,
    queryFn: listEmployeeAvatars,
    staleTime: 10 * 60_000,
    retry: false,
  })
}
