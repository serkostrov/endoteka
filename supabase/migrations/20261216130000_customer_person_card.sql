-- =============================================================================
-- Карточка физлица и связи «человек — компания» (16.12.2026).
--
-- 1) customer_org_details.phones — до 6 телефонов человека (тип, номер, добавочный).
--    Первый номер всегда совпадает с customers.phone: по нему работают список, поиск и заказы.
--    Адрес, банк и фото берём из тех же колонок, что и у организации.
-- 2) customer_links — связи: один человек может быть связан с несколькими компаниями,
--    у каждой связи своя роль («Врач», «Закупки», «Владелец»…).
-- 3) get_customer_org дополнительно отдаёт связи: для человека — компании, для компании — людей.
-- Читать — customers:read. Менять — customers:update (через функции ниже).
-- =============================================================================

alter table public.customer_org_details
  add column if not exists phones jsonb not null default '[]'::jsonb;

alter table public.customer_org_details drop constraint if exists customer_org_details_phones_check;
alter table public.customer_org_details
  add constraint customer_org_details_phones_check check (
    jsonb_typeof(phones) = 'array' and jsonb_array_length(phones) <= 6
  );

create table if not exists public.customer_links (
  person_id uuid not null references public.customers (id) on delete cascade,
  org_id uuid not null references public.customers (id) on delete cascade,
  role text not null default '',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (person_id, org_id),
  constraint customer_links_self_check check (person_id <> org_id)
);

create index if not exists customer_links_org_idx on public.customer_links (org_id);

alter table public.customer_links enable row level security;

drop policy if exists customer_links_select on public.customer_links;
create policy customer_links_select on public.customer_links
  for select to authenticated using (public.has_permission('customers:read'));

revoke all on public.customer_links from anon, authenticated;
grant select on public.customer_links to authenticated;

-- Сохранить блок «Данные и адреса» физлица. Реквизиты организации (КПП, ОКВЭД, руководитель…) не трогаем.
create or replace function public.save_customer_person_card(p_customer_id uuid, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.customers%rowtype;
  clean_phones jsonb;
begin
  if not public.has_permission('customers:update') then
    raise exception 'Недостаточно прав для изменения контакта.';
  end if;

  select * into c from public.customers where id = p_customer_id;
  if c.id is null then
    raise exception 'Контакт не найден.';
  end if;

  -- Только непустые номера по порядку, не больше шести; добавочный — только у городского.
  select coalesce(jsonb_agg(jsonb_build_object(
           'type', case when p ->> 'type' = 'landline' then 'landline' else 'mobile' end,
           'number', btrim(p ->> 'number'),
           'ext', case when p ->> 'type' = 'landline' then btrim(coalesce(p ->> 'ext', '')) else '' end
         ) order by n), '[]'::jsonb)
    into clean_phones
  from (
    select p, n
    from jsonb_array_elements(coalesce(p_data -> 'phones', '[]'::jsonb)) with ordinality as t (p, n)
    where btrim(coalesce(p ->> 'number', '')) <> ''
    order by n
    limit 6
  ) s;

  perform public.update_customer(
    p_customer_id,
    coalesce(nullif(btrim(p_data ->> 'name'), ''), c.name),
    c.kind,
    btrim(coalesce(p_data ->> 'inn', c.inn)),
    c.kpp,
    btrim(coalesce(p_data ->> 'ogrn', c.ogrn)),
    coalesce(clean_phones -> 0 ->> 'number', ''),
    btrim(coalesce(p_data ->> 'email', c.email)),
    btrim(coalesce(p_data ->> 'city', c.city)),
    btrim(coalesce(p_data ->> 'contact_name', c.contact_name)),
    coalesce(p_data ->> 'notes', c.notes)
  );

  insert into public.customer_org_details (
    customer_id, phones, actual_address, postal_address, postal_same_as_actual,
    bank_name, bank_bik, bank_account, bank_corr_account, updated_by, updated_at
  ) values (
    p_customer_id,
    clean_phones,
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
    phones = excluded.phones,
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

-- Связать человека с компанией или изменить роль в уже существующей связи.
create or replace function public.save_customer_link(p_person_id uuid, p_org_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('customers:update') then
    raise exception 'Недостаточно прав для изменения контакта.';
  end if;

  if not exists (
    select 1 from public.customer_links where person_id = p_person_id and org_id = p_org_id
  ) then
    if not exists (select 1 from public.customers where id = p_person_id and kind = 'individual') then
      raise exception 'Связать можно только физлицо.';
    end if;
    if not exists (select 1 from public.customers where id = p_org_id and kind = 'organization') then
      raise exception 'Связать можно только с организацией.';
    end if;
  end if;

  insert into public.customer_links (person_id, org_id, role, created_by)
  values (p_person_id, p_org_id, btrim(coalesce(p_role, '')), auth.uid())
  on conflict (person_id, org_id) do update set role = excluded.role;
end;
$$;

-- Убрать связь. Сами карточки человека и компании остаются.
create or replace function public.delete_customer_link(p_person_id uuid, p_org_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('customers:update') then
    raise exception 'Недостаточно прав для изменения контакта.';
  end if;
  delete from public.customer_links where person_id = p_person_id and org_id = p_org_id;
end;
$$;

-- Всё для карточки одним запросом: реквизиты, контакты и связи (другая сторона каждой связи).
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
    ), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'person_id', l.person_id,
        'org_id', l.org_id,
        'role', l.role,
        'other_id', o.id,
        'other_kind', o.kind,
        'other_name', o.name,
        'other_phone', o.phone,
        'other_city', o.city,
        'other_image', od.logo_path
      ) order by l.created_at, o.name)
      from public.customer_links l
      join public.customers o
        on o.id = case when l.person_id = p_customer_id then l.org_id else l.person_id end
      left join public.customer_org_details od on od.customer_id = o.id
      where l.person_id = p_customer_id or l.org_id = p_customer_id
    ), '[]'::jsonb)
  ) end;
$$;

revoke all on function public.save_customer_person_card(uuid, jsonb) from public, anon;
revoke all on function public.save_customer_link(uuid, uuid, text) from public, anon;
revoke all on function public.delete_customer_link(uuid, uuid) from public, anon;
grant execute on function public.save_customer_person_card(uuid, jsonb) to authenticated;
grant execute on function public.save_customer_link(uuid, uuid, text) to authenticated;
grant execute on function public.delete_customer_link(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
