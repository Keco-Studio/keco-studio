alter table public.script_character_profiles
  add column portrait_asset_id uuid references public.project_game_assets(id) on delete set null;

create function public.validate_script_character_portrait()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.portrait_asset_id is not null and not exists (
    select 1 from public.project_game_assets as asset
    where asset.id = new.portrait_asset_id and asset.project_id = new.project_id
      and asset.category = 'character' and asset.mime_type in ('image/png', 'image/jpeg', 'image/webp')
  ) then
    raise exception 'Character portrait must be an image asset in its project' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_script_character_portrait() from public, anon, authenticated;
create trigger script_character_profiles_validate_portrait
  before insert or update of project_id, portrait_asset_id on public.script_character_profiles
  for each row execute function public.validate_script_character_portrait();
