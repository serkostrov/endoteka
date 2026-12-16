-- =============================================================================
-- Город в реквизитах организации (16.12.2026).
-- Колонка customers.city уже есть. Меняется только save_customer_org_card:
-- раньше город всегда оставался прежним, теперь сохраняется из карточки.
-- Если старая вкладка сайта поле не прислала — город не трогаем.
-- =============================================================================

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
    btrim(coalesce(p_data ->> 'city', c.city)),
    c.contact_name,
    coalesce(p_data ->> 'notes', c.notes)
  );

  perform public.save_customer_org_details(p_customer_id, p_data);
end;
$$;

notify pgrst, 'reload schema';
