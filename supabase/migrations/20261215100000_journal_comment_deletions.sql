-- =============================================================================
-- Мягкое удаление текстовых комментариев в истории заказа и истории сборки (15.12.2026).
--
-- Записи журналов (order_journal_events, order_assembly_journal_events) менять
-- нельзя — это защита истории, её не трогаем. Отметку «удалено» храним
-- в отдельной таблице: лента показывает такой комментарий зачёркнутым.
--
-- Кто может удалить: автор комментария (если у него есть право писать в журнал)
-- или пользователь с ролью «Руководитель» (director) — любой комментарий.
-- Удаляются только комментарии (event_type = 'comment'), не системные события.
-- Отмена удаления: 30 с в интерфейсе (на сервере — до 60 с), только тот, кто удалил.
-- =============================================================================

create table if not exists public.journal_comment_deletions (
  event_id uuid primary key,
  journal text not null,
  order_id uuid not null references public.orders (id) on delete cascade,
  deleted_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz not null default now(),
  constraint journal_comment_deletions_journal_check check (journal in ('order', 'assembly'))
);

create index if not exists journal_comment_deletions_order_idx
  on public.journal_comment_deletions (order_id, journal);

alter table public.journal_comment_deletions enable row level security;

-- Читать — тем, кто видит соответствующий журнал. Писать — только через функцию ниже.
drop policy if exists journal_comment_deletions_select on public.journal_comment_deletions;
create policy journal_comment_deletions_select
  on public.journal_comment_deletions
  for select
  to authenticated
  using (
    public.has_permission('orders:read')
    or (journal = 'order' and public.has_permission('diagnostics:read'))
  );

grant select on public.journal_comment_deletions to authenticated;

-- Удалить (зачеркнуть) комментарий.
create or replace function public.delete_journal_comment(
  p_journal text,
  p_event_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ev_order_id uuid;
  ev_type text;
  ev_actor uuid;
  is_director boolean;
  can_write boolean;
begin
  if auth.uid() is null then
    raise exception 'Требуется вход в систему.';
  end if;

  if p_journal = 'order' then
    select order_id, event_type, actor_id
      into ev_order_id, ev_type, ev_actor
    from public.order_journal_events
    where id = p_event_id;
  elsif p_journal = 'assembly' then
    select order_id, event_type, actor_id
      into ev_order_id, ev_type, ev_actor
    from public.order_assembly_journal_events
    where id = p_event_id;
  else
    raise exception 'Неизвестный журнал.';
  end if;

  if ev_order_id is null then
    raise exception 'Комментарий не найден.';
  end if;

  if ev_type <> 'comment' then
    raise exception 'Удалять можно только текстовые комментарии.';
  end if;

  is_director := public.has_role('director');
  can_write := public.has_permission('orders:update') or public.has_permission('orders:create');

  if not (is_director or (ev_actor = auth.uid() and can_write)) then
    raise exception 'Удалить комментарий может только его автор или руководитель.';
  end if;

  insert into public.journal_comment_deletions (event_id, journal, order_id, deleted_by)
  values (p_event_id, p_journal, ev_order_id, auth.uid())
  on conflict (event_id) do nothing;
end;
$$;

-- Отметки удаления для ленты: кто и когда удалил.
create or replace function public.list_journal_comment_deletions(
  p_journal text,
  p_order_id uuid
)
returns table (
  event_id uuid,
  deleted_by uuid,
  deleted_by_name text,
  deleted_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    d.event_id,
    d.deleted_by,
    coalesce(nullif(p.full_name, ''), p.email, '') as deleted_by_name,
    d.deleted_at
  from public.journal_comment_deletions d
  left join public.profiles p on p.id = d.deleted_by
  where d.order_id = p_order_id
    and d.journal = p_journal
    and (
      public.has_permission('orders:read')
      or (p_journal = 'order' and public.has_permission('diagnostics:read'))
    );
$$;

-- Отменить удаление (кнопка «Восстановить» с обратным отсчётом 30 с).
-- Только тот, кто удалил, и только в течение минуты (запас на медленную сеть).
create or replace function public.restore_journal_comment(
  p_journal text,
  p_event_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Требуется вход в систему.';
  end if;

  delete from public.journal_comment_deletions
  where event_id = p_event_id
    and journal = p_journal
    and deleted_by = auth.uid()
    and deleted_at > now() - interval '60 seconds';

  if not found then
    raise exception 'Время на восстановление истекло.';
  end if;
end;
$$;

revoke all on function public.delete_journal_comment(text, uuid) from public, anon;
revoke all on function public.list_journal_comment_deletions(text, uuid) from public, anon;
revoke all on function public.restore_journal_comment(text, uuid) from public, anon;
grant execute on function public.delete_journal_comment(text, uuid) to authenticated;
grant execute on function public.restore_journal_comment(text, uuid) to authenticated;
grant execute on function public.list_journal_comment_deletions(text, uuid) to authenticated;

notify pgrst, 'reload schema';
