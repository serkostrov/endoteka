-- =============================================================================
-- Несколько заказов у одной задачи (16.12.2026).
--
-- Первый заказ по-прежнему в tasks.order_id — старые задачи и их связи не меняются.
-- Остальные — в новой таблице task_orders. Задачи сборки (context = assembly) —
-- всегда с одним заказом.
-- Задача видна во вкладке «Задачи» и в истории каждого связанного заказа.
-- =============================================================================

create table if not exists public.task_orders (
  task_id uuid not null references public.tasks (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  position integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (task_id, order_id)
);

create index if not exists task_orders_order_idx on public.task_orders (order_id);

alter table public.task_orders enable row level security;
-- Прямого доступа нет: чтение и запись только через функции ниже (они проверяют права).
revoke all on public.task_orders from anon, authenticated;

-- Все заказы задачи по порядку: [{id, number, customer_name}]. Внутренняя, вызывается из task_json.
create or replace function public.task_orders_json(p_task_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', o.id, 'number', o.number, 'customer_name', coalesce(cu.name, ''))
      order by s.pos
    ),
    '[]'::jsonb
  )
  from (
    select t.order_id, -1 as pos from public.tasks t where t.id = p_task_id and t.order_id is not null
    union all
    select x.order_id, x.position
    from public.task_orders x
    join public.tasks t on t.id = x.task_id
    where x.task_id = p_task_id and x.order_id is distinct from t.order_id
  ) s
  join public.orders o on o.id = s.order_id
  left join public.customers cu on cu.id = o.customer_id;
$$;

-- Записать полный список заказов задачи. Без проверки прав — только для функций ниже.
create or replace function public.apply_task_orders(p_task_id uuid, p_order_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tasks%rowtype;
  next_ids uuid[];
  prev_ids uuid[];
  changed_id uuid;
begin
  select * into t from public.tasks where id = p_task_id for update;
  if t.id is null then
    raise exception 'Задача не найдена.';
  end if;

  -- Без пустых и повторов, порядок как выбрал пользователь.
  select coalesce(array_agg(s.oid order by s.n), '{}'::uuid[])
    into next_ids
  from (
    select u.oid, min(u.n) as n
    from unnest(coalesce(p_order_ids, '{}'::uuid[])) with ordinality as u (oid, n)
    where u.oid is not null
    group by u.oid
  ) s;

  if cardinality(next_ids) > 50 then
    raise exception 'К задаче можно привязать не больше 50 заказов.';
  end if;

  if t.context = 'assembly' and cardinality(next_ids) <> 1 then
    raise exception 'У задачи сборки может быть только один заказ.';
  end if;

  if (select count(*) from public.orders where id = any (next_ids)) <> cardinality(next_ids) then
    raise exception 'Заказ не найден.';
  end if;

  select coalesce(array_agg(s.oid), '{}'::uuid[])
    into prev_ids
  from (
    select t.order_id as oid where t.order_id is not null
    union
    select x.order_id from public.task_orders x where x.task_id = p_task_id
  ) s;

  update public.tasks
  set order_id = next_ids[1]
  where id = p_task_id and order_id is distinct from next_ids[1];

  delete from public.task_orders where task_id = p_task_id;

  insert into public.task_orders (task_id, order_id, position, created_by)
  select p_task_id, u.oid, u.n::integer, auth.uid()
  from unnest(next_ids) with ordinality as u (oid, n)
  where u.n > 1;

  -- История: записи только в тех заказах, где связь появилась или пропала.
  foreach changed_id in array next_ids loop
    if not changed_id = any (prev_ids) then
      perform public.write_task_context_journal(
        changed_id, t.context, 'task_created',
        'Заказ добавлен в задачу «' || left(t.title, 120) || '»',
        jsonb_build_object('task_id', t.id, 'title', t.title, 'context', t.context, 'linked', true)
      );
    end if;
  end loop;

  foreach changed_id in array prev_ids loop
    if not changed_id = any (next_ids) then
      perform public.write_task_context_journal(
        changed_id, t.context, 'task_deleted',
        'Заказ убран из задачи «' || left(t.title, 120) || '»',
        jsonb_build_object('task_id', t.id, 'title', t.title, 'context', t.context, 'unlinked', true)
      );
    end if;
  end loop;
end;
$$;

-- Создать задачу сразу с несколькими заказами (одной операцией).
create or replace function public.create_task_with_orders(
  p_title text,
  p_body text,
  p_assignee_id uuid,
  p_due_date timestamptz,
  p_priority text,
  p_order_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  result_id uuid;
begin
  -- Права (tasks:create), проверки полей, журнал и уведомление — в create_task.
  result_id := public.create_task(
    p_title, p_body, p_assignee_id, p_due_date, p_priority, p_order_ids[1], 'order'
  );
  perform public.apply_task_orders(result_id, p_order_ids);
  return result_id;
end;
$$;

-- Изменить список заказов у существующей задачи.
create or replace function public.set_task_orders(p_task_id uuid, p_order_ids uuid[])
returns void
language plpgsql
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

  perform public.apply_task_orders(p_task_id, p_order_ids);

  perform public.record_audit(
    'task.updated', 'task', p_task_id::text,
    jsonb_build_object('title', t.title, 'order_ids', to_jsonb(p_order_ids))
  );
end;
$$;

-- Заказы сразу для списка задач (только те задачи, которые сотрудник видит).
create or replace function public.list_task_orders(p_task_ids uuid[])
returns table (task_id uuid, orders jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_tasks_read();
  return query
  select t.id, public.task_orders_json(t.id)
  from public.tasks t
  where t.id = any (p_task_ids)
    and public.can_view_task(t.assignee_id, t.created_by);
end;
$$;

-- «Выполнена» и «Удалена» — в историю остальных заказов. Для первого заказа это,
-- как и раньше, пишут set_task_completed и delete_task.
create or replace function public.journal_task_extra_orders()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  extra_id uuid;
begin
  for extra_id in
    select x.order_id from public.task_orders x
    where x.task_id = old.id and x.order_id is distinct from old.order_id
  loop
    if tg_op = 'DELETE' then
      perform public.write_task_context_journal(
        extra_id, old.context, 'task_deleted',
        'Удалена задача «' || left(old.title, 120) || '»',
        jsonb_build_object('task_id', old.id, 'title', old.title, 'context', old.context)
      );
    else
      perform public.write_task_context_journal(
        extra_id, old.context, 'task_completed',
        'Задача «' || left(old.title, 120) || '» выполнена',
        jsonb_build_object('task_id', old.id, 'title', old.title, 'context', old.context)
      );
    end if;
  end loop;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists task_extra_orders_completed on public.tasks;
create trigger task_extra_orders_completed
  after update of completed on public.tasks
  for each row
  when (new.completed and not old.completed)
  execute function public.journal_task_extra_orders();

drop trigger if exists task_extra_orders_deleted on public.tasks;
create trigger task_extra_orders_deleted
  before delete on public.tasks
  for each row
  execute function public.journal_task_extra_orders();

-- Карточка задачи: прежняя функция + поле orders.
create or replace function public.task_json(target_task_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  payload jsonb;
begin
  select jsonb_build_object(
    'id', t.id,
    'title', t.title,
    'body', t.body,
    'assignee_id', t.assignee_id,
    'assignee_name', coalesce(a.full_name, a.email, ''),
    'due_date', t.due_date,
    'priority', t.priority,
    'completed', t.completed,
    'order_id', t.order_id,
    'order_number', coalesce(o.number, ''),
    'customer_name', coalesce(cu.name, ''),
    'context', t.context,
    'created_by', t.created_by,
    'created_by_name', coalesce(c.full_name, c.email, ''),
    'created_at', t.created_at,
    'completed_at', t.completed_at,
    'orders', public.task_orders_json(t.id)
  )
  into payload
  from public.tasks t
  left join public.profiles a on a.id = t.assignee_id
  left join public.profiles c on c.id = t.created_by
  left join public.orders o on o.id = t.order_id
  left join public.customers cu on cu.id = o.customer_id
  where t.id = target_task_id;

  return payload;
end;
$$;

-- Список задач: фильтр по заказу, «с заказом / без заказа» и поиск учитывают все заказы задачи.
create or replace function public.list_tasks(
  search_query text default '',
  assignee_filter text default 'all',
  status_filter text default 'open',
  priority_filter text default 'all',
  due_filter text default 'all',
  linked_filter text default 'all',
  order_id_filter uuid default null,
  page_number integer default 1,
  page_size integer default 30,
  context_filter text default 'all'
)
returns table (
  id uuid,
  title text,
  body text,
  assignee_id uuid,
  assignee_name text,
  due_date timestamptz,
  priority text,
  completed boolean,
  order_id uuid,
  order_number text,
  customer_name text,
  context text,
  created_by uuid,
  created_by_name text,
  created_at timestamptz,
  completed_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  term text;
  assignee_value text;
  status_value text;
  priority_value text;
  due_value text;
  linked_value text;
  context_value text;
  assignee_uuid uuid;
  safe_page integer;
  safe_size integer;
  today_local date := (now() at time zone 'Europe/Moscow')::date;
  manage_others boolean := public.has_tasks_manage_others();
begin
  perform public.assert_tasks_read();

  assignee_value := coalesce(nullif(btrim(assignee_filter), ''), 'all');
  status_value := coalesce(nullif(btrim(status_filter), ''), 'open');
  priority_value := coalesce(nullif(btrim(priority_filter), ''), 'all');
  due_value := coalesce(nullif(btrim(due_filter), ''), 'all');
  linked_value := coalesce(nullif(btrim(linked_filter), ''), 'all');
  context_value := coalesce(nullif(btrim(context_filter), ''), 'all');

  if status_value not in ('open', 'completed', 'all') then
    raise exception 'Неизвестный статус.';
  end if;
  if priority_value not in ('all', 'low', 'normal', 'high') then
    raise exception 'Неизвестный приоритет.';
  end if;
  if due_value not in ('all', 'overdue', 'today', 'upcoming', 'none') then
    raise exception 'Неизвестный фильтр срока.';
  end if;
  if linked_value not in ('all', 'with', 'none') then
    raise exception 'Неизвестный фильтр заказа.';
  end if;
  if context_value not in ('all', 'order', 'assembly') then
    raise exception 'Неизвестный контекст задачи.';
  end if;

  if not manage_others and assignee_value = 'unassigned' then
    raise exception 'Недостаточно прав для просмотра общих задач.';
  end if;

  if assignee_value not in ('all', 'unassigned') then
    begin
      assignee_uuid := assignee_value::uuid;
    exception
      when invalid_text_representation then
        raise exception 'Некорректный исполнитель.';
    end;
    if not manage_others and assignee_uuid is distinct from auth.uid() then
      raise exception 'Недостаточно прав для просмотра чужих задач.';
    end if;
  end if;

  term := '%' || replace(replace(replace(btrim(coalesce(search_query, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  safe_page := greatest(coalesce(page_number, 1), 1);
  safe_size := least(greatest(coalesce(page_size, 30), 1), 100);

  return query
  select
    t.id,
    t.title,
    left(coalesce(t.body, ''), 280) as body,
    t.assignee_id,
    coalesce(a.full_name, a.email, '') as assignee_name,
    t.due_date,
    t.priority,
    t.completed,
    t.order_id,
    coalesce(o.number, '') as order_number,
    coalesce(cu.name, '') as customer_name,
    t.context,
    t.created_by,
    coalesce(c.full_name, c.email, '') as created_by_name,
    t.created_at,
    t.completed_at,
    count(*) over() as total_count
  from public.tasks t
  left join public.profiles a on a.id = t.assignee_id
  left join public.profiles c on c.id = t.created_by
  left join public.orders o on o.id = t.order_id
  left join public.customers cu on cu.id = o.customer_id
  where public.can_view_task(t.assignee_id, t.created_by)
    and (status_value = 'all' or (status_value = 'open' and not t.completed) or (status_value = 'completed' and t.completed))
    and (priority_value = 'all' or t.priority = priority_value)
    and (
      assignee_value = 'all'
      or (assignee_value = 'unassigned' and t.assignee_id is null)
      or t.assignee_id = assignee_uuid
    )
    and (
      due_value = 'all'
      or (due_value = 'overdue' and t.due_date is not null and t.due_date < now())
      or (
        due_value = 'today'
        and t.due_date is not null
        and (t.due_date at time zone 'Europe/Moscow')::date = today_local
      )
      or (
        due_value = 'upcoming'
        and t.due_date is not null
        and (t.due_date at time zone 'Europe/Moscow')::date > today_local
      )
      or (due_value = 'none' and t.due_date is null)
    )
    and (
      order_id_filter is not null
      or linked_value = 'all'
      or (linked_value = 'with' and (
        t.order_id is not null or exists (select 1 from public.task_orders x where x.task_id = t.id)
      ))
      or (linked_value = 'none' and t.order_id is null
        and not exists (select 1 from public.task_orders x where x.task_id = t.id))
    )
    and (
      order_id_filter is null
      or t.order_id = order_id_filter
      or exists (select 1 from public.task_orders x where x.task_id = t.id and x.order_id = order_id_filter)
    )
    and (context_value = 'all' or t.context = context_value)
    and (
      btrim(coalesce(search_query, '')) = ''
      or t.title ilike term escape '\'
      or t.body ilike term escape '\'
      or o.number ilike term escape '\'
      or exists (
        select 1 from public.task_orders x
        join public.orders xo on xo.id = x.order_id
        where x.task_id = t.id and xo.number ilike term escape '\'
      )
    )
  order by
    t.completed asc,
    case
      when not t.completed and t.assignee_id = auth.uid() then 0
      else 1
    end,
    t.due_date asc nulls last,
    t.created_at desc
  offset (safe_page - 1) * safe_size
  limit safe_size;
end;
$$;

revoke all on function public.task_orders_json(uuid) from public, anon, authenticated;
revoke all on function public.apply_task_orders(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.journal_task_extra_orders() from public, anon, authenticated;
revoke all on function public.create_task_with_orders(text, text, uuid, timestamptz, text, uuid[]) from public, anon;
revoke all on function public.set_task_orders(uuid, uuid[]) from public, anon;
revoke all on function public.list_task_orders(uuid[]) from public, anon;
grant execute on function public.create_task_with_orders(text, text, uuid, timestamptz, text, uuid[]) to authenticated;
grant execute on function public.set_task_orders(uuid, uuid[]) to authenticated;
grant execute on function public.list_task_orders(uuid[]) to authenticated;

notify pgrst, 'reload schema';
