-- Extend the existing atomic Script source/table transaction for restoring a
-- deleted Type 4 scene and collapsing a paired dialogue row during conversion.
-- Guard every replacement so an unexpected production body fails closed.

do $migration$
declare
  v_signature constant text :=
    'public.replace_document_with_markdown_and_sync_tables(uuid,uuid,uuid,bigint,bigint,uuid[],text,text,text,text,jsonb)';
  v_definition text;
  v_insert_validation constant text :=
    $previous$v_operation_type = 'insert' and v_speech_type not in ('1', '2')$previous$;
  v_scene_insert_validation constant text :=
    $replacement$v_operation_type = 'insert' and v_speech_type not in ('1', '2', '4')$replacement$;
  v_edit_start constant text := $previous$    if v_operation_type = 'edit' then
      if btrim(v_action) <> '' and v_action_row_id is null then$previous$;
  v_conversion_edit_start constant text := $replacement$    if v_operation_type = 'edit' then
      if coalesce((v_operation ->> 'removeActionRow')::boolean, false)
        and v_action_row_id is not null
        and v_speech_row_id is not null
      then
        select asset.row_index
          into v_row_index
          from public.library_assets as asset
          where asset.id = v_action_row_id
            and asset.library_id = v_library_id;
        delete from public.library_assets as asset
          where asset.id = v_action_row_id
            and asset.library_id = v_library_id;
        update public.library_assets as asset
          set row_index = asset.row_index - 1
          where asset.library_id = v_library_id
            and asset.row_index > v_row_index;
        v_action_row_id := null;
      end if;

      if btrim(v_action) <> '' and v_action_row_id is null then$replacement$;
  v_insert_start constant text := $previous$    elsif v_operation_type = 'insert' then
      if v_after_row_id is not null then$previous$;
  v_scene_insert_start constant text := $replacement$    elsif v_operation_type = 'insert' and v_speech_type = '4' then
      if v_after_row_id is not null then
        select asset.row_index + 1
          into v_row_index
          from public.library_assets as asset
          where asset.id = v_after_row_id
            and asset.library_id = v_library_id;
      elsif coalesce((v_operation ->> 'insertAtStart')::boolean, false) then
        v_row_index := 1;
      else
        select coalesce(max(asset.row_index), 0) + 1
          into v_row_index
          from public.library_assets as asset
          where asset.library_id = v_library_id;
      end if;

      update public.library_assets as asset
        set row_index = asset.row_index + 1
        where asset.library_id = v_library_id
          and asset.row_index >= v_row_index;

      v_speech_row_id := coalesce(v_speech_row_id, gen_random_uuid());
      insert into public.library_assets (id, library_id, name, row_index)
        values (v_speech_row_id, v_library_id, v_speaker, v_row_index);
      insert into public.library_asset_values (asset_id, field_id, value_json)
      values
        (v_speech_row_id, v_type_field_id, to_jsonb('4'::text)),
        (v_speech_row_id, v_name_field_id, to_jsonb(v_speaker)),
        (v_speech_row_id, v_content_field_id, to_jsonb(v_dialogue));
    elsif v_operation_type = 'insert' then
      if v_after_row_id is not null then$replacement$;
begin
  select pg_get_functiondef(to_regprocedure(v_signature)) into v_definition;
  if v_definition is null then
    raise exception 'Missing function %', v_signature;
  end if;

  if position(v_insert_validation in v_definition) = 0 then
    if position(v_scene_insert_validation in v_definition) = 0 then
      raise exception 'Unexpected insert validation body in function %', v_signature;
    end if;
  else
    v_definition := replace(v_definition, v_insert_validation, v_scene_insert_validation);
  end if;

  if position(v_edit_start in v_definition) = 0 then
    if position(v_conversion_edit_start in v_definition) = 0 then
      raise exception 'Unexpected edit body in function %', v_signature;
    end if;
  else
    v_definition := replace(v_definition, v_edit_start, v_conversion_edit_start);
  end if;

  if position(v_scene_insert_start in v_definition) > 0 then
    null;
  elsif position(v_insert_start in v_definition) > 0 then
    v_definition := replace(v_definition, v_insert_start, v_scene_insert_start);
  else
    raise exception 'Unexpected insert body in function %', v_signature;
  end if;

  execute v_definition;
end;
$migration$;
