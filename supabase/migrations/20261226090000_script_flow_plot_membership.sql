do $migration$
declare
  v_signature constant text := 'public.save_script_flow_base(uuid,uuid,uuid,text,uuid,text,jsonb,jsonb)';
  v_definition text;
  v_previous constant text := $previous$plot_plan=coalesce(p_state->'pastePlotPlan',plot_plan)$previous$;
  v_replacement constant text := $replacement$plot_plan=coalesce(p_state->'pastePlotPlan',public.remap_script_plot_membership(
   plot_plan,
   array(select (asset.value->>'id')::uuid
     from jsonb_array_elements(v_data->'assets') with ordinality as asset(value, position)
     order by asset.position),
   array(select (asset.value->>'id')::uuid
     from jsonb_array_elements(p_rows) with ordinality as asset(value, position)
     order by asset.position)
 ))$replacement$;
begin
  select pg_get_functiondef(to_regprocedure(v_signature)) into v_definition;
  if v_definition is null then
    raise exception 'Missing function %', v_signature;
  end if;
  if position(v_replacement in v_definition) > 0 then
    return;
  end if;
  if position(v_previous in v_definition) = 0 then
    raise exception 'Unexpected plot membership body in function %', v_signature;
  end if;
  execute replace(v_definition, v_previous, v_replacement);
end;
$migration$;
