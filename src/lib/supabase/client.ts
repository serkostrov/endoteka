import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import { env } from '@/config/env'
import { AppError } from '@/lib/errors'
import type { Database } from '@/types/database'

let client: SupabaseClient<Database> | null = null

/** Ключ, под которым браузер хранит текущий вход. Совпадает со стандартным ключом Supabase. */
export function authStorageKey() {
  return `sb-${new URL(env.supabaseUrl).hostname.split('.')[0]}-auth-token`
}

/** Отдельный клиент «на один раз»: не трогает текущий вход и ничего не сохраняет в браузере. */
export function createDetachedSupabase(): SupabaseClient<Database> {
  return createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: `${authStorageKey()}-detached`,
    },
  })
}

export function getSupabase(): SupabaseClient<Database> {
  if (!env.isConfigured) {
    throw new AppError('CONFIG', 'Приложение не настроено. Задайте переменные окружения Supabase.')
  }

  if (!client) {
    client = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: authStorageKey(),
      },
    })
  }

  return client
}
