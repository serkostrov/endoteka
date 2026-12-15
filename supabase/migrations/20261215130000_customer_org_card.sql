-- =============================================================================
-- Карточка организации: реквизиты, адреса, банк, логотип и контактные лица (15.12.2026).
--
-- Существующую таблицу customers и её функции (create_customer, update_customer…)
-- НЕ меняем: ИНН, КПП, ОГРН, телефон, почта остаются там.
-- Новое — в двух таблицах:
--   customer_org_details — одна строка на организацию: директор, ОКПО, адреса, банк, логотип;
--   customer_contacts    — контактные лица организации (только внутри неё, в общий список не попадают).
-- Читать — у кого customers:read. Менять — у кого customers:update (через функции ниже).
-- Картинки (логотип, фото контактов) — в новом бакете customer-media.
-- =============================================================================

create table if not exists public.customer_org_details (
  customer_id uuid primary key references public.customers (id) on delete cascade,
  director_name text not null default '',
  director_position text not null default '',
  okpo text not null default '',
  legal_address text not null default '',
  actual_address text not null default '',
  postal_address text not null default '',
  postal_same_as_actual boolean not null default false,
  bank_name text not null default '',
  bank_bik text not null default '',
  bank_account text not null default '',
  bank_corr_account text not null default '',
  logo_path text,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.customer_contacts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  last_name text not null default '',
  first_name text not null default '',
  middle_name text not null default '',
  position text not null default '',
  email text not null default '',
  -- До трёх телефонов: [{"type":"mobile"|"landline","number":"…","ext":"…"}]
  phones jsonb not null default '[]'::jsonb,
  photo_path text,
  sort_order integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_contacts_phones_check check (
    jsonb_typeof(phones) = 'array' and jsonb_array_length(phones) <= 3
  ),
  constraint customer_contacts_name_check check (
    btrim(last_name || first_name || middle_name) <> ''
  )
);

create index if not exists customer_contacts_customer_idx
  on public.customer_contacts (customer_id, sort_order, created_at);

alter table public.customer_org_details enable row level security;
alter table public.customer_contacts enable row level security;

drop policy if exists customer_org_details_select on public.customer_org_details;
create policy customer_org_details_select on public.customer_org_details
  for select to authenticated using (public.has_permission('customers:read'));

drop policy if exists customer_contacts_select on public.customer_contacts;
create policy customer_contacts_select on public.customer_contacts
  for select to authenticated using (public.has_permission('customers:read'));

grant select on public.customer_org_details to authenticated;
grant select on public.customer_contacts to authenticated;

-- Сохранить реквизиты организации (все поля разом).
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
    customer_id, director_name, director_position, okpo,
    legal_address, actual_address, postal_address, postal_same_as_actual,
    bank_name, bank_bik, bank_account, bank_corr_account, updated_by, updated_at
  ) values (
    p_customer_id,
    btrim(coalesce(p_data ->> 'director_name', '')),
    btrim(coalesce(p_data ->> 'director_position', '')),
    btrim(coalesce(p_data ->> 'okpo', '')),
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
    director_name = excluded.director_name,
    director_position = excluded.director_position,
    okpo = excluded.okpo,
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

-- Логотип организации (путь в бакете customer-media; null — убрать). Возвращает старый путь.
create or replace function public.set_customer_logo(p_customer_id uuid, p_path text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  old_path text;
begin
  if not public.has_permission('customers:update') then
    raise exception 'Недостаточно прав для изменения контакта.';
  end if;
  if p_path is not null and p_path not like p_customer_id::text || '/%' then
    raise exception 'Неверный путь к файлу.';
  end if;

  select logo_path into old_path from public.customer_org_details where customer_id = p_customer_id;

  insert into public.customer_org_details (customer_id, logo_path, updated_by, updated_at)
  values (p_customer_id, p_path, auth.uid(), now())
  on conflict (customer_id) do update
    set logo_path = excluded.logo_path, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  return old_path;
end;
$$;

-- Создать (p_contact_id = null) или изменить контактное лицо. Возвращает id.
create or replace function public.save_customer_contact(p_customer_id uuid, p_contact_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  result_id uuid;
  clean_phones jsonb;
begin
  if not public.has_permission('customers:update') then
    raise exception 'Недостаточно прав для изменения контакта.';
  end if;
  if not exists (select 1 from public.customers where id = p_customer_id) then
    raise exception 'Организация не найдена.';
  end if;

  -- Только непустые номера, не больше трёх, тип mobile|landline, добавочный — только у городского.
  select coalesce(jsonb_agg(jsonb_build_object(
           'type', case when p ->> 'type' = 'landline' then 'landline' else 'mobile' end,
           'number', btrim(p ->> 'number'),
           'ext', case when p ->> 'type' = 'landline' then btrim(coalesce(p ->> 'ext', '')) else '' end
         )), '[]'::jsonb)
    into clean_phones
  from (
    select p
    from jsonb_array_elements(coalesce(p_data -> 'phones', '[]'::jsonb)) as p
    where btrim(coalesce(p ->> 'number', '')) <> ''
    limit 3
  ) s;

  if p_contact_id is null then
    insert into public.customer_contacts (
      customer_id, last_name, first_name, middle_name, position, email, phones, photo_path, sort_order, created_by
    ) values (
      p_customer_id,
      btrim(coalesce(p_data ->> 'last_name', '')),
      btrim(coalesce(p_data ->> 'first_name', '')),
      btrim(coalesce(p_data ->> 'middle_name', '')),
      btrim(coalesce(p_data ->> 'position', '')),
      btrim(coalesce(p_data ->> 'email', '')),
      clean_phones,
      nullif(p_data ->> 'photo_path', ''),
      (select coalesce(max(sort_order), 0) + 1 from public.customer_contacts where customer_id = p_customer_id),
      auth.uid()
    )
    returning id into result_id;
  else
    update public.customer_contacts set
      last_name = btrim(coalesce(p_data ->> 'last_name', '')),
      first_name = btrim(coalesce(p_data ->> 'first_name', '')),
      middle_name = btrim(coalesce(p_data ->> 'middle_name', '')),
      position = btrim(coalesce(p_data ->> 'position', '')),
      email = btrim(coalesce(p_data ->> 'email', '')),
      phones = clean_phones,
      photo_path = nullif(p_data ->> 'photo_path', ''),
      updated_at = now()
    where id = p_contact_id and customer_id = p_customer_id
    returning id into result_id;

    if result_id is null then
      raise exception 'Контакт не найден.';
    end if;
  end if;

  return result_id;
end;
$$;

create or replace function public.delete_customer_contact(p_contact_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  old_photo text;
begin
  if not public.has_permission('customers:update') then
    raise exception 'Недостаточно прав для изменения контакта.';
  end if;
  delete from public.customer_contacts where id = p_contact_id returning photo_path into old_photo;
  return old_photo;
end;
$$;

-- Всё для карточки одним запросом: реквизиты и контакты.
create or replace function public.get_customer_org(p_customer_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.has_permission('customers:read') then null else jsonb_build_object(
    'details', (select to_jsonb(d) from public.customer_org_details d where d.customer_id = p_customer_id),
    'contacts', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.sort_order, c.created_at)
      from public.customer_contacts c
      where c.customer_id = p_customer_id
    ), '[]'::jsonb)
  ) end;
$$;

revoke all on function public.get_customer_org(uuid) from public, anon;
grant execute on function public.get_customer_org(uuid) to authenticated;
revoke all on function public.save_customer_org_details(uuid, jsonb) from public, anon;
revoke all on function public.set_customer_logo(uuid, text) from public, anon;
revoke all on function public.save_customer_contact(uuid, uuid, jsonb) from public, anon;
revoke all on function public.delete_customer_contact(uuid) from public, anon;
grant execute on function public.save_customer_org_details(uuid, jsonb) to authenticated;
grant execute on function public.set_customer_logo(uuid, text) to authenticated;
grant execute on function public.save_customer_contact(uuid, uuid, jsonb) to authenticated;
grant execute on function public.delete_customer_contact(uuid) to authenticated;

-- Бакет для логотипов и фото контактов. Публичный на чтение (как аватары сотрудников),
-- пути вида <customer_id>/<случайное имя>. Загружать/удалять — у кого customers:update.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-media', 'customer-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/jpg'])
on conflict (id) do nothing;

drop policy if exists customer_media_select on storage.objects;
create policy customer_media_select on storage.objects
  for select to authenticated
  using (bucket_id = 'customer-media');

drop policy if exists customer_media_insert on storage.objects;
create policy customer_media_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'customer-media' and public.has_permission('customers:update'));

drop policy if exists customer_media_update on storage.objects;
create policy customer_media_update on storage.objects
  for update to authenticated
  using (bucket_id = 'customer-media' and public.has_permission('customers:update'))
  with check (bucket_id = 'customer-media' and public.has_permission('customers:update'));

drop policy if exists customer_media_delete on storage.objects;
create policy customer_media_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'customer-media' and public.has_permission('customers:update'));

notify pgrst, 'reload schema';
