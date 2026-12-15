-- =============================================================================
-- Карточка организации, доработка (15.12.2026, после 20261215130000_customer_org_card.sql).
--
-- 1) Новые поля реквизитов: полное наименование, ОКВЭД, ОКТМО.
-- 2) save_customer_org_card — сохраняет весь блок «Реквизиты и адреса» разом:
--    поля из customers (сокращённое название, ИНН, КПП, ОГРН, телефон, почта, заметка)
--    через существующую update_customer (её проверки и журнал сохраняются),
--    остальное — в customer_org_details. Город и «контактное лицо» не трогаем.
-- 3) set_customer_kind — переключить «Организация / Физлицо», остальные поля как были.
-- =============================================================================

alter table public.customer_org_details
  add column if not exists full_name text not null default '',
  add column if not exists okved text not null default '',
  add column if not exists oktmo text not null default '';

create or replace function public.save_customer_org_details(p_customer_id uuid, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('customers:update') then
    raise exception 'Недостаточно прав для изменения контакта.';
  end if;
  if not exists (select 1 from public.customers where id = p_customer_id) then
    raise exception 'Организация не найдена.';
  end if;

  insert into public.customer_org_details as d (
    customer_id, full_name, director_name, director_position, okved, okpo, oktmo,
    legal_address, actual_address, postal_address, postal_same_as_actual,
    bank_name, bank_bik, bank_account, bank_corr_account, updated_by, updated_at
  ) values (
    p_customer_id,
    btrim(coalesce(p_data ->> 'full_name', '')),
    btrim(coalesce(p_data ->> 'director_name', '')),
    btrim(coalesce(p_data ->> 'director_position', '')),
    btrim(coalesce(p_data ->> 'okved', '')),
    btrim(coalesce(p_data ->> 'okpo', '')),
    btrim(coalesce(p_data ->> 'oktmo', '')),
    btrim(coalesce(p_data ->> 'legal_address', '')),
    btrim(coalesce(p_data ->> 'actual_address', '')),
    btrim(coalesce(p_data ->> 'postal_address', '')),
    coalesce((p_data ->> 'postal_same_as_actual')::boolean, false),
    btrim(coalesce(p_data ->> 'bank_name', '')),
    btrim(coalesce(p_data ->> 'bank_bik', '')),
    btrim(coalesce(p_data ->> 'bank_account', '')),
    btrim(coalesce(p_data ->> 'bank_corr_account', '')),
    auth.uid(),
    now()
  )
  on conflict (customer_id) do update set
    full_name = excluded.full_name,
    director_name = excluded.director_name,
    director_position = excluded.director_position,
    okved = excluded.okved,
    okpo = excluded.okpo,
    oktmo = excluded.oktmo,
    legal_address = excluded.legal_address,
    actual_address = excluded.actual_address,
    postal_address = excluded.postal_address,
    postal_same_as_actual = excluded.postal_same_as_actual,
    bank_name = excluded.bank_name,
    bank_bik = excluded.bank_bik,
    bank_account = excluded.bank_account,
    bank_corr_account = excluded.bank_corr_account,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;
end;
$$;

create or replace function public.save_customer_org_card(p_customer_id uuid, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.customers%rowtype;
begin
  if not public.has_permission('customers:update') then
    raise exception 'Недостаточно прав для изменения контакта.';
  end if;

  select * into c from public.customers where id = p_customer_id;
  if c.id is null then
    raise exception 'Организация не найдена.';
  end if;

  perform public.update_customer(
    p_customer_id,
    coalesce(nullif(btrim(p_data ->> 'name'), ''), c.name),
    c.kind,
    btrim(coalesce(p_data ->> 'inn', c.inn)),
    btrim(coalesce(p_data ->> 'kpp', c.kpp)),
    btrim(coalesce(p_data ->> 'ogrn', c.ogrn)),
    btrim(coalesce(p_data ->> 'phone', c.phone)),
    btrim(coalesce(p_data ->> 'email', c.email)),
    c.city,
    c.contact_name,
    coalesce(p_data ->> 'notes', c.notes)
  );

  perform public.save_customer_org_details(p_customer_id, p_data);
end;
$$;

create or replace function public.set_customer_kind(p_customer_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.customers%rowtype;
begin
  select * into c from public.customers where id = p_customer_id;
  if c.id is null then
    raise exception 'Контакт не найден.';
  end if;
  perform public.update_customer(
    p_customer_id, c.name, p_kind, c.inn, c.kpp, c.ogrn, c.phone, c.email, c.city, c.contact_name, c.notes
  );
end;
$$;

revoke all on function public.save_customer_org_card(uuid, jsonb) from public, anon;
revoke all on function public.set_customer_kind(uuid, text) from public, anon;
grant execute on function public.save_customer_org_card(uuid, jsonb) to authenticated;
grant execute on function public.set_customer_kind(uuid, text) to authenticated;

notify pgrst, 'reload schema';
