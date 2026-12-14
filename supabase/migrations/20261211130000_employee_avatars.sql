-- =============================================================================
-- Аватары сотрудников для истории заказа (ТЗ от 11.12.2026, раздел 4.1).
--
-- Новая функция только ЧИТАЕТ: id, имя и путь к фото сотрудника.
-- Таблицы и данные не меняются. Нужна, потому что обычный пользователь
-- (инженер, менеджер) не видит чужие профили напрямую.
-- =============================================================================

create or replace function public.list_employee_avatars()
returns table (id uuid, full_name text, avatar_path text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (
    public.has_permission('orders:read')
    or public.has_permission('tasks:read')
    or public.has_permission('users:read')
  ) then
    raise exception 'Недостаточно прав.';
  end if;

  return query
  select p.id, coalesce(nullif(p.full_name, ''), p.email, '') as full_name, p.avatar_path
  from public.profiles p;
end;
$$;

revoke all on function public.list_employee_avatars() from public, anon;
grant execute on function public.list_employee_avatars() to authenticated;
