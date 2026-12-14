-- =============================================================================
-- Личные папки задач (ТЗ от 14.12.2026).
--
-- Что добавляется:
--   1. task_folders — папки сотрудника: название, цвет, порядок. Каждый видит
--      и меняет ТОЛЬКО свои папки.
--   2. task_folder_items — какая задача лежит в какой папке у этого сотрудника.
--      У одной задачи у каждого сотрудника может быть своя папка (или никакой).
--
-- Таблица tasks и все существующие задачи НЕ меняются. Удаление папки убирает
-- только «раскладку», сами задачи остаются. Удаление задачи убирает её из папок.
-- =============================================================================

create table if not exists public.task_folders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null,
  color text not null default '#5B7DB1',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint task_folders_name_present check (btrim(name) <> '' and char_length(name) <= 60),
  constraint task_folders_color_format check (color ~ '^#[0-9A-Fa-f]{6}$')
);

create index if not exists task_folders_owner_idx on public.task_folders (owner_id, sort_order, created_at);

alter table public.task_folders enable row level security;

drop policy if exists task_folders_owner on public.task_folders;
create policy task_folders_owner on public.task_folders
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

grant select, insert, update, delete on public.task_folders to authenticated;

create table if not exists public.task_folder_items (
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  folder_id uuid not null references public.task_folders (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, task_id)
);

create index if not exists task_folder_items_folder_idx on public.task_folder_items (folder_id);

alter table public.task_folder_items enable row level security;

drop policy if exists task_folder_items_owner on public.task_folder_items;
create policy task_folder_items_owner on public.task_folder_items
  for all to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (
      select 1 from public.task_folders f
      where f.id = folder_id and f.owner_id = auth.uid()
    )
  );

grant select, insert, update, delete on public.task_folder_items to authenticated;

notify pgrst, 'reload schema';
