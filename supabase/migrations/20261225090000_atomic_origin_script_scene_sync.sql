-- Extend the existing atomic Script source/table transaction for UI-created
-- dialogue blocks and deterministic Type 4 scene edits. Keep the upgrade
-- guarded so an unexpected production function body fails closed.

do $migration$
declare
  v_table_signature constant text :=
    'public.replace_document_with_markdown_and_sync_tables(uuid,uuid,uuid,bigint,bigint,uuid[],text,text,text,text,jsonb)';
  v_origin_signature constant text :=
    'public.replace_document_with_markdown_and_sync_origin_script(uuid,uuid,uuid,bigint,bigint,uuid[],text,text,text,text,jsonb,uuid,text)';
  v_definition text;
  v_type3_validation constant text :=
    $previous$v_operation_type = 'edit' and v_speech_type not in ('1', '2', '3')$previous$;
  v_type4_validation constant text :=
    $replacement$v_operation_type = 'edit' and v_speech_type not in ('1', '2', '3', '4')$replacement$;
  v_edit_only constant text :=
    $previous$operation.value ->> 'type' <> 'edit'$previous$;
  v_edit_insert_delete constant text :=
    $replacement$operation.value ->> 'type' not in ('edit', 'insert', 'delete')$replacement$;
begin
  select pg_get_functiondef(to_regprocedure(v_table_signature)) into v_definition;
  if v_definition is null then
    raise exception 'Missing function %', v_table_signature;
  end if;
  if position(v_type3_validation in v_definition) = 0 then
    if position(v_type4_validation in v_definition) = 0 then
      raise exception 'Unexpected value validation body in function %', v_table_signature;
    end if;
  else
    v_definition := replace(v_definition, v_type3_validation, v_type4_validation);
  end if;
  execute v_definition;

  select pg_get_functiondef(to_regprocedure(v_origin_signature)) into v_definition;
  if v_definition is null then
    raise exception 'Missing function %', v_origin_signature;
  end if;
  if position(v_edit_only in v_definition) = 0 then
    if position(v_edit_insert_delete in v_definition) = 0 then
      raise exception 'Unexpected operation validation body in function %', v_origin_signature;
    end if;
  else
    v_definition := replace(v_definition, v_edit_only, v_edit_insert_delete);
  end if;
  execute v_definition;
end;
$migration$;
