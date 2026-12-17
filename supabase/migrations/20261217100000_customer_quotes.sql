-- =============================================================================
-- Кавычки-ёлочки в контактах (17.12.2026).
--
-- 1) normalize_quotes(text) — парные кавычки "…", “…”, „…“ превращает в «…».
--    Если пары нет (одиночная кавычка, дюймы 5"), строка остаётся как есть.
-- 2) Триггеры на контактах: правило работает и при вводе руками, и при «Заполнить по ИНН».
--    Телефоны, почта и номера не трогаются.
-- 3) Поиск контактов не смотрит на кавычки: "Ромашка", «Ромашка» и Ромашка — одно и то же.
--
-- Старые записи эта миграция НЕ меняет. Их исправляем отдельно, после просмотра списка.
-- =============================================================================

create or replace function public.normalize_quotes(value text)
returns text
language plpgsql
immutable
as $$
declare
  ch text;
  prev text := '';
  result text := '';
  depth integer := 0;
  opening boolean;
begin
  if value is null or value !~ '["“”„‟]' then
    return value;
  end if;

  foreach ch in array regexp_split_to_array(value, '') loop
    if ch in ('"', '“', '”', '„', '‟') then
      opening := prev = '' or prev ~ '[\s(\[/«—–-]';
      if not opening and depth = 0 then
        -- Кавычка сразу после цифры — скорее дюймы: ничего не угадываем.
        if prev ~ '[0-9]' then
          return value;
        end if;
        opening := true;
      end if;
      ch := case when opening then '«' else '»' end;
    end if;

    if ch = '«' then
      depth := depth + 1;
    elsif ch = '»' then
      depth := depth - 1;
      if depth < 0 then
        return value;
      end if;
    end if;

    result := result || ch;
    prev := ch;
  end loop;

  return case when depth = 0 then result else value end;
end;
$$;

-- Имена колонок передаются параметрами триггера.
create or replace function public.normalize_quotes_trigger()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  source jsonb := to_jsonb(new);
  patch jsonb := '{}'::jsonb;
  i integer;
  fixed text;
begin
  for i in 0 .. tg_nargs - 1 loop
    fixed := public.normalize_quotes(source ->> tg_argv[i]);
    if fixed is distinct from (source ->> tg_argv[i]) then
      patch := patch || jsonb_build_object(tg_argv[i], fixed);
    end if;
  end loop;
  if patch <> '{}'::jsonb then
    new := jsonb_populate_record(new, patch);
  end if;
  return new;
end;
$$;

drop trigger if exists customers_normalize_quotes on public.customers;
create trigger customers_normalize_quotes
  before insert or update on public.customers
  for each row execute function public.normalize_quotes_trigger('name', 'contact_name', 'city', 'notes');

drop trigger if exists customer_org_details_normalize_quotes on public.customer_org_details;
create trigger customer_org_details_normalize_quotes
  before insert or update on public.customer_org_details
  for each row execute function public.normalize_quotes_trigger(
    'full_name', 'director_name', 'director_position',
    'legal_address', 'actual_address', 'postal_address', 'bank_name');

drop trigger if exists customer_contacts_normalize_quotes on public.customer_contacts;
create trigger customer_contacts_normalize_quotes
  before insert or update on public.customer_contacts
  for each row execute function public.normalize_quotes_trigger('position', 'comment');

drop trigger if exists customer_links_normalize_quotes on public.customer_links;
create trigger customer_links_normalize_quotes
  before insert or update on public.customer_links
  for each row execute function public.normalize_quotes_trigger('role');

revoke all on function public.normalize_quotes(text) from public, anon;
revoke all on function public.normalize_quotes_trigger() from public, anon;
grant execute on function public.normalize_quotes(text) to authenticated, service_role;

-- Поиск: меняем две строки в действующей функции, права и остальное остаются прежними.
do $do$
declare
  f record;
  src text;
  old_term constant text := $q$term := replace(replace(btrim(coalesce(search_query, '')), '%', ''), '_', '');$q$;
  new_term constant text := $q$term := btrim(translate(coalesce(search_query, ''), '%_"“”„‟«»', ''));$q$;
  old_name constant text := $q$or c.name ilike '%' || term || '%'$q$;
  new_name constant text := $q$or translate(c.name, '"“”„‟«»', '') ilike '%' || term || '%'$q$;
  hits integer := 0;
begin
  for f in
    select p.oid from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = 'search_customers'
  loop
    src := replace(pg_get_functiondef(f.oid), E'\r', '');
    if position(new_term in src) > 0 and position(new_name in src) > 0 then
      hits := hits + 1; -- уже заменено (повторный запуск)
    elsif position(old_term in src) > 0 and position(old_name in src) > 0 then
      execute replace(replace(src, old_term, new_term), old_name, new_name);
      hits := hits + 1;
    end if;
  end loop;
  if hits = 0 then
    raise exception 'Кавычки: функция search_customers не похожа на ожидаемую, поиск не изменён.';
  end if;
end;
$do$;

notify pgrst, 'reload schema';
