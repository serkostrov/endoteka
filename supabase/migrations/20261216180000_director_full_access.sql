-- =============================================================================
-- Руководитель может всё и всегда (16.12.2026).
--
-- Раньше доступ руководителя складывался из галочек, как у всех: забыли выдать новое
-- право — и он терял кнопки. Теперь роль «Руководитель» проходит любую проверку.
-- Заодно: статус заказа меняет только тот, у кого есть право «Менять статус»
-- (раньше хватало и «менять заказ», в матрице это две разные строки).
-- =============================================================================
begin;

create or replace function public.has_permission(permission_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.is_active = true
    join public.roles r on r.id = ur.role_id
    where ur.user_id = auth.uid()
      and (
        r.code = 'director'
        or exists (
          select 1
          from public.role_permissions rp
          join public.permissions p on p.id = rp.permission_id
          where rp.role_id = ur.role_id and p.code = permission_code
        )
      )
  );
$$;

create or replace function public.get_my_permissions()
returns table (code text)
language sql
stable
security definer
set search_path = public
as $$
  select p.code
  from public.permissions p
  where public.has_permission(p.code);
$$;

do $do$
declare
  src text;
  old_text text := $q$    public.has_permission('orders:change_status')
    or public.has_permission('orders:update')
$q$;
  new_text text := $q$    public.has_permission('orders:change_status')
$q$;
begin
  src := replace(pg_get_functiondef('public.change_order_status(uuid, uuid, date, date)'::regprocedure), E'\r', '');
  if position(old_text in src) > 0 then
    execute replace(src, old_text, new_text);
  elsif position(new_text in src) = 0 then
    raise exception 'В функции change_order_status не найдено место для замены.';
  end if;
end;
$do$;

do $do$
declare
  src text;
  old_text text := $q$public.has_permission('orders:change_status') or public.has_permission('orders:update')$q$;
  new_text text := $q$allowed := public.has_permission('orders:change_status')$q$;
begin
  select replace(pg_get_functiondef(p.oid), E'\r', '') into src
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'get_available_order_transitions';
  if position(old_text in src) > 0 then
    execute replace(src, 'allowed := ' || old_text, new_text);
  elsif position(new_text in src) = 0 then
    raise exception 'В функции get_available_order_transitions не найдено место для замены.';
  end if;
end;
$do$;

notify pgrst, 'reload schema';
commit;
