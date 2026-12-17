-- =============================================================================
-- Задачи, привязанные к технической документации модели (17.12.2026).
--
-- Задача, поставленная в истории документации, помнит модель: в «Задачах» видно,
-- к какой модели она относится, и оттуда открывается её документация.
-- Кто видит саму задачу — без изменений (can_view_task).
-- =============================================================================

create table if not exists public.task_device_models (
  task_id uuid primary key references public.tasks (id) on delete cascade,
  reference_item_id uuid not null references public.reference_items (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists task_device_models_item_idx on public.task_device_models (reference_item_id);

alter table public.task_device_models enable row level security;
-- Прямого доступа нет: всё через функции.
revoke all on public.task_device_models from anon, authenticated;

-- Задачи, уже поставленные из истории документации.
insert into public.task_device_models (task_id, reference_item_id)
select distinct on (t.id) t.id, e.reference_item_id
from public.device_doc_events e
join public.tasks t on t.id::text = e.payload ->> 'task_id'
where e.event_type = 'task_created'
order by t.id, e.created_at
on conflict (task_id) do nothing;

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
  insert into public.task_device_models (task_id, reference_item_id) values (p_task_id, owner)
    on conflict (task_id) do update set reference_item_id = excluded.reference_item_id;
  perform public.log_device_doc_event(owner, 'task_created', 'Поставлена задача: ' || task_title,
    jsonb_build_object('task_id', p_task_id, 'title', task_title));
end;
$$;

create or replace function public.list_task_models(p_task_ids uuid[])
returns table (task_id uuid, model_id uuid, model_name text)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_tasks_read();
  return query
  select t.id, m.id, concat_ws(' ', nullif(btrim(b.name), ''), m.name)
  from public.task_device_models l
  join public.tasks t on t.id = l.task_id
  join public.reference_items m on m.id = l.reference_item_id
  left join public.reference_items b on b.id = m.parent_id
  where l.task_id = any (p_task_ids)
    and public.can_view_task(t.assignee_id, t.created_by);
end;
$$;

revoke all on function public.list_task_models(uuid[]) from public, anon;
grant execute on function public.list_task_models(uuid[]) to authenticated, service_role;

notify pgrst, 'reload schema';
