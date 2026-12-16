-- =============================================================================
-- Карточка клиента: все заказы вместо последних 50 (16.12.2026).
-- Меняется только функция get_customer_card: заказы и приходы — без лимита,
-- история — до 500 записей. Данные и права не меняются.
-- =============================================================================

create or replace function public.get_customer_card(target_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  payload jsonb;
  customer_name text;
  receipts jsonb := '[]'::jsonb;
begin
  if not (public.has_permission('customers:read') or public.has_permission('orders:read')) then
    raise exception 'Недостаточно прав.';
  end if;

  select jsonb_build_object(
    'id', c.id,
    'kind', c.kind,
    'name', c.name,
    'inn', c.inn,
    'kpp', c.kpp,
    'ogrn', c.ogrn,
    'phone', c.phone,
    'email', c.email,
    'city', c.city,
    'contact_name', c.contact_name,
    'notes', c.notes,
    'is_active', c.is_active,
    'created_at', c.created_at,
    'updated_at', c.updated_at
  ),
    c.name
  into payload, customer_name
  from public.customers c
  where c.id = target_customer_id;

  if payload is null then
    return null;
  end if;

  if public.has_permission('inventory:read') or public.has_permission('inventory:receive') then
    select coalesce(
      jsonb_agg(jsonb_build_object(
        'id', r.id,
        'supplier', r.supplier,
        'receipt_date', r.receipt_date,
        'notes', r.notes,
        'created_at', r.created_at,
        'actor_name', coalesce(p.full_name, ''),
        'line_count', r.line_count,
        'total_quantity', r.total_quantity
      ) order by r.created_at desc),
      '[]'::jsonb
    )
    into receipts
    from (
      select
        rec.id,
        rec.supplier,
        rec.receipt_date,
        rec.notes,
        rec.created_at,
        rec.created_by,
        count(m.id) as line_count,
        coalesce(sum(m.quantity), 0) as total_quantity
      from public.inventory_receipts rec
      left join public.inventory_movements m
        on m.reference_type = 'receipt'
       and m.reference_id = rec.id
       and m.movement_type = 'receipt'
      where rec.hidden_at is null
        and (
          rec.supplier_id = target_customer_id
          or (
            rec.supplier_id is null
            and lower(btrim(rec.supplier)) = lower(btrim(customer_name))
          )
        )
      group by rec.id
      order by rec.created_at desc
    ) r
    left join public.profiles p on p.id = r.created_by;
  end if;

  return jsonb_build_object(
    'customer', payload,
    'devices', coalesce(
      (
        select jsonb_agg(item order by item ->> 'serial_number')
        from (
          select distinct on (d.id) jsonb_build_object(
            'id', d.id,
            'serial_number', d.serial_number,
            'label', coalesce(li.label, d.serial_number),
            'group_name', coalesce(li.group_name, ''),
            'brand_name', coalesce(li.brand_name, ''),
            'model_name', coalesce(li.model_name, '')
          ) as item
          from public.devices d
          left join public.device_list_items li on li.id = d.id
          where d.customer_id = target_customer_id
            or exists (
              select 1 from public.orders o
              where o.customer_id = target_customer_id and o.device_id = d.id
            )
          order by d.id, d.serial_number
        ) devices
      ),
      '[]'::jsonb
    ),
    'orders', coalesce(
      (
        select jsonb_agg(jsonb_build_object(
          'id', o.id,
          'number', o.number,
          'serial_number', o.serial_number,
          'device_label', o.device_label,
          'status_name', o.status_name,
          'status_code', o.status_code,
          'created_at', o.created_at
        ) order by o.created_at desc)
        from (
          select *
          from public.order_list_items
          where customer_id = target_customer_id
        ) o
      ),
      '[]'::jsonb
    ),
    'receipts', coalesce(receipts, '[]'::jsonb),
    'history', coalesce(
      (
        select jsonb_agg(jsonb_build_object(
          'id', e.id,
          'action', e.action,
          'actor_name', coalesce(p.full_name, p.email, ''),
          'metadata', e.metadata,
          'created_at', e.created_at
        ) order by e.created_at desc)
        from (
          select *
          from public.audit_events
          where entity_type = 'customer' and entity_id = target_customer_id::text
          order by created_at desc
          limit 500
        ) e
        left join public.profiles p on p.id = e.actor_id
      ),
      '[]'::jsonb
    )
  );
end;
$$;

notify pgrst, 'reload schema';
