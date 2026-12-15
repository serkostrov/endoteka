-- =============================================================================
-- Подзадачи внутри задачи (15.12.2026).
--
-- Таблица task_subtasks: пункты, которые нужно выполнить в рамках задачи.
-- Читать — у кого есть право tasks:read (как сами задачи).
-- Менять (добавить, переименовать, отметить, удалить) — те же, кто может менять
-- саму задачу: tasks:update и can_mutate_task (исполнитель, автор или «управлять чужими»).
-- Сами задачи (таблица tasks) не меняются.
-- =============================================================================

create table if not exists public.task_subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  title text not null,
  done boolean not null default false,
  position integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  done_by uuid references public.profiles (id) on delete set null,
  done_at timestamptz,
  constraint task_subtasks_title_check check (char_length(btrim(title)) between 1 and 500)
);

create index if not exists task_subtasks_task_idx
  on public.task_subtasks (task_id, position, created_at);

alter table public.task_subtasks enable row level security;

drop policy if exists task_subtasks_select on public.task_subtasks;
create policy task_subtasks_select
  on public.task_subtasks
  for select
  to authenticated
  using (public.has_permission('tasks:read'));

grant select on public.task_subtasks to authenticated;

-- Проверка: можно ли менять подзадачи этой задачи.
create or replace function public.assert_task_subtasks_mutable(p_task_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t public.tasks%rowtype;
begin
  perform public.assert_tasks_update();

  select * into t from public.tasks where id = p_task_id;
  if t.id is null then
    raise exception 'Задача не найдена.';
  end if;

  if not public.can_mutate_task(t.assignee_id, t.created_by) then
    raise exception 'Недостаточно прав для изменения чужой или общей задачи.';
  end if;
end;
$$;

create or replace function public.add_task_subtask(p_task_id uuid, p_title text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
  next_pos integer;
begin
  perform public.assert_task_subtasks_mutable(p_task_id);

  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Введите текст подзадачи.';
  end if;

  select coalesce(max(position), 0) + 1 into next_pos
  from public.task_subtasks where task_id = p_task_id;

  insert into public.task_subtasks (task_id, title, position, created_by)
  values (p_task_id, btrim(p_title), next_pos, auth.uid())
  returning id into new_id;

  return new_id;
end;
$$;

create or replace function public.update_task_subtask(p_subtask_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_task uuid;
begin
  select task_id into owner_task from public.task_subtasks where id = p_subtask_id;
  if owner_task is null then
    raise exception 'Подзадача не найдена.';
  end if;
  perform public.assert_task_subtasks_mutable(owner_task);

  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Введите текст подзадачи.';
  end if;

  update public.task_subtasks set title = btrim(p_title) where id = p_subtask_id;
end;
$$;

create or replace function public.set_task_subtask_done(p_subtask_id uuid, p_done boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_task uuid;
begin
  select task_id into owner_task from public.task_subtasks where id = p_subtask_id;
  if owner_task is null then
    raise exception 'Подзадача не найдена.';
  end if;
  perform public.assert_task_subtasks_mutable(owner_task);

  update public.task_subtasks
  set done = coalesce(p_done, false),
      done_by = case when coalesce(p_done, false) then auth.uid() else null end,
      done_at = case when coalesce(p_done, false) then now() else null end
  where id = p_subtask_id;
end;
$$;

create or replace function public.delete_task_subtask(p_subtask_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_task uuid;
begin
  select task_id into owner_task from public.task_subtasks where id = p_subtask_id;
  if owner_task is null then
    return;
  end if;
  perform public.assert_task_subtasks_mutable(owner_task);

  delete from public.task_subtasks where id = p_subtask_id;
end;
$$;

-- Подзадачи одной задачи, по порядку.
create or replace function public.list_task_subtasks(p_task_id uuid)
returns table (id uuid, title text, done boolean, item_position integer, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.title, s.done, s.position, s.created_at
  from public.task_subtasks s
  where s.task_id = p_task_id
    and public.has_permission('tasks:read')
  order by s.position, s.created_at;
$$;

-- Для списка задач: сколько подзадач всего и сколько выполнено (только задачи с подзадачами).
create or replace function public.list_task_subtask_counts()
returns table (task_id uuid, total integer, done integer)
language sql
stable
security definer
set search_path = public
as $$
  select s.task_id, count(*)::integer, count(*) filter (where s.done)::integer
  from public.task_subtasks s
  where public.has_permission('tasks:read')
  group by s.task_id;
$$;

revoke all on function public.assert_task_subtasks_mutable(uuid) from public, anon;
revoke all on function public.add_task_subtask(uuid, text) from public, anon;
revoke all on function public.update_task_subtask(uuid, text) from public, anon;
revoke all on function public.set_task_subtask_done(uuid, boolean) from public, anon;
revoke all on function public.delete_task_subtask(uuid) from public, anon;
revoke all on function public.list_task_subtask_counts() from public, anon;
revoke all on function public.list_task_subtasks(uuid) from public, anon;
grant execute on function public.list_task_subtasks(uuid) to authenticated;
grant execute on function public.add_task_subtask(uuid, text) to authenticated;
grant execute on function public.update_task_subtask(uuid, text) to authenticated;
grant execute on function public.set_task_subtask_done(uuid, boolean) to authenticated;
grant execute on function public.delete_task_subtask(uuid) to authenticated;
grant execute on function public.list_task_subtask_counts() to authenticated;

notify pgrst, 'reload schema';
