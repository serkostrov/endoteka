-- =============================================================================
-- Закрытое хранилище ключей внешних сервисов (15.12.2026). Первый ключ — DaData.
--
-- Таблицу НЕ видят ни сайт, ни сотрудники: RLS включён, политик нет, права у anon и
-- authenticated отозваны. Читает только серверная функция dadata-party (служебный ключ).
-- Ключ вносит владелец сам командой psql — в чат и в код ключ не попадает.
--   insert into public.integration_secrets (name, value) values ('dadata_api_key', '<ключ>')
--   on conflict (name) do update set value = excluded.value, updated_at = now();
-- =============================================================================

create table if not exists public.integration_secrets (
  name text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table public.integration_secrets enable row level security;

revoke all on public.integration_secrets from public, anon, authenticated;
grant select on public.integration_secrets to service_role;
