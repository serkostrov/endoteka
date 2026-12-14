import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'

import { getDirectorDashboard } from '../services/director-dashboard-service'
import { getOperationalDashboard } from '../services/dashboard-service'

export function useOperationalDashboard() {
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: getOperationalDashboard,
    refetchInterval: 60_000,
  })
}

export function useDirectorDashboard(enabled = true) {
  return useQuery({
    queryKey: queryKeys.directorDashboard,
    queryFn: getDirectorDashboard,
    enabled,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })
}
