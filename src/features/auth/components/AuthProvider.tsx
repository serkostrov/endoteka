import { useCallback, useEffect, useState, type ReactNode } from 'react'

import { getErrorMessage } from '@/lib/errors'
import { authStorageKey, getSupabase } from '@/lib/supabase/client'
import type { AuthUser } from '@/types/auth'

import { AuthContext, type AuthStatus } from '../auth-context'
import { getCurrentUser, persistAuthSession } from '../services/auth-service'

type AuthState = {
  status: AuthStatus
  user: AuthUser | null
  errorMessage: string | null
}

const initialState: AuthState = {
  status: 'bootstrapping',
  user: null,
  errorMessage: null,
}

/** Чей вход лежит в сохранённом значении браузера. */
function storedUserId(value: string | null): string | null {
  if (!value) {
    return null
  }
  try {
    const parsed = JSON.parse(value) as { user?: { id?: string } } | null
    return parsed?.user?.id ?? null
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(initialState)

  const refreshUser = useCallback(async () => {
    try {
      const user = await getCurrentUser()
      setState({
        status: user ? 'authenticated' : 'anonymous',
        user,
        errorMessage: null,
      })
    } catch (error: unknown) {
      setState({
        status: 'error',
        user: null,
        errorMessage: getErrorMessage(error),
      })
    }
  }, [])

  useEffect(() => {
    const supabase = getSupabase()

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        // Keep PROFILE_MISSING / ACCOUNT_DISABLED text after forced local sign-out.
        // Intentional logout uses full reload or refreshUser success which clears it.
        setState((prev) =>
          prev.errorMessage
            ? { status: 'error', user: null, errorMessage: prev.errorMessage }
            : { status: 'anonymous', user: null, errorMessage: null },
        )
        return
      }

      void persistAuthSession(session)
      window.setTimeout(() => {
        void refreshUser()
      }, 0)
    })

    return () => {
      data.subscription.unsubscribe()
    }
  }, [refreshUser])

  // В другой вкладке сменили учётную запись — обновляем и эту, чтобы не работать под чужим именем.
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === authStorageKey() && storedUserId(event.oldValue) !== storedUserId(event.newValue)) {
        window.location.reload()
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return <AuthContext.Provider value={{ ...state, refreshUser }}>{children}</AuthContext.Provider>
}
