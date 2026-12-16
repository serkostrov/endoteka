import { Navigate, useSearchParams } from 'react-router-dom'

import { routes } from '@/lib/constants/routes'

/** Инвентаризация переехала на вкладку «Склада» (16.12.2026): старые ссылки ведут туда. */
export function InventoryCountsPage() {
  const [searchParams] = useSearchParams()
  const params = new URLSearchParams(searchParams)
  params.set('tab', 'counts')
  return <Navigate to={`${routes.inventory}?${params.toString()}`} replace />
}
