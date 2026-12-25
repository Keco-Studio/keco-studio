create or replace function public.remap_script_plot_membership(
  p_plan jsonb,
  p_before uuid[],
  p_after uuid[],
  p_anchor_row_id uuid default null
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_order text[];
  v_story_by_row jsonb := '{}'::jsonb;
  v_owner_by_story jsonb := '{}'::jsonb;
  v_next_order text[] := '{}';
  v_owners text[] := '{}';
  v_nodes jsonb := '[]'::jsonb;
  v_node jsonb;
  v_story_id text;
  v_base_id text;
  v_row_id uuid;
  v_owner text;
  v_anchor_owner text;
  v_members text[];
  v_node_ids text[] := '{}';
  v_edges jsonb;
  v_index integer;
  v_suffix integer;
  v_row_bound boolean;
begin
  if p_plan is null or p_plan = 'null'::jsonb then
    return null;
  end if;
  if p_before is not distinct from p_after then
    return p_plan;
  end if;
  if cardinality(p_after) = 0 then
    return null;
  end if;

  if p_plan ->> 'version' = '2' then
    select array_agg(story.value order by story.ordinality) into v_order
      from jsonb_array_elements_text(p_plan -> 'storyNodeOrder') with ordinality as story(value, ordinality);
  elsif p_plan ->> 'version' = '1' then
    select array_agg(story.value order by node.ordinality, story.ordinality) into v_order
      from jsonb_array_elements(p_plan -> 'nodes') with ordinality as node(value, ordinality),
        jsonb_array_elements_text(node.value -> 'storyNodeIds') with ordinality as story(value, ordinality);
  end if;
  if coalesce(cardinality(v_order), 0) = 0 then
    raise exception 'PLOT_PLAN_ROW_ORDER_STALE: missing saved membership' using errcode = 'PT409';
  end if;

  select bool_and(story_id ~ '^Row[0-9a-f]{32}$') into v_row_bound from unnest(v_order) as story_id;
  if v_row_bound then
    foreach v_story_id in array v_order loop
      v_story_by_row := v_story_by_row || jsonb_build_object(substr(v_story_id, 4)::uuid::text, v_story_id);
    end loop;
    if not exists (
      select 1 from unnest(p_before) as row_id where v_story_by_row ? row_id::text
    ) then
      raise exception 'PLOT_PLAN_ROW_ORDER_STALE: no surviving saved row anchors' using errcode = 'PT409';
    end if;
  elsif cardinality(v_order) = cardinality(p_before) then
    for v_index in 1..cardinality(p_before) loop
      v_story_by_row := v_story_by_row || jsonb_build_object(p_before[v_index]::text, v_order[v_index]);
    end loop;
  else
    raise exception 'PLOT_PLAN_ROW_ORDER_STALE: saved rows cannot be identified' using errcode = 'PT409';
  end if;

  for v_node in select value from jsonb_array_elements(p_plan -> 'nodes') loop
    for v_story_id in select value from jsonb_array_elements_text(v_node -> 'storyNodeIds') loop
      v_owner_by_story := v_owner_by_story || jsonb_build_object(v_story_id, v_node ->> 'id');
    end loop;
  end loop;
  v_anchor_owner := v_owner_by_story ->> (v_story_by_row ->> p_anchor_row_id::text);

  foreach v_row_id in array p_after loop
    v_story_id := v_story_by_row ->> v_row_id::text;
    v_owner := v_owner_by_story ->> v_story_id;
    if v_story_id is null then
      v_base_id := 'Row' || replace(v_row_id::text, '-', '');
      v_story_id := v_base_id;
      v_suffix := 2;
      while v_story_id = any(v_order) or v_story_id = any(v_next_order) loop
        v_story_id := v_base_id || '_' || v_suffix;
        v_suffix := v_suffix + 1;
      end loop;
      v_owner := v_anchor_owner;
    end if;
    v_next_order := array_append(v_next_order, v_story_id);
    v_owners := array_append(v_owners, v_owner);
  end loop;

  for v_index in 1..cardinality(v_owners) loop
    if v_owners[v_index] is not null then
      continue;
    end if;
    select owner into v_owner from unnest(v_owners) with ordinality as membership(owner, position)
      where owner is not null
      order by case when position < v_index then 0 else 1 end, abs(position - v_index)
      limit 1;
    v_owners[v_index] := coalesce(v_owner, p_plan -> 'nodes' -> 0 ->> 'id');
  end loop;

  for v_node in select value from jsonb_array_elements(p_plan -> 'nodes') loop
    select array_agg(v_next_order[position] order by position) into v_members
      from generate_subscripts(v_owners, 1) as position
      where v_owners[position] = v_node ->> 'id';
    if cardinality(v_members) > 0 then
      v_nodes := v_nodes || jsonb_build_array(jsonb_set(v_node, '{storyNodeIds}', to_jsonb(v_members)));
      v_node_ids := array_append(v_node_ids, v_node ->> 'id');
    end if;
  end loop;
  if cardinality(v_node_ids) = 0 then
    raise exception 'PLOT_PLAN_ROW_ORDER_STALE: saved branch membership is empty' using errcode = 'PT409';
  end if;
  select coalesce(jsonb_agg(edge.value order by edge.ordinality), '[]'::jsonb) into v_edges
    from jsonb_array_elements(p_plan -> 'edges') with ordinality as edge(value, ordinality)
    where edge.value ->> 'fromPlotNodeId' = any(v_node_ids)
      and edge.value ->> 'toPlotNodeId' = any(v_node_ids);

  return p_plan || jsonb_build_object(
    'version', 2,
    'storyNodeOrder', to_jsonb(v_next_order),
    'nodes', v_nodes,
    'edges', v_edges,
    'entryPlotNodeId', case when p_plan ->> 'entryPlotNodeId' = any(v_node_ids)
      then p_plan ->> 'entryPlotNodeId' else v_node_ids[1] end
  );
end;
$$;

revoke all on function public.remap_script_plot_membership(jsonb, uuid[], uuid[], uuid) from public, anon, authenticated;
grant execute on function public.remap_script_plot_membership(jsonb, uuid[], uuid[], uuid) to service_role;

do $migration$
declare
  v_signature constant text :=
    'public.replace_document_with_markdown_and_sync_tables(uuid,uuid,uuid,bigint,bigint,uuid[],text,text,text,text,jsonb)';
  v_definition text;
  v_change record;
begin
  select pg_get_functiondef(to_regprocedure(v_signature)) into v_definition;
  if v_definition is null then
    raise exception 'Missing function %', v_signature;
  end if;
  for v_change in select * from (values
    ($before$  v_now timestamptz := now();$before$,
     $after$  v_now timestamptz := now();
  v_plot_plan jsonb;
  v_plot_row_ids uuid[];$after$),
    ($before$    perform pg_advisory_xact_lock(hashtextextended(v_library_id::text, 0));$before$,
     $after$    perform pg_advisory_xact_lock(hashtextextended(v_library_id::text, 0));
    perform 1 from public.libraries as library where library.id = v_library_id for update;$after$),
    ($before$    v_speech_type := v_operation ->> 'speechType';

    select
      count(*),$before$,
     $after$    v_speech_type := v_operation ->> 'speechType';

    select library.plot_plan into v_plot_plan from public.libraries as library
      where library.id = v_library_id and library.document_export_type = 'script';
    select coalesce(array_agg(asset.id order by asset.row_index nulls last, asset.created_at, asset.id), '{}'::uuid[])
      into v_plot_row_ids from public.library_assets as asset where asset.library_id = v_library_id;

    select
      count(*),$after$),
    ($before$    update public.libraries set updated_at = v_now where id = v_library_id;$before$,
     $after$    update public.libraries set
      plot_plan = case when document_export_type = 'script' then public.remap_script_plot_membership(
        v_plot_plan,
        v_plot_row_ids,
        (select coalesce(array_agg(asset.id order by asset.row_index nulls last, asset.created_at, asset.id), '{}'::uuid[])
          from public.library_assets as asset where asset.library_id = v_library_id),
        case when v_operation_type = 'insert' then v_after_row_id
          else coalesce(nullif(v_operation ->> 'speechRowId', '')::uuid,
            nullif(v_operation ->> 'actionRowId', '')::uuid) end
      ) else plot_plan end,
      updated_at = v_now where id = v_library_id;$after$)
  ) as changes(previous, replacement) loop
    if position(v_change.replacement in v_definition) > 0 then
      continue;
    end if;
    if position(v_change.previous in v_definition) = 0 then
      raise exception 'Unexpected membership synchronization body in function %', v_signature;
    end if;
    v_definition := replace(v_definition, v_change.previous, v_change.replacement);
  end loop;
  execute v_definition;
end;
$migration$;

do $migration$
declare
  v_signature text;
  v_definition text;
  v_anchor text;
  v_change record;
begin
  foreach v_signature in array array[
    'public.insert_script_dialogue_block(uuid,uuid,text,text,uuid,uuid,uuid)',
    'public.delete_script_dialogue_block(uuid,uuid,uuid)'
  ] loop
    select pg_get_functiondef(to_regprocedure(v_signature)) into v_definition;
    if v_definition is null then
      raise exception 'Missing function %', v_signature;
    end if;
    v_anchor := case when v_signature like 'public.insert_%' then 'p_after_row_id' else 'null::uuid' end;
    for v_change in select * from (values
      ($before$  v_now timestamptz := now();$before$,
       $after$  v_now timestamptz := now();
  v_plot_plan jsonb;
  v_plot_row_ids uuid[];$after$),
      ($before$  perform pg_advisory_xact_lock(hashtextextended(p_library_id::text, 0));$before$,
       $after$  perform pg_advisory_xact_lock(hashtextextended(p_library_id::text, 0));
  perform 1 from public.libraries as library where library.id = p_library_id for update;
  select library.plot_plan into v_plot_plan from public.libraries as library
    where library.id = p_library_id and library.document_export_type = 'script';
  select coalesce(array_agg(asset.id order by asset.row_index nulls last, asset.created_at, asset.id), '{}'::uuid[])
    into v_plot_row_ids from public.library_assets as asset where asset.library_id = p_library_id;$after$),
      ($before$  update public.libraries set updated_at = v_now where id = p_library_id;$before$,
       format($after$  update public.libraries set
    plot_plan = case when document_export_type = 'script' then public.remap_script_plot_membership(
      v_plot_plan, v_plot_row_ids,
      (select coalesce(array_agg(asset.id order by asset.row_index nulls last, asset.created_at, asset.id), '{}'::uuid[])
        from public.library_assets as asset where asset.library_id = p_library_id),
      %s
    ) else plot_plan end,
    updated_at = v_now where id = p_library_id;$after$, v_anchor))
    ) as changes(previous, replacement) loop
      if position(v_change.replacement in v_definition) > 0 then
        continue;
      end if;
      if position(v_change.previous in v_definition) = 0 then
        raise exception 'Unexpected membership synchronization body in function %', v_signature;
      end if;
      v_definition := replace(v_definition, v_change.previous, v_change.replacement);
    end loop;
    execute v_definition;
  end loop;
end;
$migration$;
