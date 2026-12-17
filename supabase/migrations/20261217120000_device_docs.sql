-- =============================================================================
-- Техническая документация модели прибора: папки, файлы, история (17.12.2026).
--
-- Документы относятся к модели, а не к серийному номеру. У модификации они общие с её моделью.
-- Смотреть — devices:read. Добавлять, переименовывать, удалять — devices:edit_models.
-- Писать комментарии и ставить задачи — devices:read + orders:comment / tasks:create.
-- Файлы — в закрытом бакете device-docs, до 50 МБ каждый.
-- =============================================================================

create table if not exists public.device_doc_folders (
  id uuid primary key default gen_random_uuid(),
  reference_item_id uuid not null references public.reference_items (id) on delete cascade,
  parent_id uuid references public.device_doc_folders (id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists device_doc_folders_item_idx on public.device_doc_folders (reference_item_id);

create table if not exists public.device_doc_files (
  id uuid primary key default gen_random_uuid(),
  reference_item_id uuid not null references public.reference_items (id) on delete cascade,
  folder_id uuid references public.device_doc_folders (id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 300),
  file_path text not null unique,
  mime_type text not null default '',
  file_size bigint not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists device_doc_files_item_idx on public.device_doc_files (reference_item_id);

create table if not exists public.device_doc_events (
  id uuid primary key default gen_random_uuid(),
  reference_item_id uuid not null references public.reference_items (id) on delete cascade,
  event_type text not null,
  actor_id uuid references public.profiles (id) on delete set null,
  summary text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  deleted_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz
);
create index if not exists device_doc_events_item_idx
  on public.device_doc_events (reference_item_id, created_at desc);

alter table public.device_doc_folders enable row level security;
alter table public.device_doc_files enable row level security;
alter table public.device_doc_events enable row level security;
-- Прямого доступа нет: всё через функции ниже.
revoke all on public.device_doc_folders from anon, authenticated;
revoke all on public.device_doc_files from anon, authenticated;
revoke all on public.device_doc_events from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('device-docs', 'device-docs', false, 52428800, null)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists device_docs_select on storage.objects;
create policy device_docs_select on storage.objects for select to authenticated
  using (bucket_id = 'device-docs' and public.has_permission('devices:read'));
drop policy if exists device_docs_insert on storage.objects;
create policy device_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'device-docs' and public.has_permission('devices:edit_models'));
drop policy if exists device_docs_delete on storage.objects;
create policy device_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'device-docs' and public.has_permission('devices:edit_models'));

-- -----------------------------------------------------------------------------
-- Служебные
-- -----------------------------------------------------------------------------
-- Модификация → её модель; модель — она сама.
create or replace function public.device_docs_owner(p_item_id uuid)
returns uuid language sql stable security definer set search_path = public
as $$
  select case when s.code = 'device_modifications' then coalesce(i.parent_id, i.id) else i.id end
  from public.reference_items i join public.reference_sets s on s.id = i.set_id
  where i.id = p_item_id and s.code in ('device_models', 'device_modifications');
$$;

create or replace function public.assert_device_docs(p_edit boolean)
returns void language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_permission('devices:read') then
    raise exception 'Недостаточно прав для технической документации.';
  end if;
  if p_edit and not public.has_permission('devices:edit_models') then
    raise exception 'Недостаточно прав, чтобы менять техническую документацию.';
  end if;
end;
$$;

create or replace function public.log_device_doc_event(p_owner uuid, p_type text, p_summary text, p_payload jsonb default '{}'::jsonb)
returns uuid language sql security definer set search_path = public
as $$
  insert into public.device_doc_events (reference_item_id, event_type, actor_id, summary, payload)
  values (p_owner, p_type, auth.uid(), p_summary, p_payload)
  returning id;
$$;

create or replace function public.device_docs_place(p_folder uuid, p_prefix text)
returns text language sql stable security definer set search_path = public
as $$
  select coalesce((select p_prefix || f.name || '»' from public.device_doc_folders f where f.id = p_folder), '');
$$;

-- -----------------------------------------------------------------------------
-- Чтение
-- -----------------------------------------------------------------------------
create or replace function public.get_device_docs(p_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  owner uuid := public.device_docs_owner(p_item_id);
begin
  perform public.assert_device_docs(false);
  if owner is null then raise exception 'Модель не найдена.'; end if;
  return jsonb_build_object(
    'owner_id', owner,
    'folders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'parent_id', f.parent_id, 'name', f.name,
        'created_by_name', coalesce(p.full_name, ''), 'created_at', f.created_at) order by lower(f.name))
      from public.device_doc_folders f left join public.profiles p on p.id = f.created_by
      where f.reference_item_id = owner), '[]'::jsonb),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'folder_id', d.folder_id, 'name', d.name, 'file_path', d.file_path,
        'mime_type', d.mime_type, 'file_size', d.file_size, 'created_by', d.created_by,
        'created_by_name', coalesce(p.full_name, ''), 'created_at', d.created_at) order by lower(d.name))
      from public.device_doc_files d left join public.profiles p on p.id = d.created_by
      where d.reference_item_id = owner), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(e.j order by e.at desc) from (
        select ev.created_at as at, jsonb_build_object(
          'id', ev.id, 'event_type', ev.event_type, 'actor_id', ev.actor_id,
          'actor_name', coalesce(p.full_name, ''), 'summary', ev.summary, 'payload', ev.payload,
          'created_at', ev.created_at, 'deleted_at', ev.deleted_at,
          'deleted_by_name', coalesce(dp.full_name, '')) as j
        from public.device_doc_events ev
        left join public.profiles p on p.id = ev.actor_id
        left join public.profiles dp on dp.id = ev.deleted_by
        where ev.reference_item_id = owner
        order by ev.created_at desc
        limit 500
      ) e), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Папки
-- -----------------------------------------------------------------------------
create or replace function public.assert_device_doc_folder_name(p_owner uuid, p_parent uuid, p_name text, p_except uuid default null)
returns void language plpgsql stable security definer set search_path = public
as $$
begin
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Укажите название папки.'; end if;
  if exists (
    select 1 from public.device_doc_folders f
    where f.reference_item_id = p_owner and f.parent_id is not distinct from p_parent
      and lower(f.name) = lower(btrim(p_name)) and f.id is distinct from p_except
  ) then
    raise exception 'Папка с таким названием здесь уже есть.';
  end if;
end;
$$;

create or replace function public.create_device_doc_folder(p_item_id uuid, p_parent_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  owner uuid := public.device_docs_owner(p_item_id);
  new_id uuid;
begin
  perform public.assert_device_docs(true);
  if owner is null then raise exception 'Модель не найдена.'; end if;
  if p_parent_id is not null and not exists (
    select 1 from public.device_doc_folders where id = p_parent_id and reference_item_id = owner
  ) then raise exception 'Папка не найдена.'; end if;
  perform public.assert_device_doc_folder_name(owner, p_parent_id, p_name);
  insert into public.device_doc_folders (reference_item_id, parent_id, name, created_by)
  values (owner, p_parent_id, btrim(p_name), auth.uid()) returning id into new_id;
  perform public.log_device_doc_event(owner, 'doc_folder_created', 'Создана папка «' || btrim(p_name) || '»');
  return new_id;
end;
$$;

create or replace function public.rename_device_doc_folder(p_folder_id uuid, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  f public.device_doc_folders%rowtype;
begin
  perform public.assert_device_docs(true);
  select * into f from public.device_doc_folders where id = p_folder_id for update;
  if f.id is null then raise exception 'Папка не найдена.'; end if;
  perform public.assert_device_doc_folder_name(f.reference_item_id, f.parent_id, p_name, f.id);
  if f.name = btrim(p_name) then return; end if;
  update public.device_doc_folders set name = btrim(p_name) where id = f.id;
  perform public.log_device_doc_event(f.reference_item_id, 'doc_folder_renamed',
    'Папка «' || f.name || '» переименована в «' || btrim(p_name) || '»');
end;
$$;

-- Удаляет папку со всем содержимым и возвращает пути файлов, чтобы убрать их из хранилища.
create or replace function public.delete_device_doc_folder(p_folder_id uuid)
returns text[] language plpgsql security definer set search_path = public
as $$
declare
  f public.device_doc_folders%rowtype;
  paths text[];
begin
  perform public.assert_device_docs(true);
  select * into f from public.device_doc_folders where id = p_folder_id for update;
  if f.id is null then raise exception 'Папка не найдена.'; end if;
  with recursive tree as (
    select id from public.device_doc_folders where id = f.id
    union all
    select c.id from public.device_doc_folders c join tree t on c.parent_id = t.id
  )
  select coalesce(array_agg(d.file_path), '{}') into paths
  from public.device_doc_files d where d.folder_id in (select id from tree);
  delete from public.device_doc_folders where id = f.id;
  perform public.log_device_doc_event(f.reference_item_id, 'doc_folder_deleted',
    'Удалена папка «' || f.name || '»' || case when cardinality(paths) > 0 then ', файлов в ней: ' || cardinality(paths) else '' end);
  return paths;
end;
$$;

-- -----------------------------------------------------------------------------
-- Файлы
-- -----------------------------------------------------------------------------
create or replace function public.register_device_doc_file(p_item_id uuid, p_folder_id uuid, p_name text, p_path text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  owner uuid := public.device_docs_owner(p_item_id);
  new_id uuid;
begin
  perform public.assert_device_docs(true);
  if owner is null then raise exception 'Модель не найдена.'; end if;
  if p_folder_id is not null and not exists (
    select 1 from public.device_doc_folders where id = p_folder_id and reference_item_id = owner
  ) then raise exception 'Папка не найдена.'; end if;
  if p_path not like owner::text || '/%' then raise exception 'Некорректный путь файла.'; end if;
  insert into public.device_doc_files (reference_item_id, folder_id, name, file_path, mime_type, file_size, created_by)
  values (owner, p_folder_id, btrim(p_name), p_path, coalesce(p_mime, ''), coalesce(p_size, 0), auth.uid())
  returning id into new_id;
  perform public.log_device_doc_event(owner, 'attachment',
    'Добавлен файл «' || btrim(p_name) || '»' || public.device_docs_place(p_folder_id, ' в папку «'),
    jsonb_build_object('attachment_id', new_id));
  return new_id;
end;
$$;

create or replace function public.rename_device_doc_file(p_file_id uuid, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  d public.device_doc_files%rowtype;
begin
  perform public.assert_device_docs(true);
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Укажите название файла.'; end if;
  select * into d from public.device_doc_files where id = p_file_id for update;
  if d.id is null then raise exception 'Файл не найден.'; end if;
  if d.name = btrim(p_name) then return; end if;
  update public.device_doc_files set name = btrim(p_name) where id = d.id;
  perform public.log_device_doc_event(d.reference_item_id, 'doc_file_renamed',
    'Файл «' || d.name || '» переименован в «' || btrim(p_name) || '»');
end;
$$;

create or replace function public.move_device_doc_file(p_file_id uuid, p_folder_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  d public.device_doc_files%rowtype;
  folder_name text;
begin
  perform public.assert_device_docs(true);
  select * into d from public.device_doc_files where id = p_file_id for update;
  if d.id is null then raise exception 'Файл не найден.'; end if;
  if d.folder_id is not distinct from p_folder_id then return; end if;
  if p_folder_id is not null then
    select f.name into folder_name from public.device_doc_folders f
    where f.id = p_folder_id and f.reference_item_id = d.reference_item_id;
    if folder_name is null then raise exception 'Папка не найдена.'; end if;
  end if;
  update public.device_doc_files set folder_id = p_folder_id where id = d.id;
  perform public.log_device_doc_event(d.reference_item_id, 'doc_file_moved',
    'Файл «' || d.name || '» перемещён ' || coalesce('в папку «' || folder_name || '»', 'в «Все файлы»'));
end;
$$;

create or replace function public.delete_device_doc_file(p_file_id uuid)
returns text language plpgsql security definer set search_path = public
as $$
declare
  d public.device_doc_files%rowtype;
begin
  perform public.assert_device_docs(true);
  select * into d from public.device_doc_files where id = p_file_id for update;
  if d.id is null then raise exception 'Файл не найден.'; end if;
  perform public.log_device_doc_event(d.reference_item_id, 'doc_file_deleted',
    'Удалён файл «' || d.name || '»' || public.device_docs_place(d.folder_id, ' из папки «'));
  delete from public.device_doc_files where id = d.id;
  return d.file_path;
end;
$$;

-- -----------------------------------------------------------------------------
-- История: комментарии и задачи
-- -----------------------------------------------------------------------------
create or replace function public.add_device_doc_comment(p_item_id uuid, p_text text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  owner uuid := public.device_docs_owner(p_item_id);
begin
  perform public.assert_device_docs(false);
  if not public.has_permission('orders:comment') then
    raise exception 'Недостаточно прав, чтобы писать в историю.';
  end if;
  if owner is null then raise exception 'Модель не найдена.'; end if;
  if btrim(coalesce(p_text, '')) = '' then raise exception 'Напишите комментарий.'; end if;
  if length(p_text) > 4000 then raise exception 'Комментарий не должен превышать 4000 символов.'; end if;
  return public.log_device_doc_event(owner, 'comment', btrim(p_text));
end;
$$;

create or replace function public.set_device_doc_comment_deleted(p_event_id uuid, p_deleted boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare
  e public.device_doc_events%rowtype;
begin
  perform public.assert_device_docs(false);
  select * into e from public.device_doc_events where id = p_event_id for update;
  if e.id is null or e.event_type <> 'comment' then raise exception 'Комментарий не найден.'; end if;
  if not (public.has_role('director') or (e.actor_id = auth.uid() and public.has_permission('orders:comment'))) then
    raise exception 'Удалить можно только свой комментарий.';
  end if;
  update public.device_doc_events
    set deleted_at = case when p_deleted then now() end,
        deleted_by = case when p_deleted then auth.uid() end
    where id = e.id;
end;
$$;

create or replace function public.link_device_doc_task(p_item_id uuid, p_task_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  owner uuid := public.device_docs_owner(p_item_id);
  task_title text;
begin
  perform public.assert_device_docs(false);
  if owner is null then raise exception 'Модель не найдена.'; end if;
  select t.title into task_title from public.tasks t where t.id = p_task_id and t.created_by = auth.uid();
  if task_title is null then raise exception 'Задача не найдена.'; end if;
  perform public.log_device_doc_event(owner, 'task_created', 'Поставлена задача: ' || task_title,
    jsonb_build_object('task_id', p_task_id, 'title', task_title));
end;
$$;

do $do$
declare
  f text;
begin
  foreach f in array array[
    'device_docs_owner(uuid)', 'assert_device_docs(boolean)', 'log_device_doc_event(uuid, text, text, jsonb)',
    'device_docs_place(uuid, text)', 'assert_device_doc_folder_name(uuid, uuid, text, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'get_device_docs(uuid)', 'create_device_doc_folder(uuid, uuid, text)', 'rename_device_doc_folder(uuid, text)',
    'delete_device_doc_folder(uuid)', 'register_device_doc_file(uuid, uuid, text, text, text, bigint)',
    'rename_device_doc_file(uuid, text)', 'move_device_doc_file(uuid, uuid)', 'delete_device_doc_file(uuid)',
    'add_device_doc_comment(uuid, text)', 'set_device_doc_comment_deleted(uuid, boolean)', 'link_device_doc_task(uuid, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end;
$do$;

notify pgrst, 'reload schema';
