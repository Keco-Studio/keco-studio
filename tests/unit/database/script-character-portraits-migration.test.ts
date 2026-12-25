import fs from 'node:fs';
import path from 'node:path';

const migration = fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20261225140000_script_character_portraits.sql'), 'utf8');

describe('Script character portrait migration', () => {
  it('links portraits to durable project assets without public image URLs', () => {
    expect(migration).toMatch(/add column portrait_asset_id uuid references public\.project_game_assets\(id\) on delete set null/i);
    expect(migration).not.toMatch(/disable row level security|storage\.buckets|public_url/i);
  });

  it('enforces image type and same-project provenance on insert and replacement', () => {
    expect(migration).toMatch(/asset\.id = new\.portrait_asset_id and asset\.project_id = new\.project_id/i);
    expect(migration).toMatch(/asset\.category = 'character' and asset\.mime_type in \('image\/png', 'image\/jpeg', 'image\/webp'\)/i);
    expect(migration).toMatch(/before insert or update of project_id, portrait_asset_id/i);
    expect(migration).toMatch(/revoke all on function public\.validate_script_character_portrait\(\) from public, anon, authenticated/i);
  });
});
