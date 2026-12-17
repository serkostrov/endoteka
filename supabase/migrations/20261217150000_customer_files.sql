-- =============================================================================
-- Файлы контактов и Word/Excel в сборке (17.12.2026).
--
-- 1. Вкладка «Файлы» у организаций и людей: папки, файлы, история — как техническая
--    документация модели. Смотреть — customers:read, менять — customers:update,
--    писать комментарии — customers:read + orders:comment.
-- 2. В историю сборки можно прикрепить те же файлы, что и в историю заказа.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Сборка: Word и Excel
-- -----------------------------------------------------------------------------
alter table public.order_assembly_attachments drop constraint if exists order_assembly_attachments_kind_check;
alter table public.order_assembly_attachments add constraint order_assembly_attachments_kind_check
  check (kind in ('photo', 'pdf', 'file', 'url'));
alter table public.order_assembly_attachments drop constraint if exists order_assembly_attachments_payload;
alter table public.order_assembly_attachments add constraint order_assembly_attachments_payload check (
  (kind = 'url' and url is not null and file_path is null)
  or (kind in ('photo', 'pdf', 'file') and file_path is not null)
);

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]
where id = 'order-assembly-attachments';

CREATE OR REPLACE FUNCTION public.register_order_assembly_file(target_order_id uuid, file_path text, file_name text, mime_type text, file_size bigint, caption text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  result_id uuid;
  kind text;
  normalized_path text;
  stored_name text;
begin
  perform public.assert_order_access(target_order_id);
  if not public.has_permission('orders:comment') then
    raise exception 'Недостаточно прав для добавления файла.';
  end if;

  if not exists (select 1 from public.orders where id = target_order_id) then
    raise exception 'Заказ не найден.';
  end if;

  normalized_path := btrim(coalesce(file_path, ''));
  if normalized_path ~ '\.\.|//' or normalized_path not like target_order_id::text || '/%' then
    raise exception 'Некорректный путь файла.';
  end if;
  if strpos(substr(normalized_path, length(target_order_id::text) + 2), '/') > 0 then
    raise exception 'Некорректный путь файла.';
  end if;

  if file_size is null or file_size < 0 or file_size > 5368709120 then
    raise exception 'Размер файла превышает допустимый.';
  end if;

  if mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/jpg') then
    kind := 'photo';
  elsif mime_type = 'application/pdf' then
    kind := 'pdf';
  elsif mime_type in (
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) then
    kind := 'file';
  else
    raise exception 'Можно загрузить фото, PDF, Word или Excel. Видео добавляйте ссылкой.';
  end if;

  stored_name := left(btrim(coalesce(file_name, 'file')), 200);

  insert into public.order_assembly_attachments (
    order_id, kind, file_path, file_name, mime_type, file_size, caption, created_by
  )
  values (
    target_order_id,
    kind,
    normalized_path,
    stored_name,
    mime_type,
    file_size,
    btrim(coalesce(caption, '')),
    auth.uid()
  )
  returning id into result_id;

  insert into public.order_assembly_journal_events (order_id, event_type, actor_id, summary, payload)
  values (
    target_order_id,
    'attachment',
    auth.uid(),
    'Добавлен файл: ' || left(stored_name, 120),
    jsonb_build_object(
      'attachment_id', result_id,
      'kind', kind,
      'file_name', stored_name,
      'mime_type', mime_type
    )
  );

  return result_id;
end;
$function$;

-- -----------------------------------------------------------------------------
-- Файлы контакта
-- -----------------------------------------------------------------------------
create table if not exists public.customer_doc_folders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  parent_id uuid references public.customer_doc_folders (id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists customer_doc_folders_item_idx on public.customer_doc_folders (customer_id);

create table if not exists public.customer_doc_files (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  folder_id uuid references public.customer_doc_folders (id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 300),
  file_path text not null unique,
  mime_type text not null default '',
  file_size bigint not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists customer_doc_files_item_idx on public.customer_doc_files (customer_id);

create table if not exists public.customer_doc_events (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  event_type text not null,
  actor_id uuid references public.profiles (id) on delete set null,
  summary text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  deleted_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz
);
create index if not exists customer_doc_events_item_idx
  on public.customer_doc_events (customer_id, created_at desc);

alter table public.customer_doc_folders enable row level security;
alter table public.customer_doc_files enable row level security;
alter table public.customer_doc_events enable row level security;
-- Прямого доступа нет: всё через функции ниже.
revoke all on public.customer_doc_folders from anon, authenticated;
revoke all on public.customer_doc_files from anon, authenticated;
revoke all on public.customer_doc_events from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-files', 'customer-files', false, 52428800, null)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists customer_docs_select on storage.objects;
create policy customer_docs_select on storage.objects for select to authenticated
  using (bucket_id = 'customer-files' and public.has_permission('customers:read'));
drop policy if exists customer_docs_insert on storage.objects;
create policy customer_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'customer-files' and public.has_permission('customers:update'));
drop policy if exists customer_docs_delete on storage.objects;
create policy customer_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'customer-files' and (public.has_permission('customers:update') or public.has_permission('customers:delete')));

-- Задача, поставленная в истории файлов, помнит контакт.
create table if not exists public.task_customers (
  task_id uuid primary key references public.tasks (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists task_customers_customer_idx on public.task_customers (customer_id);
alter table public.task_customers enable row level security;
revoke all on public.task_customers from anon, authenticated;

create or replace function public.list_task_customers(p_task_ids uuid[])
returns table (task_id uuid, customer_id uuid, customer_name text)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_tasks_read();
  return query
  select t.id, c.id, c.name
  from public.task_customers l
  join public.tasks t on t.id = l.task_id
  join public.customers c on c.id = l.customer_id
  where l.task_id = any (p_task_ids)
    and public.can_view_task(t.assignee_id, t.created_by);
end;
$$;

-- -----------------------------------------------------------------------------
-- Служебные
-- -----------------------------------------------------------------------------
-- Владелец файлов — сам контакт (организация или человек).
create or replace function public.customer_docs_owner(p_item_id uuid)
returns uuid language sql stable security definer set search_path = public
as $$
  select c.id from public.customers c where c.id = p_item_id;
$$;

create or replace function public.assert_customer_docs(p_edit boolean)
returns void language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_permission('customers:read') then
    raise exception 'Недостаточно прав для файлов контакта.';
  end if;
  if p_edit and not public.has_permission('customers:update') then
    raise exception 'Недостаточно прав, чтобы менять файлы контакта.';
  end if;
end;
$$;

create or replace function public.log_customer_doc_event(p_owner uuid, p_type text, p_summary text, p_payload jsonb default '{}'::jsonb)
returns uuid language sql security definer set search_path = public
as $$
  insert into public.customer_doc_events (customer_id, event_type, actor_id, summary, payload)
  values (p_owner, p_type, auth.uid(), p_summary, p_payload)
  returning id;
$$;

create or replace function public.customer_docs_place(p_folder uuid, p_prefix text)
returns text language sql stable security definer set search_path = public
as $$
  select coalesce((select p_prefix || f.name || '»' from public.customer_doc_folders f where f.id = p_folder), '');
$$;

-- -----------------------------------------------------------------------------
-- Чтение
-- -----------------------------------------------------------------------------
create or replace function public.get_customer_docs(p_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  owner uuid := public.customer_docs_owner(p_item_id);
begin
  perform public.assert_customer_docs(false);
  if owner is null then raise exception 'Контакт не найден.'; end if;
  return jsonb_build_object(
    'owner_id', owner,
    'folders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'parent_id', f.parent_id, 'name', f.name,
        'created_by_name', coalesce(p.full_name, ''), 'created_at', f.created_at) order by lower(f.name))
      from public.customer_doc_folders f left join public.profiles p on p.id = f.created_by
      where f.customer_id = owner), '[]'::jsonb),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'folder_id', d.folder_id, 'name', d.name, 'file_path', d.file_path,
        'mime_type', d.mime_type, 'file_size', d.file_size, 'created_by', d.created_by,
        'created_by_name', coalesce(p.full_name, ''), 'created_at', d.created_at) order by lower(d.name))
      from public.customer_doc_files d left join public.profiles p on p.id = d.created_by
      where d.customer_id = owner), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(e.j order by e.at desc) from (
        select ev.created_at as at, jsonb_build_object(
          'id', ev.id, 'event_type', ev.event_type, 'actor_id', ev.actor_id,
          'actor_name', coalesce(p.full_name, ''), 'summary', ev.summary, 'payload', ev.payload,
          'created_at', ev.created_at, 'deleted_at', ev.deleted_at,
          'deleted_by_name', coalesce(dp.full_name, '')) as j
        from public.customer_doc_events ev
        left join public.profiles p on p.id = ev.actor_id
        left join public.profiles dp on dp.id = ev.deleted_by
        where ev.customer_id = owner
        order by ev.created_at desc
        limit 500
      ) e), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Папки
-- -----------------------------------------------------------------------------
create or replace function public.assert_customer_doc_folder_name(p_owner uuid, p_parent uuid, p_name text, p_except uuid default null)
returns void language plpgsql stable security definer set search_path = public
as $$
begin
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Укажите название папки.'; end if;
  if exists (
    select 1 from public.customer_doc_folders f
    where f.customer_id = p_owner and f.parent_id is not distinct from p_parent
      and lower(f.name) = lower(btrim(p_name)) and f.id is distinct from p_except
  ) then
    raise exception 'Папка с таким названием здесь уже есть.';
  end if;
end;
$$;

create or replace function public.create_customer_doc_folder(p_item_id uuid, p_parent_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  owner uuid := public.customer_docs_owner(p_item_id);
  new_id uuid;
begin
  perform public.assert_customer_docs(true);
  if owner is null then raise exception 'Контакт не найден.'; end if;
  if p_parent_id is not null and not exists (
    select 1 from public.customer_doc_folders where id = p_parent_id and customer_id = owner
  ) then raise exception 'Папка не найдена.'; end if;
  perform public.assert_customer_doc_folder_name(owner, p_parent_id, p_name);
  insert into public.customer_doc_folders (customer_id, parent_id, name, created_by)
  values (owner, p_parent_id, btrim(p_name), auth.uid()) returning id into new_id;
  perform public.log_customer_doc_event(owner, 'doc_folder_created', 'Создана папка «' || btrim(p_name) || '»');
  return new_id;
end;
$$;

create or replace function public.rename_customer_doc_folder(p_folder_id uuid, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  f public.customer_doc_folders%rowtype;
begin
  perform public.assert_customer_docs(true);
  select * into f from public.customer_doc_folders where id = p_folder_id for update;
  if f.id is null then raise exception 'Папка не найдена.'; end if;
  perform public.assert_customer_doc_folder_name(f.customer_id, f.parent_id, p_name, f.id);
  if f.name = btrim(p_name) then return; end if;
  update public.customer_doc_folders set name = btrim(p_name) where id = f.id;
  perform public.log_customer_doc_event(f.customer_id, 'doc_folder_renamed',
    'Папка «' || f.name || '» переименована в «' || btrim(p_name) || '»');
end;
$$;

-- Удаляет папку со всем содержимым и возвращает пути файлов, чтобы убрать их из хранилища.
create or replace function public.delete_customer_doc_folder(p_folder_id uuid)
returns text[] language plpgsql security definer set search_path = public
as $$
declare
  f public.customer_doc_folders%rowtype;
  paths text[];
begin
  perform public.assert_customer_docs(true);
  select * into f from public.customer_doc_folders where id = p_folder_id for update;
  if f.id is null then raise exception 'Папка не найдена.'; end if;
  with recursive tree as (
    select id from public.customer_doc_folders where id = f.id
    union all
    select c.id from public.customer_doc_folders c join tree t on c.parent_id = t.id
  )
  select coalesce(array_agg(d.file_path), '{}') into paths
  from public.customer_doc_files d where d.folder_id in (select id from tree);
  delete from public.customer_doc_folders where id = f.id;
  perform public.log_customer_doc_event(f.customer_id, 'doc_folder_deleted',
    'Удалена папка «' || f.name || '»' || case when cardinality(paths) > 0 then ', файлов в ней: ' || cardinality(paths) else '' end);
  return paths;
end;
$$;

-- -----------------------------------------------------------------------------
-- Файлы
-- -----------------------------------------------------------------------------
create or replace function public.register_customer_doc_file(p_item_id uuid, p_folder_id uuid, p_name text, p_path text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  owner uuid := public.customer_docs_owner(p_item_id);
  new_id uuid;
begin
  perform public.assert_customer_docs(true);
  if owner is null then raise exception 'Контакт не найден.'; end if;
  if p_folder_id is not null and not exists (
    select 1 from public.customer_doc_folders where id = p_folder_id and customer_id = owner
  ) then raise exception 'Папка не найдена.'; end if;
  if p_path not like owner::text || '/%' then raise exception 'Некорректный путь файла.'; end if;
  insert into public.customer_doc_files (customer_id, folder_id, name, file_path, mime_type, file_size, created_by)
  values (owner, p_folder_id, btrim(p_name), p_path, coalesce(p_mime, ''), coalesce(p_size, 0), auth.uid())
  returning id into new_id;
  perform public.log_customer_doc_event(owner, 'attachment',
    'Добавлен файл «' || btrim(p_name) || '»' || public.customer_docs_place(p_folder_id, ' в папку «'),
    jsonb_build_object('attachment_id', new_id));
  return new_id;
end;
$$;

create or replace function public.rename_customer_doc_file(p_file_id uuid, p_name text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  d public.customer_doc_files%rowtype;
begin
  perform public.assert_customer_docs(true);
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Укажите название файла.'; end if;
  select * into d from public.customer_doc_files where id = p_file_id for update;
  if d.id is null then raise exception 'Файл не найден.'; end if;
  if d.name = btrim(p_name) then return; end if;
  update public.customer_doc_files set name = btrim(p_name) where id = d.id;
  perform public.log_customer_doc_event(d.customer_id, 'doc_file_renamed',
    'Файл «' || d.name || '» переименован в «' || btrim(p_name) || '»');
end;
$$;

create or replace function public.move_customer_doc_file(p_file_id uuid, p_folder_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  d public.customer_doc_files%rowtype;
  folder_name text;
begin
  perform public.assert_customer_docs(true);
  select * into d from public.customer_doc_files where id = p_file_id for update;
  if d.id is null then raise exception 'Файл не найден.'; end if;
  if d.folder_id is not distinct from p_folder_id then return; end if;
  if p_folder_id is not null then
    select f.name into folder_name from public.customer_doc_folders f
    where f.id = p_folder_id and f.customer_id = d.customer_id;
    if folder_name is null then raise exception 'Папка не найдена.'; end if;
  end if;
  update public.customer_doc_files set folder_id = p_folder_id where id = d.id;
  perform public.log_customer_doc_event(d.customer_id, 'doc_file_moved',
    'Файл «' || d.name || '» перемещён ' || coalesce('в папку «' || folder_name || '»', 'в «Все файлы»'));
end;
$$;

create or replace function public.delete_customer_doc_file(p_file_id uuid)
returns text language plpgsql security definer set search_path = public
as $$
declare
  d public.customer_doc_files%rowtype;
begin
  perform public.assert_customer_docs(true);
  select * into d from public.customer_doc_files where id = p_file_id for update;
  if d.id is null then raise exception 'Файл не найден.'; end if;
  perform public.log_customer_doc_event(d.customer_id, 'doc_file_deleted',
    'Удалён файл «' || d.name || '»' || public.customer_docs_place(d.folder_id, ' из папки «'));
  delete from public.customer_doc_files where id = d.id;
  return d.file_path;
end;
$$;

-- -----------------------------------------------------------------------------
-- История: комментарии и задачи
-- -----------------------------------------------------------------------------
create or replace function public.add_customer_doc_comment(p_item_id uuid, p_text text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  owner uuid := public.customer_docs_owner(p_item_id);
begin
  perform public.assert_customer_docs(false);
  if not public.has_permission('orders:comment') then
    raise exception 'Недостаточно прав, чтобы писать в историю.';
  end if;
  if owner is null then raise exception 'Контакт не найден.'; end if;
  if btrim(coalesce(p_text, '')) = '' then raise exception 'Напишите комментарий.'; end if;
  if length(p_text) > 4000 then raise exception 'Комментарий не должен превышать 4000 символов.'; end if;
  return public.log_customer_doc_event(owner, 'comment', btrim(p_text));
end;
$$;

create or replace function public.set_customer_doc_comment_deleted(p_event_id uuid, p_deleted boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare
  e public.customer_doc_events%rowtype;
begin
  perform public.assert_customer_docs(false);
  select * into e from public.customer_doc_events where id = p_event_id for update;
  if e.id is null or e.event_type <> 'comment' then raise exception 'Комментарий не найден.'; end if;
  if not (public.has_role('director') or (e.actor_id = auth.uid() and public.has_permission('orders:comment'))) then
    raise exception 'Удалить можно только свой комментарий.';
  end if;
  update public.customer_doc_events
    set deleted_at = case when p_deleted then now() end,
        deleted_by = case when p_deleted then auth.uid() end
    where id = e.id;
end;
$$;

create or replace function public.link_customer_doc_task(p_item_id uuid, p_task_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  owner uuid := public.customer_docs_owner(p_item_id);
  task_title text;
begin
  perform public.assert_customer_docs(false);
  if owner is null then raise exception 'Контакт не найден.'; end if;
  select t.title into task_title from public.tasks t where t.id = p_task_id and t.created_by = auth.uid();
  if task_title is null then raise exception 'Задача не найдена.'; end if;
  insert into public.task_customers (task_id, customer_id) values (p_task_id, owner)
    on conflict (task_id) do update set customer_id = excluded.customer_id;
  perform public.log_customer_doc_event(owner, 'task_created', 'Поставлена задача: ' || task_title,
    jsonb_build_object('task_id', p_task_id, 'title', task_title));
end;
$$;

do $do$
declare
  f text;
begin
  foreach f in array array[
    'customer_docs_owner(uuid)', 'assert_customer_docs(boolean)', 'log_customer_doc_event(uuid, text, text, jsonb)',
    'customer_docs_place(uuid, text)', 'assert_customer_doc_folder_name(uuid, uuid, text, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'get_customer_docs(uuid)', 'create_customer_doc_folder(uuid, uuid, text)', 'rename_customer_doc_folder(uuid, text)',
    'delete_customer_doc_folder(uuid)', 'register_customer_doc_file(uuid, uuid, text, text, text, bigint)',
    'rename_customer_doc_file(uuid, text)', 'move_customer_doc_file(uuid, uuid)', 'delete_customer_doc_file(uuid)',
    'add_customer_doc_comment(uuid, text)', 'set_customer_doc_comment_deleted(uuid, boolean)', 'link_customer_doc_task(uuid, uuid)',
    'list_task_customers(uuid[])'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end;
$do$;

notify pgrst, 'reload schema';
