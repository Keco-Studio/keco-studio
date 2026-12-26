-- Script cast profiles are stored independently from dialogue rows so creating a
-- character never creates a blank or hidden Script row.

create table public.script_character_profiles (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  script_library_id uuid not null references public.libraries(id) on delete cascade,
  source_library_id uuid references public.libraries(id) on delete set null,
  source_asset_id uuid references public.library_assets(id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 16),
  appearance text not null default '' check (length(appearance) <= 500),
  avatar_preset text not null default 'man' check (avatar_preset in ('man', 'lass', 'hat')),
  hair_color text not null default '#5a3722' check (hair_color ~ '^#[0-9a-fA-F]{6}$'),
  clothing_color text not null default '#1593f5' check (clothing_color ~ '^#[0-9a-fA-F]{6}$'),
  staging text not null default 'auto' check (staging in ('auto', 'left', 'right')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index script_character_profiles_library_name_unique
  on public.script_character_profiles(script_library_id, lower(btrim(name)));
create index script_character_profiles_project_library_idx
  on public.script_character_profiles(project_id, script_library_id, created_at);

create function public.validate_script_character_profile_links()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_script_project uuid;
  v_script_type text;
  v_source_project uuid;
  v_source_asset_library uuid;
begin
  select library.project_id, library.document_export_type
    into v_script_project, v_script_type
  from public.libraries as library where library.id = new.script_library_id;
  if v_script_project is null or v_script_project <> new.project_id or v_script_type is distinct from 'script' then
    raise exception 'Character profile Script must belong to its project' using errcode = '23514';
  end if;
  if (new.source_library_id is null) <> (new.source_asset_id is null) then
    raise exception 'Character profile Library source is incomplete' using errcode = '23514';
  end if;
  if new.source_asset_id is not null then
    select library.project_id, asset.library_id into v_source_project, v_source_asset_library
    from public.library_assets as asset
    join public.libraries as library on library.id = asset.library_id
    where asset.id = new.source_asset_id;
    if v_source_project is null or v_source_project <> new.project_id or v_source_asset_library <> new.source_library_id then
      raise exception 'Character profile Library source must belong to its project' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_script_character_profile_links() from public, anon, authenticated;
create trigger script_character_profiles_validate_links
  before insert or update of project_id, script_library_id, source_library_id, source_asset_id
  on public.script_character_profiles
  for each row execute function public.validate_script_character_profile_links();
create trigger script_character_profiles_updated_at
  before update on public.script_character_profiles
  for each row execute function public.update_updated_at_column();

alter table public.script_character_profiles enable row level security;
create policy script_character_profiles_select on public.script_character_profiles
  for select using (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_accepted_collaborator(project_id, (select auth.uid()))
  );
create policy script_character_profiles_insert on public.script_character_profiles
  for insert with check (
    created_by = (select auth.uid()) and (
      public.is_project_owner(project_id, (select auth.uid()))
      or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
    )
  );
create policy script_character_profiles_update on public.script_character_profiles
  for update using (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
  ) with check (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
  );
create policy script_character_profiles_delete on public.script_character_profiles
  for delete using (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
  );

revoke all on public.script_character_profiles from public, anon, authenticated;
grant select, insert, update, delete on public.script_character_profiles to authenticated;
