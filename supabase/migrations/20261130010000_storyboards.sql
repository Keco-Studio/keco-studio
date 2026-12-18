-- Independent, project-scoped Storyboard files.

create function public.storyboard_content_is_valid(p_content jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    jsonb_typeof(p_content) = 'object'
    and p_content ->> 'version' = '1'
    and jsonb_typeof(p_content -> 'shots') = 'array'
    and jsonb_typeof(p_content -> 'dialogue') = 'array'
    and jsonb_typeof(p_content -> 'characters') = 'array'
    and jsonb_typeof(p_content -> 'directorNotes') = 'string'
    and jsonb_typeof(p_content -> 'name') = 'string'
    and length(btrim(p_content ->> 'name')) between 1 and 100
    and jsonb_array_length(p_content -> 'shots') <= 5000
    and jsonb_array_length(p_content -> 'dialogue') <= 5000
    and jsonb_array_length(p_content -> 'characters') <= 64;
$$;

revoke all on function public.storyboard_content_is_valid(jsonb)
  from public, anon, authenticated;
grant execute on function public.storyboard_content_is_valid(jsonb)
  to authenticated;

create table public.storyboards (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  folder_id uuid references public.folders(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  source_script_library_id uuid references public.libraries(id) on delete set null,
  source_version text,
  source_fingerprint text,
  content jsonb not null check (public.storyboard_content_is_valid(content)),
  revision bigint not null default 1 check (revision > 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index storyboards_project_folder_idx
  on public.storyboards(project_id, folder_id, updated_at desc);
create index storyboards_source_script_idx
  on public.storyboards(source_script_library_id)
  where source_script_library_id is not null;

create table public.storyboard_templates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  content jsonb not null check (public.storyboard_content_is_valid(content)),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index storyboard_templates_project_name_unique
  on public.storyboard_templates(project_id, lower(btrim(name)));

create function public.validate_storyboard_links()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_folder_project uuid;
  v_source_project uuid;
  v_source_type text;
begin
  if new.folder_id is not null then
    select folder.project_id into v_folder_project
    from public.folders as folder
    where folder.id = new.folder_id;
    if v_folder_project is null or v_folder_project <> new.project_id then
      raise exception 'Storyboard folder must belong to its project'
        using errcode = '23514';
    end if;
  end if;

  if new.source_script_library_id is not null then
    select library.project_id, library.document_export_type
      into v_source_project, v_source_type
    from public.libraries as library
    where library.id = new.source_script_library_id;
    if v_source_project is null
      or v_source_project <> new.project_id
      or v_source_type is distinct from 'script' then
      raise exception 'Storyboard source must be a Script in the same project'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_storyboard_links()
  from public, anon, authenticated;

create trigger storyboards_validate_links
  before insert or update of project_id, folder_id, source_script_library_id
  on public.storyboards
  for each row execute function public.validate_storyboard_links();

create trigger storyboards_updated_at
  before update on public.storyboards
  for each row execute function public.update_updated_at_column();

create trigger storyboard_templates_updated_at
  before update on public.storyboard_templates
  for each row execute function public.update_updated_at_column();

alter table public.storyboards enable row level security;
alter table public.storyboard_templates enable row level security;

create policy storyboards_select on public.storyboards
  for select using (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_accepted_collaborator(project_id, (select auth.uid()))
  );

create policy storyboards_insert on public.storyboards
  for insert with check (
    created_by = (select auth.uid())
    and (
      public.is_project_owner(project_id, (select auth.uid()))
      or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
    )
  );

create policy storyboards_delete on public.storyboards
  for delete using (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
  );

create policy storyboard_templates_select on public.storyboard_templates
  for select using (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_accepted_collaborator(project_id, (select auth.uid()))
  );

create policy storyboard_templates_insert on public.storyboard_templates
  for insert with check (
    created_by = (select auth.uid())
    and (
      public.is_project_owner(project_id, (select auth.uid()))
      or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
    )
  );

create policy storyboard_templates_update on public.storyboard_templates
  for update using (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
  ) with check (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
  );

create policy storyboard_templates_delete on public.storyboard_templates
  for delete using (
    public.is_project_owner(project_id, (select auth.uid()))
    or public.is_editor_or_admin_collaborator(project_id, (select auth.uid()))
  );

revoke all on public.storyboards, public.storyboard_templates
  from public, anon, authenticated;
grant select, insert, delete on public.storyboards to authenticated;
grant select, insert, update, delete on public.storyboard_templates to authenticated;

create function public.save_storyboard(
  p_storyboard_id uuid,
  p_expected_revision bigint,
  p_content jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_storyboard public.storyboards%rowtype;
begin
  select * into v_storyboard
  from public.storyboards as storyboard
  where storyboard.id = p_storyboard_id
  for update;

  if v_storyboard.id is null then
    raise exception 'Storyboard not found' using errcode = 'P0002';
  end if;
  if v_actor is null or not (
    public.is_project_owner(v_storyboard.project_id, v_actor)
    or public.is_editor_or_admin_collaborator(v_storyboard.project_id, v_actor)
  ) then
    raise exception 'Storyboard write access denied' using errcode = '42501';
  end if;
  if v_storyboard.revision <> p_expected_revision then
    raise exception 'Storyboard revision conflict' using errcode = 'SB409';
  end if;
  if not public.storyboard_content_is_valid(p_content) then
    raise exception 'Invalid Storyboard content' using errcode = '23514';
  end if;

  update public.storyboards as storyboard
  set content = p_content,
      name = p_content ->> 'name',
      source_script_library_id = (p_content #>> '{source,libraryId}')::uuid,
      source_version = p_content #>> '{source,flowVersion}',
      source_fingerprint = p_content #>> '{source,fingerprint}',
      revision = storyboard.revision + 1
  where storyboard.id = p_storyboard_id
  returning * into v_storyboard;

  return to_jsonb(v_storyboard);
end;
$$;

revoke all on function public.save_storyboard(uuid, bigint, jsonb)
  from public, anon;
grant execute on function public.save_storyboard(uuid, bigint, jsonb)
  to authenticated;

create function public.update_storyboard_metadata(
  p_storyboard_id uuid,
  p_expected_revision bigint,
  p_name text,
  p_folder_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_storyboard public.storyboards%rowtype;
begin
  select * into v_storyboard
  from public.storyboards as storyboard
  where storyboard.id = p_storyboard_id
  for update;

  if v_storyboard.id is null then
    raise exception 'Storyboard not found' using errcode = 'P0002';
  end if;
  if v_actor is null or not (
    public.is_project_owner(v_storyboard.project_id, v_actor)
    or public.is_editor_or_admin_collaborator(v_storyboard.project_id, v_actor)
  ) then
    raise exception 'Storyboard write access denied' using errcode = '42501';
  end if;
  if v_storyboard.revision <> p_expected_revision then
    raise exception 'Storyboard revision conflict' using errcode = 'SB409';
  end if;
  if length(btrim(p_name)) not between 1 and 100 then
    raise exception 'Invalid Storyboard name' using errcode = '23514';
  end if;

  update public.storyboards as storyboard
  set name = btrim(p_name),
      folder_id = p_folder_id,
      content = jsonb_set(storyboard.content, '{name}', to_jsonb(btrim(p_name))),
      revision = storyboard.revision + 1
  where storyboard.id = p_storyboard_id
  returning * into v_storyboard;

  return to_jsonb(v_storyboard);
end;
$$;

revoke all on function public.update_storyboard_metadata(uuid, bigint, text, uuid)
  from public, anon;
grant execute on function public.update_storyboard_metadata(uuid, bigint, text, uuid)
  to authenticated;

drop policy if exists storyboard_assets_storage_select on storage.objects;
create policy storyboard_assets_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'project-assets'
    and array_length(storage.foldername(storage.objects.name), 1) = 6
    and (storage.foldername(storage.objects.name))[3] = 'storyboards'
    and (storage.foldername(storage.objects.name))[5] in ('characters', 'shots')
    and exists (
      select 1
      from public.storyboards as storyboard
      where storyboard.id::text = (storage.foldername(storage.objects.name))[4]
        and storyboard.project_id::text = (storage.foldername(storage.objects.name))[2]
        and (
          public.is_project_owner(storyboard.project_id, (select auth.uid()))
          or public.is_accepted_collaborator(storyboard.project_id, (select auth.uid()))
        )
    )
  );

drop policy if exists storyboard_assets_storage_insert on storage.objects;
create policy storyboard_assets_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'project-assets'
    and array_length(storage.foldername(storage.objects.name), 1) = 6
    and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
    and (storage.foldername(storage.objects.name))[3] = 'storyboards'
    and (storage.foldername(storage.objects.name))[5] in ('characters', 'shots')
    and private.storage_has_pending_upload_reservation(bucket_id, name)
    and exists (
      select 1
      from public.storyboards as storyboard
      where storyboard.id::text = (storage.foldername(storage.objects.name))[4]
        and storyboard.project_id::text = (storage.foldername(storage.objects.name))[2]
        and (
          public.is_project_owner(storyboard.project_id, (select auth.uid()))
          or public.is_editor_or_admin_collaborator(storyboard.project_id, (select auth.uid()))
        )
    )
  );

drop policy if exists storyboard_assets_storage_update on storage.objects;
create policy storyboard_assets_storage_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'project-assets'
    and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
    and (storage.foldername(storage.objects.name))[3] = 'storyboards'
    and private.storage_has_pending_upload_reservation(bucket_id, name)
  )
  with check (
    bucket_id = 'project-assets'
    and array_length(storage.foldername(storage.objects.name), 1) = 6
    and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
    and (storage.foldername(storage.objects.name))[3] = 'storyboards'
    and (storage.foldername(storage.objects.name))[5] in ('characters', 'shots')
    and private.storage_has_pending_upload_reservation(bucket_id, name)
    and exists (
      select 1
      from public.storyboards as storyboard
      where storyboard.id::text = (storage.foldername(storage.objects.name))[4]
        and storyboard.project_id::text = (storage.foldername(storage.objects.name))[2]
        and (
          public.is_project_owner(storyboard.project_id, (select auth.uid()))
          or public.is_editor_or_admin_collaborator(storyboard.project_id, (select auth.uid()))
        )
    )
  );

drop policy if exists storyboard_assets_storage_delete on storage.objects;
create policy storyboard_assets_storage_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'project-assets'
    and array_length(storage.foldername(storage.objects.name), 1) = 6
    and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
    and (storage.foldername(storage.objects.name))[3] = 'storyboards'
    and (storage.foldername(storage.objects.name))[5] in ('characters', 'shots')
    and exists (
      select 1
      from public.storyboards as storyboard
      where storyboard.id::text = (storage.foldername(storage.objects.name))[4]
        and storyboard.project_id::text = (storage.foldername(storage.objects.name))[2]
        and (
          public.is_project_owner(storyboard.project_id, (select auth.uid()))
          or public.is_editor_or_admin_collaborator(storyboard.project_id, (select auth.uid()))
        )
    )
  );

notify pgrst, 'reload schema';
