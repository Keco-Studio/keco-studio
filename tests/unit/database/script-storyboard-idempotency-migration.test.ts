import fs from 'node:fs';
import path from 'node:path';

const migration = fs.readFileSync(
  path.join(
    process.cwd(),
    'supabase/migrations/20261225110000_script_storyboard_idempotency.sql',
  ),
  'utf8',
);

describe('Script Storyboard idempotency migration', () => {
  it('serializes project and Script scoped creation in one database transaction', () => {
    const lock = migration.search(/pg_advisory_xact_lock/i);
    const recheck = migration.search(/from public\.storyboards/i);
    const insert = migration.search(/insert into public\.storyboards/i);

    expect(migration).toMatch(
      /create or replace function public\.create_script_storyboard_idempotent/i,
    );
    expect(migration).toMatch(/security definer\s+set search_path = ''/i);
    expect(migration).toMatch(/public\.mcp_require_writer\(p_project_id\)/i);
    expect(migration).toMatch(
      /hashtextextended\([\s\S]*p_project_id::text[\s\S]*p_script_library_id::text/i,
    );
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(recheck);
    expect(recheck).toBeLessThan(insert);
    expect(migration).toMatch(
      /where storyboard\.project_id = p_project_id[\s\S]*storyboard\.source_script_library_id = p_script_library_id[\s\S]*order by storyboard\.updated_at desc/i,
    );
    expect(migration).toMatch(/'reused', true/i);
    expect(migration).toMatch(/'reused', false/i);
  });

  it('keeps authority and validation inside the RPC without table constraints', () => {
    expect(migration).toMatch(/public\.storyboard_content_is_valid\(p_content\)/i);
    expect(migration).toMatch(/p_content #>> '\{source,libraryId\}'/i);
    expect(migration).toMatch(
      /revoke all on function public\.create_script_storyboard_idempotent[\s\S]*from public, anon, service_role/i,
    );
    expect(migration).toMatch(
      /grant execute on function public\.create_script_storyboard_idempotent[\s\S]*to authenticated/i,
    );
    expect(migration).not.toMatch(/create\s+unique\s+index/i);
    expect(migration).not.toMatch(/alter\s+table\s+public\.storyboards/i);
  });
});
