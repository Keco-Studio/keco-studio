-- Standalone multi-page Level Design drafts. This intentionally does not alter Map data.

create table public.level_design_drafts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index level_design_drafts_project_name_idx
  on public.level_design_drafts(project_id, lower(btrim(name)));
create index level_design_drafts_project_updated_idx
  on public.level_design_drafts(project_id, updated_at desc);

create table public.level_design_pages (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.level_design_drafts(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  position integer not null check (position >= 0),
  scene jsonb not null,
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (draft_id, position)
);

create index level_design_pages_draft_position_idx
  on public.level_design_pages(draft_id, position);

create or replace function public.level_design_empty_scene()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'schemaVersion', 1,
    'size', jsonb_build_object('width', 1600, 'height', 900),
    'grid', jsonb_build_object('visible', true, 'size', 32),
    'viewport', jsonb_build_object('zoom', 1, 'panX', 32, 'panY', 32),
    'layers', jsonb_build_object(
      'terrain', jsonb_build_object('visible', true, 'locked', false),
      'markers', jsonb_build_object('visible', true, 'locked', false)
    ),
    'elements', '[]'::jsonb
  );
$$;

create or replace function public.can_write_level_design_project(p_project_id uuid, p_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.projects as project
    where project.id = p_project_id and project.owner_id = p_user_id
  ) or public.is_editor_or_admin_collaborator(p_project_id, p_user_id);
$$;

revoke all on function public.can_write_level_design_project(uuid, uuid) from public, anon;
grant execute on function public.can_write_level_design_project(uuid, uuid) to authenticated, service_role;

alter table public.level_design_drafts enable row level security;
alter table public.level_design_pages enable row level security;

create policy level_design_drafts_select on public.level_design_drafts
  for select using (
    public.user_has_project_access(project_id, (select auth.uid()))
  );

create policy level_design_drafts_update on public.level_design_drafts
  for update using (
    public.can_write_level_design_project(project_id, (select auth.uid()))
  ) with check (
    public.can_write_level_design_project(project_id, (select auth.uid()))
  );

create policy level_design_drafts_delete on public.level_design_drafts
  for delete using (
    public.can_write_level_design_project(project_id, (select auth.uid()))
  );

create policy level_design_pages_select on public.level_design_pages
  for select using (
    exists (
      select 1 from public.level_design_drafts as draft
      where draft.id = level_design_pages.draft_id
        and public.user_has_project_access(draft.project_id, (select auth.uid()))
    )
  );

create or replace function public.touch_level_design_draft_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger level_design_drafts_touch_updated_at
  before update on public.level_design_drafts
  for each row execute function public.touch_level_design_draft_updated_at();

create or replace function public.create_level_design_draft(
  p_project_id uuid,
  p_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_draft public.level_design_drafts;
  v_page public.level_design_pages;
begin
  if v_user_id is null or not public.can_write_level_design_project(p_project_id, v_user_id) then
    raise exception 'LEVEL_DESIGN_PERMISSION_DENIED' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 160 then
    raise exception 'LEVEL_DESIGN_INVALID_NAME' using errcode = '22023';
  end if;

  insert into public.level_design_drafts(project_id, name, created_by)
  values (p_project_id, btrim(p_name), v_user_id)
  returning * into v_draft;

  insert into public.level_design_pages(draft_id, name, position, scene)
  values (v_draft.id, 'Level 1', 0, public.level_design_empty_scene())
  returning * into v_page;

  return jsonb_build_object('draft', to_jsonb(v_draft), 'page', to_jsonb(v_page));
end;
$$;

create or replace function public.create_level_design_page(
  p_draft_id uuid,
  p_name text default null
)
returns public.level_design_pages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_position integer;
  v_page public.level_design_pages;
begin
  select draft.project_id into v_project_id
  from public.level_design_drafts as draft where draft.id = p_draft_id for update;
  if v_project_id is null then raise exception 'LEVEL_DESIGN_DRAFT_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.can_write_level_design_project(v_project_id, auth.uid()) then
    raise exception 'LEVEL_DESIGN_PERMISSION_DENIED' using errcode = '42501';
  end if;

  select coalesce(max(page.position), -1) + 1 into v_position
  from public.level_design_pages as page where page.draft_id = p_draft_id;

  insert into public.level_design_pages(draft_id, name, position, scene)
  values (
    p_draft_id,
    coalesce(nullif(btrim(p_name), ''), 'Level ' || (v_position + 1)::text),
    v_position,
    public.level_design_empty_scene()
  ) returning * into v_page;
  update public.level_design_drafts set updated_at = now() where id = p_draft_id;
  return v_page;
end;
$$;

create or replace function public.duplicate_level_design_page(p_page_id uuid)
returns public.level_design_pages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source public.level_design_pages;
  v_project_id uuid;
  v_position integer;
  v_page public.level_design_pages;
begin
  select page.* into v_source from public.level_design_pages as page where page.id = p_page_id;
  if v_source.id is null then raise exception 'LEVEL_DESIGN_PAGE_NOT_FOUND' using errcode = 'P0002'; end if;
  select draft.project_id into v_project_id from public.level_design_drafts as draft
  where draft.id = v_source.draft_id for update;
  if not public.can_write_level_design_project(v_project_id, auth.uid()) then
    raise exception 'LEVEL_DESIGN_PERMISSION_DENIED' using errcode = '42501';
  end if;
  select coalesce(max(page.position), -1) + 1 into v_position
  from public.level_design_pages as page where page.draft_id = v_source.draft_id;
  insert into public.level_design_pages(draft_id, name, position, scene)
  values (v_source.draft_id, left(v_source.name || ' Copy', 160), v_position, v_source.scene)
  returning * into v_page;
  update public.level_design_drafts set updated_at = now() where id = v_source.draft_id;
  return v_page;
end;
$$;

create or replace function public.rename_level_design_page(p_page_id uuid, p_name text)
returns public.level_design_pages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_page public.level_design_pages;
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 160 then
    raise exception 'LEVEL_DESIGN_INVALID_NAME' using errcode = '22023';
  end if;
  select draft.project_id into v_project_id
  from public.level_design_pages as page
  join public.level_design_drafts as draft on draft.id = page.draft_id
  where page.id = p_page_id;
  if v_project_id is null then raise exception 'LEVEL_DESIGN_PAGE_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.can_write_level_design_project(v_project_id, auth.uid()) then
    raise exception 'LEVEL_DESIGN_PERMISSION_DENIED' using errcode = '42501';
  end if;
  update public.level_design_pages set name = btrim(p_name), updated_at = now()
  where id = p_page_id returning * into v_page;
  update public.level_design_drafts set updated_at = now() where id = v_page.draft_id;
  return v_page;
end;
$$;

create or replace function public.reorder_level_design_pages(
  p_draft_id uuid,
  p_page_ids uuid[]
)
returns setof public.level_design_pages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_page_count integer;
  v_distinct_count integer;
begin
  select draft.project_id into v_project_id
  from public.level_design_drafts as draft where draft.id = p_draft_id for update;
  if v_project_id is null then raise exception 'LEVEL_DESIGN_DRAFT_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.can_write_level_design_project(v_project_id, auth.uid()) then
    raise exception 'LEVEL_DESIGN_PERMISSION_DENIED' using errcode = '42501';
  end if;

  perform page.id from public.level_design_pages as page where page.draft_id = p_draft_id for update;
  select count(*) into v_page_count from public.level_design_pages where draft_id = p_draft_id;
  select count(distinct item) into v_distinct_count from unnest(p_page_ids) as item;
  if cardinality(p_page_ids) <> v_page_count or v_distinct_count <> v_page_count
     or exists (
       select 1 from unnest(p_page_ids) as item
       where not exists (
         select 1 from public.level_design_pages as page
         where page.id = item and page.draft_id = p_draft_id
       )
     ) then
    raise exception 'LEVEL_DESIGN_PAGE_SET_MISMATCH' using errcode = '22023';
  end if;

  update public.level_design_pages set position = position + 1000000 where draft_id = p_draft_id;
  update public.level_design_pages as page
  set position = ordered.ordinality - 1, updated_at = now()
  from unnest(p_page_ids) with ordinality as ordered(id, ordinality)
  where page.id = ordered.id and page.draft_id = p_draft_id;
  update public.level_design_drafts set updated_at = now() where id = p_draft_id;

  return query select page.* from public.level_design_pages as page
  where page.draft_id = p_draft_id order by page.position;
end;
$$;

create or replace function public.delete_level_design_page(p_page_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft_id uuid;
  v_project_id uuid;
  v_page_count integer;
begin
  select page.draft_id, draft.project_id into v_draft_id, v_project_id
  from public.level_design_pages as page
  join public.level_design_drafts as draft on draft.id = page.draft_id
  where page.id = p_page_id;
  if v_draft_id is null then raise exception 'LEVEL_DESIGN_PAGE_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.can_write_level_design_project(v_project_id, auth.uid()) then
    raise exception 'LEVEL_DESIGN_PERMISSION_DENIED' using errcode = '42501';
  end if;
  perform page.id from public.level_design_pages as page where page.draft_id = v_draft_id for update;
  select count(*) into v_page_count from public.level_design_pages where draft_id = v_draft_id;
  if v_page_count <= 1 then
    raise exception 'LEVEL_DESIGN_LAST_PAGE' using errcode = '23000';
  end if;
  delete from public.level_design_pages where id = p_page_id;
  with ordered as (
    select id, row_number() over (order by position) - 1 as next_position
    from public.level_design_pages where draft_id = v_draft_id
  )
  update public.level_design_pages as page set position = ordered.next_position, updated_at = now()
  from ordered where page.id = ordered.id;
  update public.level_design_drafts set updated_at = now() where id = v_draft_id;
end;
$$;

create or replace function public.save_level_design_page(
  p_page_id uuid,
  p_expected_revision integer,
  p_scene jsonb
)
returns public.level_design_pages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_page public.level_design_pages;
begin
  if jsonb_typeof(p_scene) <> 'object'
     or p_scene->>'schemaVersion' <> '1'
     or jsonb_typeof(p_scene->'elements') <> 'array'
     or jsonb_typeof(p_scene->'layers') <> 'object' then
    raise exception 'LEVEL_DESIGN_INVALID_SCENE' using errcode = '22023';
  end if;
  select draft.project_id into v_project_id
  from public.level_design_pages as page
  join public.level_design_drafts as draft on draft.id = page.draft_id
  where page.id = p_page_id;
  if v_project_id is null then raise exception 'LEVEL_DESIGN_PAGE_NOT_FOUND' using errcode = 'P0002'; end if;
  if not public.can_write_level_design_project(v_project_id, auth.uid()) then
    raise exception 'LEVEL_DESIGN_PERMISSION_DENIED' using errcode = '42501';
  end if;

  update public.level_design_pages
  set scene = p_scene,
      revision = revision + 1,
      updated_at = now()
  where id = p_page_id and revision = p_expected_revision
  returning * into v_page;
  if v_page.id is null then
    raise exception 'LEVEL_DESIGN_CONFLICT' using errcode = '40001';
  end if;
  update public.level_design_drafts set updated_at = now() where id = v_page.draft_id;
  return v_page;
end;
$$;

revoke all on table public.level_design_drafts, public.level_design_pages from public, anon, authenticated;
grant select on table public.level_design_drafts, public.level_design_pages to authenticated;
grant update(name), delete on table public.level_design_drafts to authenticated;

revoke all on function public.level_design_empty_scene() from public, anon;
revoke all on function public.create_level_design_draft(uuid, text) from public, anon;
revoke all on function public.create_level_design_page(uuid, text) from public, anon;
revoke all on function public.duplicate_level_design_page(uuid) from public, anon;
revoke all on function public.rename_level_design_page(uuid, text) from public, anon;
revoke all on function public.reorder_level_design_pages(uuid, uuid[]) from public, anon;
revoke all on function public.delete_level_design_page(uuid) from public, anon;
revoke all on function public.save_level_design_page(uuid, integer, jsonb) from public, anon;

grant execute on function public.create_level_design_draft(uuid, text) to authenticated;
grant execute on function public.create_level_design_page(uuid, text) to authenticated;
grant execute on function public.duplicate_level_design_page(uuid) to authenticated;
grant execute on function public.rename_level_design_page(uuid, text) to authenticated;
grant execute on function public.reorder_level_design_pages(uuid, uuid[]) to authenticated;
grant execute on function public.delete_level_design_page(uuid) to authenticated;
grant execute on function public.save_level_design_page(uuid, integer, jsonb) to authenticated;
