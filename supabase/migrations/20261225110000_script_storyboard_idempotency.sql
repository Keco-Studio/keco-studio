-- Serialize automatic Script Storyboard creation without constraining historical duplicates.

create or replace function public.create_script_storyboard_idempotent(
  p_project_id uuid,
  p_folder_id uuid,
  p_name text,
  p_script_library_id uuid,
  p_content jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_storyboard public.storyboards%rowtype;
begin
  v_actor := public.mcp_require_writer(p_project_id);
  if p_script_library_id is null
    or length(btrim(p_name)) not between 1 and 100
    or not public.storyboard_content_is_valid(p_content)
    or (p_content ->> 'name') is distinct from btrim(p_name)
    or (p_content #>> '{source,libraryId}') is distinct from p_script_library_id::text then
    raise exception 'Invalid Script Storyboard request' using errcode = '23514';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'script-storyboard:' || p_project_id::text || ':' || p_script_library_id::text,
    0
  ));

  select storyboard.* into v_storyboard
  from public.storyboards as storyboard
  where storyboard.project_id = p_project_id
    and storyboard.source_script_library_id = p_script_library_id
  order by storyboard.updated_at desc, storyboard.id desc
  limit 1;

  if found then
    return pg_catalog.jsonb_build_object(
      'storyboard', pg_catalog.to_jsonb(v_storyboard),
      'reused', true
    );
  end if;

  insert into public.storyboards (
    project_id,
    folder_id,
    name,
    source_script_library_id,
    source_version,
    source_fingerprint,
    content,
    created_by
  ) values (
    p_project_id,
    p_folder_id,
    btrim(p_name),
    p_script_library_id,
    p_content #>> '{source,flowVersion}',
    p_content #>> '{source,fingerprint}',
    p_content,
    v_actor
  )
  returning * into v_storyboard;

  return pg_catalog.jsonb_build_object(
    'storyboard', pg_catalog.to_jsonb(v_storyboard),
    'reused', false
  );
end;
$$;

revoke all on function public.create_script_storyboard_idempotent(
  uuid, uuid, text, uuid, jsonb
) from public, anon, service_role;
grant execute on function public.create_script_storyboard_idempotent(
  uuid, uuid, text, uuid, jsonb
) to authenticated;

comment on function public.create_script_storyboard_idempotent(
  uuid, uuid, text, uuid, jsonb
) is 'Atomically reuses or creates the latest Storyboard linked to one Script library.';

notify pgrst, 'reload schema';
