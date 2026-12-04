import { readFileSync } from 'node:fs';
import path from 'node:path';

const migrationPath = path.join(
  process.cwd(),
  'supabase/migrations/20261202090000_level_design_mvp.sql',
);

describe('Level Design database contract', () => {
  const sql = readFileSync(migrationPath, 'utf8');

  it('stores project drafts and ordered versioned pages', () => {
    expect(sql).toMatch(/create table public\.level_design_drafts/i);
    expect(sql).toMatch(/project_id uuid not null references public\.projects\(id\) on delete cascade/i);
    expect(sql).toMatch(/create unique index level_design_drafts_project_name_idx[\s\S]+lower\(btrim\(name\)\)/i);
    expect(sql).toMatch(/create table public\.level_design_pages/i);
    expect(sql).toMatch(/draft_id uuid not null references public\.level_design_drafts\(id\) on delete cascade/i);
    expect(sql).toMatch(/scene jsonb not null/i);
    expect(sql).toMatch(/revision integer not null default 1/i);
    expect(sql).toMatch(/unique \(draft_id, position\)/i);
  });

  it('grants project reads while restricting writes to writable members and RPCs', () => {
    expect(sql).toMatch(/alter table public\.level_design_drafts enable row level security/i);
    expect(sql).toMatch(/alter table public\.level_design_pages enable row level security/i);
    expect(sql).toMatch(/public\.user_has_project_access\([\s\S]+auth\.uid/i);
    expect(sql).toMatch(/public\.is_editor_or_admin_collaborator\([\s\S]+auth\.uid/i);
    expect(sql).toMatch(/revoke all on table public\.level_design_drafts, public\.level_design_pages from public, anon, authenticated/i);
    expect(sql).toMatch(/grant select on table public\.level_design_drafts, public\.level_design_pages to authenticated/i);
  });

  it('creates a draft with its first page atomically', () => {
    const body = sql.slice(sql.indexOf('create or replace function public.create_level_design_draft'));
    expect(body).toMatch(/insert into public\.level_design_drafts/i);
    expect(body).toMatch(/insert into public\.level_design_pages/i);
    expect(body).toMatch(/'Level 1'/i);
    expect(body).toMatch(/public\.level_design_empty_scene\(\)/i);
    const emptyScene = sql.slice(sql.indexOf('create or replace function public.level_design_empty_scene'));
    expect(emptyScene).toMatch(/'schemaVersion', 1/i);
  });

  it('uses compare-and-swap saves and stable conflict errors', () => {
    const body = sql.slice(sql.indexOf('create or replace function public.save_level_design_page'));
    expect(body).toMatch(/p_expected_revision integer/i);
    expect(body).toMatch(/revision = p_expected_revision/i);
    expect(body).toMatch(/revision = revision \+ 1/i);
    expect(body).toMatch(/errcode = '40001'/i);
    expect(body).toMatch(/LEVEL_DESIGN_CONFLICT/i);
  });

  it('protects the last page and validates complete reorder sets', () => {
    const deleteBody = sql.slice(sql.indexOf('create or replace function public.delete_level_design_page'));
    expect(deleteBody).toMatch(/LEVEL_DESIGN_LAST_PAGE/i);
    expect(deleteBody).toMatch(/for update/i);

    const reorderBody = sql.slice(sql.indexOf('create or replace function public.reorder_level_design_pages'));
    expect(reorderBody).toMatch(/cardinality\(p_page_ids\)/i);
    expect(reorderBody).toMatch(/LEVEL_DESIGN_PAGE_SET_MISMATCH/i);
    expect(reorderBody).toMatch(/with ordinality/i);
  });
});
