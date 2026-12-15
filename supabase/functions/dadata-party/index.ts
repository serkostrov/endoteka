import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.112.4'

/**
 * dadata-party (15.12.2026): реквизиты организации по ИНН/ОГРН и банк по БИК из DaData.
 * Ключ DaData — в таблице integration_secrets (name = 'dadata_api_key'), читается служебным ключом.
 * Вызвать может только сотрудник с правом customers:update.
 * Тело запроса: { inn?: string, bik?: string }.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const DADATA_URL = 'https://suggestions.dadata.ru/suggestions/api/4_1/rs/findById'

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const authHeader = request.headers.get('Authorization')

    if (!authHeader) {
      return jsonResponse({ error: 'Требуется авторизация.' }, 401)
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: allowed, error: permissionError } = await userClient.rpc('has_permission', {
      permission_code: 'customers:update',
    })
    if (permissionError || allowed !== true) {
      return jsonResponse({ error: 'Недостаточно прав для изменения контакта.' }, 403)
    }

    const body = (await request.json().catch(() => ({}))) as { inn?: string; bik?: string }
    const inn = (body.inn ?? '').replace(/\D/g, '')
    const bik = (body.bik ?? '').replace(/\D/g, '')
    if (!inn && !bik) {
      return jsonResponse({ error: 'Укажите ИНН (или БИК банка).' }, 400)
    }
    if (inn && ![10, 12, 13, 15].includes(inn.length)) {
      return jsonResponse({ error: 'ИНН — 10 или 12 цифр (или ОГРН — 13/15).' }, 400)
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey)
    const { data: secret } = await adminClient
      .from('integration_secrets')
      .select('value')
      .eq('name', 'dadata_api_key')
      .maybeSingle()
    const token = (secret?.value ?? '').trim()
    if (!token) {
      return jsonResponse({ error: 'Ключ DaData не задан. Обратитесь к администратору.' }, 400)
    }

    const result: Record<string, unknown> = {}

    if (inn) {
      const party = await findById(token, 'party', { query: inn, branch_type: 'MAIN', count: 1 })
      const d = party?.data as Record<string, any> | undefined
      if (!d) {
        return jsonResponse({ error: 'Организация с таким ИНН не найдена.' }, 404)
      }
      result.party = {
        shortName: d.name?.short_with_opf ?? party?.value ?? '',
        fullName: d.name?.full_with_opf ?? '',
        inn: d.inn ?? '',
        kpp: d.kpp ?? '',
        ogrn: d.ogrn ?? '',
        okved: d.okved ?? '',
        okpo: d.okpo ?? '',
        oktmo: d.oktmo ?? '',
        directorName: d.management?.name ?? '',
        directorPosition: d.management?.post ?? '',
        legalAddress: d.address?.unrestricted_value ?? d.address?.value ?? '',
        status: d.state?.status ?? '',
      }
    }

    if (bik) {
      const bank = await findById(token, 'bank', { query: bik, count: 1 })
      const b = bank?.data as Record<string, any> | undefined
      if (b) {
        result.bank = {
          name: b.name?.payment ?? bank?.value ?? '',
          bik: b.bic ?? bik,
          corrAccount: b.correspondent_account ?? '',
        }
      }
    }

    return jsonResponse(result, 200)
  } catch (cause) {
    const message = cause instanceof Error ? cause.message.slice(0, 300) : ''
    return jsonResponse({ error: message || 'Не удалось получить данные из DaData.' }, 500)
  }
})

async function findById(token: string, kind: 'party' | 'bank', payload: Record<string, unknown>) {
  const response = await fetch(`${DADATA_URL}/${kind}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Token ${token}`,
    },
    body: JSON.stringify(payload),
  })
  if (response.status === 401 || response.status === 403) {
    throw new Error('DaData не принимает ключ: проверьте ключ и подтверждение почты.')
  }
  if (response.status === 429) {
    throw new Error('Превышен лимит запросов DaData на сегодня.')
  }
  if (!response.ok) {
    throw new Error(`DaData ответила ошибкой ${response.status}.`)
  }
  const json = (await response.json()) as { suggestions?: Array<{ value?: string; data?: unknown }> }
  return json.suggestions?.[0] ?? null
}

function jsonResponse(payload: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
