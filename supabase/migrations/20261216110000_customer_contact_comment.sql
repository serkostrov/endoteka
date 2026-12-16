-- =============================================================================
-- Комментарий к контактному лицу организации (16.12.2026).
-- Новая колонка customer_contacts.comment + функция save_customer_contact.
-- get_customer_org менять не нужно: она отдаёт все колонки контакта.
-- =============================================================================

alter table public.customer_contacts add column if not exists comment text not null default '';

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

  -- Только непустые номера, не больше шести, тип mobile|landline, добавочный — только у городского.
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
    limit 6
  ) s;

  if p_contact_id is null then
    insert into public.customer_contacts (
      customer_id, last_name, first_name, middle_name, position, email, phones, comment, photo_path, sort_order, created_by
    ) values (
      p_customer_id,
      btrim(coalesce(p_data ->> 'last_name', '')),
      btrim(coalesce(p_data ->> 'first_name', '')),
      btrim(coalesce(p_data ->> 'middle_name', '')),
      btrim(coalesce(p_data ->> 'position', '')),
      btrim(coalesce(p_data ->> 'email', '')),
      clean_phones,
      btrim(coalesce(p_data ->> 'comment', '')),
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
      -- Старая открытая вкладка сайта поле не присылает — тогда комментарий не трогаем.
      comment = case when p_data ? 'comment' then btrim(coalesce(p_data ->> 'comment', '')) else comment end,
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

notify pgrst, 'reload schema';
