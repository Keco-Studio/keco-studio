import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

jest.setTimeout(60_000);

const describePostgres = process.env.MCP_OAUTH_XID_DB_TESTS === '1' ? describe : describe.skip;
const image = process.env.MCP_OAUTH_XID_TEST_IMAGE ?? 'public.ecr.aws/supabase/postgres:17.6.1.063';
const migrationPath = path.join(process.cwd(), 'supabase/migrations/20261225000000_fix_mcp_account_grant_binding.sql');
const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const clientId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const otherClientId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const projectId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const sessionId = '11111111-1111-4111-8111-111111111111';
const secondSessionId = '22222222-2222-4222-8222-222222222222';
const rootResource = 'https://example.supabase.co/functions/v1/mcp';

function docker(args: string[], input?: string): string {
  const result = spawnSync('docker', args, { input, encoding: 'utf8', timeout: 45_000 });
  if (result.error || result.status !== 0) {
    throw new Error(`Disposable PostgreSQL command failed: ${result.error?.message ?? result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

function migration(name: string): string {
  return fs.readFileSync(path.join(process.cwd(), 'supabase/migrations', name), 'utf8');
}

describePostgres.each([0, 1, 2])('MCP OAuth binding in PostgreSQL xid epoch %i', epoch => {
  const container = `keco-mcp-xid-${randomUUID()}`;
  let started = false;

  function query(sql: string): string {
    return docker(['exec', '-i', container, 'psql', '-X', '-h', '/tmp', '-U', 'postgres',
      '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'], sql);
  }

  beforeAll(async () => {
    docker(['run', '--detach', '--rm', '--pull', 'never', '--network', 'none',
      '--user', 'postgres', '--name', container, '--entrypoint', 'sh', image, '-ec',
      `initdb -D /tmp/mcp-xid -A trust -U postgres --no-locale --no-sync >/dev/null
       pg_resetwal -e ${epoch} /tmp/mcp-xid >/dev/null
       exec postgres -D /tmp/mcp-xid -k /tmp -c listen_addresses='' -c fsync=off`]);
    started = true;
    const deadline = Date.now() + 30_000;
    while (spawnSync('docker', ['exec', container, 'pg_isready', '-h', '/tmp', '-U', 'postgres'],
      { timeout: 3_000, stdio: 'ignore' }).status !== 0) {
      if (Date.now() >= deadline) throw new Error('Disposable PostgreSQL did not become ready');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    query(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
        $$ SELECT current_setting('request.jwt.claims', true)::jsonb $$;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT (auth.jwt()->>'sub')::uuid $$;
      CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid, oauth_client_id uuid);
      CREATE TABLE auth.oauth_authorizations (
        authorization_id text PRIMARY KEY, user_id uuid, client_id uuid,
        resource text, status text, approved_at timestamptz, expires_at timestamptz
      );
      CREATE TABLE auth.oauth_consents (user_id uuid, client_id uuid, revoked_at timestamptz);
      CREATE TABLE public.projects (id uuid PRIMARY KEY, owner_id uuid);
      CREATE TABLE public.project_collaborators (project_id uuid, user_id uuid, accepted_at timestamptz);
    `);
    query(migration('20260722040000_mcp_oauth_project_grants.sql'));
    query(migration('20260723000000_mcp_oauth_exchange_binding.sql'));
    const accountSql = migration('20260723100000_mcp_account_scope.sql');
    query(accountSql.slice(0, accountSql.indexOf('CREATE OR REPLACE FUNCTION public.mcp_resolve_project_role')));
    if (fs.existsSync(migrationPath)) query(fs.readFileSync(migrationPath, 'utf8'));
  });

  beforeEach(() => {
    query(`
      TRUNCATE public.oauth_mcp_service_grants, public.oauth_project_grants,
        auth.oauth_authorizations, auth.oauth_consents, auth.sessions,
        public.projects, public.project_collaborators CASCADE;
      INSERT INTO public.projects VALUES ('${projectId}', '${ownerId}');
      INSERT INTO auth.oauth_consents VALUES ('${ownerId}', '${clientId}', NULL);
    `);
  });

  afterAll(() => {
    if (started) docker(['rm', '--force', container]);
  });

  it('runs against the requested real transaction epoch', () => {
    expect(query('SELECT floor(pg_current_xact_id()::text::numeric / 4294967296)')).toBe(String(epoch));
  });

  describe.each(['account', 'project'] as const)('%s resource', mode => {
    const resource = mode === 'account' ? rootResource : `${rootResource}/${projectId}`;
    const table = mode === 'account' ? 'oauth_mcp_service_grants' : 'oauth_project_grants';
    const bindingFunction = mode === 'account' ? 'bind_oauth_mcp_service_grant_session' : 'bind_oauth_project_grant_session';

    function authorization(status = 'approved', authorizationResource = resource): string {
      return `INSERT INTO auth.oauth_authorizations VALUES (
        'test-authorization', '${ownerId}', '${clientId}', '${authorizationResource}',
        '${status}', now(), now() + interval '5 minutes');`;
    }

    function session(id = sessionId, user = ownerId, client = clientId): string {
      return `INSERT INTO auth.sessions VALUES ('${id}', '${user}', '${client}');`;
    }

    function exchange(): void {
      query(`BEGIN; ${authorization()} ${session()} DELETE FROM auth.oauth_authorizations; COMMIT;`);
    }

    function grantCount(): string {
      return query(`SELECT count(*) FROM public.${table}`);
    }

    function hasGrant(user = ownerId, client = clientId, sessionClaim = sessionId, requestedResource = resource): string {
      const call = mode === 'account'
        ? `public.has_oauth_mcp_service_grant('${clientId}', '${requestedResource}')`
        : `public.has_oauth_project_grant('${clientId}', '${projectId}', '${requestedResource}')`;
      return query(`SET ROLE authenticated;
        SET request.jwt.claims = '{"sub":"${user}","client_id":"${client}","session_id":"${sessionClaim}"}';
        SELECT ${call};`);
    }

    it('binds the unique session in the code exchange and authorizes that session', () => {
      exchange();
      expect(query(`SELECT session_id FROM public.${table}`)).toBe(sessionId);
      expect(hasGrant()).toBe('t');
    });

    it('preserves an existing grant when the repair is reapplied', () => {
      exchange();
      expect(hasGrant()).toBe('t');
      query(fs.readFileSync(migrationPath, 'utf8'));
      expect(query(`SELECT session_id FROM public.${table}`)).toBe(sessionId);
      expect(hasGrant()).toBe('t');
    });

    it('does not bind a committed session from a different transaction', () => {
      query(session());
      query(`BEGIN; ${authorization()} DELETE FROM auth.oauth_authorizations; COMMIT;`);
      expect(grantCount()).toBe('0');
      expect(hasGrant()).toBe('f');
    });

    it('ignores an older session when binding the exchange session', () => {
      query(session(secondSessionId));
      exchange();
      expect(query(`SELECT session_id FROM public.${table}`)).toBe(sessionId);
      expect(hasGrant(ownerId, clientId, secondSessionId)).toBe('f');
    });

    it('does not bind when no session was created', () => {
      query(`${authorization()} DELETE FROM auth.oauth_authorizations;`);
      expect(grantCount()).toBe('0');
    });

    it.each([
      ['another user', otherUserId, clientId],
      ['another client', ownerId, otherClientId],
    ])('does not bind a session for %s', (_label, user, client) => {
      query(`BEGIN; ${authorization()} ${session(sessionId, user, client)}
        DELETE FROM auth.oauth_authorizations; COMMIT;`);
      expect(grantCount()).toBe('0');
    });

    it('does not bind an ambiguous pair of exchange sessions', () => {
      query(`BEGIN; ${authorization()} ${session()} ${session(secondSessionId)}
        DELETE FROM auth.oauth_authorizations; COMMIT;`);
      expect(grantCount()).toBe('0');
    });

    it.each(['pending', 'denied'])('does not bind a %s authorization', status => {
      query(`BEGIN; ${authorization(status)} ${session()} DELETE FROM auth.oauth_authorizations; COMMIT;`);
      expect(grantCount()).toBe('0');
    });

    it.each(['/', '?extra=1'])('does not bind a noncanonical resource ending in %s', suffix => {
      query(`BEGIN; ${authorization('approved', resource + suffix)} ${session()}
        DELETE FROM auth.oauth_authorizations; COMMIT;`);
      expect(grantCount()).toBe('0');
    });

    it.each([
      ['user', otherUserId, clientId, sessionId],
      ['client', ownerId, otherClientId, sessionId],
      ['session', ownerId, clientId, secondSessionId],
    ])('rejects replay with a different %s claim', (_label, user, client, sessionClaim) => {
      exchange();
      expect(grantCount()).toBe('1');
      expect(hasGrant(user, client, sessionClaim)).toBe('f');
    });

    it('rejects replay against a different resource', () => {
      exchange();
      expect(grantCount()).toBe('1');
      expect(hasGrant(ownerId, clientId, sessionId, `${resource}/other`)).toBe('f');
    });

    it('requires live user consent after a successful exchange', () => {
      exchange();
      expect(hasGrant()).toBe('t');
      query('UPDATE auth.oauth_consents SET revoked_at = now()');
      expect(hasGrant()).toBe('f');
    });

    it('removes the grant when its session is deleted', () => {
      exchange();
      expect(hasGrant()).toBe('t');
      query('DELETE FROM auth.sessions');
      expect(grantCount()).toBe('0');
      expect(hasGrant()).toBe('f');
    });

    it('rolls back the grant together with a failed exchange transaction', () => {
      expect(query(`BEGIN; ${authorization()} ${session()} DELETE FROM auth.oauth_authorizations;
        SELECT count(*) FROM public.${table}; ROLLBACK;`)).toBe('1');
      expect(grantCount()).toBe('0');
    });

    it.each(['anon', 'authenticated', 'service_role'])('does not expose binding or grant-table access to %s', role => {
      expect(query(`SELECT has_function_privilege('${role}', 'public.${bindingFunction}()', 'EXECUTE')`)).toBe('f');
      expect(query(`SELECT has_table_privilege('${role}', 'public.${table}', 'SELECT,INSERT,UPDATE,DELETE')`)).toBe('f');
    });
  });

  it('does not bind a project grant for a nonmember', () => {
    query(`UPDATE public.projects SET owner_id = '${otherUserId}';
      BEGIN;
      INSERT INTO auth.oauth_authorizations VALUES ('test-authorization', '${ownerId}', '${clientId}',
        '${rootResource}/${projectId}', 'approved', now(), now() + interval '5 minutes');
      INSERT INTO auth.sessions VALUES ('${sessionId}', '${ownerId}', '${clientId}');
      DELETE FROM auth.oauth_authorizations;
      COMMIT;`);
    expect(query('SELECT count(*) FROM public.oauth_project_grants')).toBe('0');
  });
});
