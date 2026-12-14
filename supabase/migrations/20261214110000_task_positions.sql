-- =============================================================================
-- Личный порядок задач (перетаскивание в списке), ТЗ от 14.12.2026.
--
-- Новая таблица task_positions: у каждого сотрудника свой порядок задач.
-- Таблица tasks и сами задачи НЕ меняются. Каждый видит и меняет только свой порядок.
-- =============================================================================

create table if not exists public.task_positions (
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  position double precision not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, task_id)
);

alter table public.task_positions enable row level security;

drop policy if exists task_positions_owner on public.task_positions;
create policy task_positions_owner on public.task_positions
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

grant select, insert, update, delete on public.task_positions to authenticated;

notify pgrst, 'reload schema';
