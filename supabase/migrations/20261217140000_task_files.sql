-- =============================================================================
-- Файлы в задачах: PDF, Word, Excel, фото (17.12.2026).
--
-- Видит файлы тот, кто видит задачу. Добавляет и удаляет тот, кто может её менять:
-- постановщик, исполнитель или сотрудник с правом на чужие задачи (и tasks:update).
-- Файлы — в закрытом бакете task-files, до 50 МБ; путь начинается с id задачи.
-- =============================================================================

create table if not exists public.task_files (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 300),
  file_path text not null unique,
  mime_type text not null default '',
  file_size bigint not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists task_files_task_idx on public.task_files (task_id, created_at);

alter table public.task_files enable row level security;
-- Прямого доступа нет: всё через функции ниже.
revoke all on public.task_files from anon, authenticated;

-- Доступ к файлу в хранилище по его пути «<id задачи>/…».
create or replace function public.can_access_task_file(p_path text, p_edit boolean)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare
  t public.tasks%rowtype;
begin
  select * into t from public.tasks x where x.id::text = split_part(p_path, '/', 1);
  if t.id is null then
    -- Задачу уже удалили: убрать за ней файлы может тот, кто удаляет задачи.
    return p_edit and public.has_permission('tasks:delete');
  end if;
  if p_edit then
    return public.has_permission('tasks:update') and public.can_mutate_task(t.assignee_id, t.created_by);
  end if;
  return public.has_permission('tasks:read') and public.can_view_task(t.assignee_id, t.created_by);
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-files', 'task-files', false, 52428800, null)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists task_files_select on storage.objects;
create policy task_files_select on storage.objects for select to authenticated
  using (bucket_id = 'task-files' and (public.can_access_task_file(name, false) or public.can_access_task_file(name, true)));
drop policy if exists task_files_insert on storage.objects;
create policy task_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'task-files' and public.can_access_task_file(name, true));
drop policy if exists task_files_delete on storage.objects;
create policy task_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'task-files' and public.can_access_task_file(name, true));

create or replace function public.list_task_files(p_task_id uuid)
returns table (id uuid, name text, file_path text, file_size bigint, created_by_name text, created_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_tasks_read();
  if not public.can_access_task_file(p_task_id::text, false) then
    raise exception 'Недостаточно прав для просмотра задачи.';
  end if;
  return query
  select f.id, f.name, f.file_path, f.file_size, coalesce(p.full_name, p.email, ''), f.created_at
  from public.task_files f
  left join public.profiles p on p.id = f.created_by
  where f.task_id = p_task_id
  order by f.created_at;
end;
$$;

create or replace function public.register_task_file(p_task_id uuid, p_name text, p_path text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  new_id uuid;
begin
  perform public.assert_tasks_update();
  if not exists (select 1 from public.tasks t where t.id = p_task_id) then
    raise exception 'Задача не найдена.';
  end if;
  if not public.can_access_task_file(p_task_id::text, true) then
    raise exception 'Недостаточно прав для изменения чужой или общей задачи.';
  end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Укажите название файла.'; end if;
  if p_path not like p_task_id::text || '/%' then raise exception 'Некорректный путь файла.'; end if;
  insert into public.task_files (task_id, name, file_path, mime_type, file_size, created_by)
  values (p_task_id, left(btrim(p_name), 300), p_path, coalesce(p_mime, ''), coalesce(p_size, 0), auth.uid())
  returning id into new_id;
  return new_id;
end;
$$;

-- Возвращает путь: сам файл из хранилища удаляет приложение.
create or replace function public.delete_task_file(p_file_id uuid)
returns text language plpgsql security definer set search_path = public
as $$
declare
  f public.task_files%rowtype;
begin
  perform public.assert_tasks_update();
  select * into f from public.task_files x where x.id = p_file_id;
  if f.id is null then raise exception 'Файл не найден.'; end if;
  if not public.can_access_task_file(f.task_id::text, true) then
    raise exception 'Недостаточно прав для изменения чужой или общей задачи.';
  end if;
  delete from public.task_files where id = p_file_id;
  return f.file_path;
end;
$$;

do $do$
declare
  f text;
begin
  foreach f in array array[
    'can_access_task_file(text, boolean)', 'list_task_files(uuid)',
    'register_task_file(uuid, text, text, text, bigint)', 'delete_task_file(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end;
$do$;

notify pgrst, 'reload schema';
