import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { buildPersistedPlotGraph } from '@/lib/script-system/buildPersistedPlotGraph';

const container = process.env.SCRIPT_SYNC_TEST_POSTGRES_CONTAINER;
const database = `script_membership_test_${process.pid}_${Date.now()}`;
const migrationPath = 'supabase/migrations/20261225150000_atomic_script_plot_membership.sql';
const libraryId = '10000000-0000-4000-8000-000000000001';
const documentId = '20000000-0000-4000-8000-000000000001';
const fieldIds = [1, 2, 3].map(index => `30000000-0000-4000-8000-00000000000${index}`);
const rowIds = [1, 2, 3, 4, 5, 6].map(index => `40000000-0000-4000-8000-00000000000${index}`);
const plan = {
  version: 2,
  entryPlotNodeId: 'Start',
  storyNodeOrder: ['Line1', 'Line2', 'Line3', 'Line4', 'Line5', 'Line6'],
  nodes: [
    { id: 'Start', title: 'Bus shelter', storyNodeIds: ['Line1', 'Line2'] },
    { id: 'O1', title: 'Start a conversation', storyNodeIds: ['Line3'] },
    { id: 'O1A', title: 'A warm walk together', storyNodeIds: ['Line4'] },
    { id: 'O1B', title: 'A quiet kindness', storyNodeIds: ['Line5'] },
    { id: 'O2', title: 'Passing strangers', storyNodeIds: ['Line6'] },
  ],
  edges: [
    { fromPlotNodeId: 'Start', toPlotNodeId: 'O1', optionText: 'Start a conversation', optionIndex: 0 },
    { fromPlotNodeId: 'Start', toPlotNodeId: 'O2', optionText: 'Watch silently', optionIndex: 1 },
    { fromPlotNodeId: 'O1', toPlotNodeId: 'O1A', optionText: 'Offer an umbrella', optionIndex: 0 },
    { fromPlotNodeId: 'O1', toPlotNodeId: 'O1B', optionText: 'Offer reassurance', optionIndex: 1 },
  ],
};

function sql(statement: string): string {
  return execFileSync('docker', [
    'exec', '-i', container!, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', database,
  ], { input: statement, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

function literal(value: unknown): string {
  return `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
}

function mutate(operation: Record<string, unknown>, origin = false): void {
  const operations = literal([{
    libraryId, typeFieldId: fieldIds[0], nameFieldId: fieldIds[1], contentFieldId: fieldIds[2],
    speaker: 'Rain', action: '', dialogue: 'Edited dialogue', speechType: '1', ...operation,
  }]);
  sql(`select * from public.${origin
    ? 'replace_document_with_markdown_and_sync_origin_script'
    : 'replace_document_with_markdown_and_sync_tables'}(
      '${documentId}', null, null, 1, 0, '{}', '', 'before', '', 'after', ${operations}
      ${origin ? `, '${libraryId}', public.script_dialogue_origin_fingerprint('${libraryId}')` : ''}
    );`);
}

function saved() {
  return JSON.parse(sql(`select jsonb_build_object(
    'plan', library.plot_plan,
    'rowIds', (select jsonb_agg(asset.id order by asset.row_index, asset.created_at, asset.id)
      from public.library_assets asset where asset.library_id = library.id)
  ) from public.libraries library where library.id = '${libraryId}';`)) as {
    plan: typeof plan; rowIds: string[];
  };
}

function expectOriginalTree() {
  const state = saved();
  expect(state.plan.storyNodeOrder).toHaveLength(state.rowIds.length);
  expect(state.plan.edges).toEqual(plan.edges);
  expect(state.plan.nodes.map(node => [node.id, node.title])).toEqual(plan.nodes.map(node => [node.id, node.title]));
  const graph = buildPersistedPlotGraph(state.plan, state.rowIds.length);
  expect(graph?.nodes).toHaveLength(5);
  expect(graph?.edges.map(edge => [edge.from, edge.to])).toEqual([
    ['Start', 'O1'], ['Start', 'O2'], ['O1', 'O1A'], ['O1', 'O1B'],
  ]);
  return state;
}

const describePostgres = container ? describe : describe.skip;

describePostgres('atomic Script dialogue plot membership', () => {
  let databaseCreated = false;

  beforeAll(() => {
    execFileSync('docker', ['exec', container!, 'createdb', '-U', 'postgres', database]);
    databaseCreated = true;
    sql(`
      create schema auth;
      create function auth.uid() returns uuid language sql as $$ select '90000000-0000-4000-8000-000000000001'::uuid $$;
      create function public.is_project_owner(uuid, uuid) returns boolean language sql as $$ select true $$;
      create function public.is_editor_or_admin_collaborator(uuid, uuid) returns boolean language sql as $$ select false $$;
      create table public.projects (id uuid primary key, updated_at timestamptz);
      create table public.folders (id uuid primary key, updated_at timestamptz);
      create table public.documents (id uuid primary key, content text, collab_epoch bigint default 1,
        collab_revision bigint default 0, yjs_state text, updated_at timestamptz default now());
      create table public.libraries (id uuid primary key, project_id uuid, folder_id uuid,
        source_document_id uuid, document_export_type text, plot_plan jsonb, updated_at timestamptz);
      create table public.library_field_definitions (id uuid primary key, library_id uuid);
      create table public.library_assets (id uuid primary key, library_id uuid, name text,
        row_index integer, created_at timestamptz default now());
      create table public.library_asset_values (asset_id uuid references public.library_assets(id) on delete cascade,
        field_id uuid, value_json jsonb, primary key(asset_id, field_id));
      create function public.replace_document_with_markdown(uuid,uuid,uuid,bigint,bigint,uuid[],text,text,text,text)
      returns void language sql as $$
        update public.documents set content = $10, collab_revision = collab_revision + 1 where id = $1;
      $$;
    `);
    for (const file of [
      '20260813110000_script_dialogue_mutation_rpc.sql',
      '20260814090000_atomic_script_dialogue_document_table_sync.sql',
      '20260928150000_atomic_origin_script_dialogue_sync.sql',
      '20261225090000_atomic_origin_script_scene_sync.sql',
      '20261225100000_atomic_script_scene_restore_and_conversion.sql',
    ]) sql(fs.readFileSync(path.join(process.cwd(), 'supabase/migrations', file), 'utf8'));
    sql(fs.readFileSync(migrationPath, 'utf8'));
  }, 30000);

  afterAll(() => {
    if (databaseCreated) {
      execFileSync('docker', ['exec', container!, 'dropdb', '--if-exists', '-U', 'postgres', database]);
    }
  });

  beforeEach(() => {
    sql(`truncate public.library_asset_values, public.library_assets, public.library_field_definitions,
      public.libraries, public.documents;
      insert into public.documents(id, content) values ('${documentId}', 'before');
      insert into public.libraries(id, project_id, source_document_id, document_export_type, plot_plan)
        values ('${libraryId}', '${documentId}', '${documentId}', 'script', ${literal(plan)});
      insert into public.library_field_definitions(id, library_id) values
        ${fieldIds.map(fieldId => `('${fieldId}', '${libraryId}')`).join(',')};
      insert into public.library_assets(id, library_id, name, row_index) values
        ${rowIds.map((rowId, index) => `('${rowId}', '${libraryId}', 'Original text', ${index + 1})`).join(',')};
    `);
  });

  it('keeps five branches and four choices after inserting dialogue, then reloading', () => {
    mutate({ type: 'insert', afterRowId: rowIds[2] }, true);
    const state = expectOriginalTree();
    expect(state.rowIds).toHaveLength(8);
    expect(state.plan.nodes[1].storyNodeIds).toHaveLength(3);
    expect(sql(`select content from public.documents where id = '${documentId}'`)).toBe('after');
  });

  it('removes deleted dialogue membership without changing surviving topology', () => {
    mutate({ type: 'delete', actionRowId: rowIds[0], speechRowId: null });
    const state = expectOriginalTree();
    expect(state.plan.nodes[0].storyNodeIds).toEqual(['Line2']);
  });

  it('tracks actual generated IDs when editing adds an action before speech', () => {
    mutate({ type: 'edit', actionRowId: null, speechRowId: rowIds[3], action: 'Laughs happily' });
    const state = expectOriginalTree();
    expect(state.rowIds).toHaveLength(7);
    expect(state.plan.nodes[2].storyNodeIds).toHaveLength(2);
  });

  it('tracks action removal when converting paired dialogue into a scene', () => {
    mutate({ type: 'edit', actionRowId: rowIds[0], speechRowId: rowIds[1], speechType: '4', removeActionRow: true });
    expect(expectOriginalTree().rowIds).toHaveLength(5);
  });

  it('inserts a scene as one row and assigns it to the surrounding branch', () => {
    mutate({ type: 'insert', afterRowId: rowIds[3], speechType: '4' });
    const state = expectOriginalTree();
    expect(state.rowIds).toHaveLength(7);
    expect(state.plan.nodes[2].storyNodeIds).toHaveLength(2);
  });

  it('removes an empty ending and only its incoming edge, without merging endings', () => {
    mutate({ type: 'delete', speechRowId: rowIds[4] });
    const state = saved();
    expect(state.plan.nodes.map(node => node.id)).toEqual(['Start', 'O1', 'O1A', 'O2']);
    expect(state.plan.edges).toEqual(plan.edges.slice(0, 3));
    expect(buildPersistedPlotGraph(state.plan, 5)?.nodes).toHaveLength(4);
  });

  it('does not modify plot identity, edges, or routing cells for content-only edits', () => {
    sql(`insert into public.library_asset_values values ('${rowIds[0]}', '${fieldIds[0]}', '"Jump O1"');`);
    mutate({ type: 'edit', speechRowId: rowIds[3], action: '' });
    expect(saved().plan).toEqual(plan);
    expect(sql(`select value_json from public.library_asset_values where asset_id = '${rowIds[0]}'`)).toBe('"Jump O1"');
  });

  it('leaves ordinary sibling Tables without plot plans', () => {
    sql(`update public.libraries set document_export_type = 'table', plot_plan = null;`);
    mutate({ type: 'insert', afterRowId: rowIds[0] });
    expect(saved().plan).toBeNull();
    expect(saved().rowIds).toHaveLength(8);
  });

  it('also preserves membership for the existing empty-dialogue insert RPC', () => {
    sql(`select public.insert_script_dialogue_block('${libraryId}', '${rowIds[3]}', 'Rain', '1',
      '${fieldIds[0]}', '${fieldIds[1]}', '${fieldIds[2]}');`);
    expect(expectOriginalTree().plan.nodes[2].storyNodeIds).toHaveLength(3);
  });

  it('also preserves membership for the existing dialogue delete RPC', () => {
    sql(`select public.delete_script_dialogue_block('${libraryId}', null, '${rowIds[0]}');`);
    expect(expectOriginalTree().plan.nodes[0].storyNodeIds).toEqual(['Line2']);
  });

  it('recovers a stale row-encoded plan without rebuilding edges from routing cells', () => {
    const rowPlan = {
      ...plan,
      storyNodeOrder: rowIds.map(rowId => `Row${rowId.replaceAll('-', '')}`),
      nodes: plan.nodes.map(node => ({ ...node, storyNodeIds: node.storyNodeIds.map(storyId => (
        `Row${rowIds[Number(storyId.slice(4)) - 1].replaceAll('-', '')}`
      )) })),
    };
    sql(`update public.libraries set plot_plan = ${literal(rowPlan)};
      insert into public.library_assets(id, library_id, row_index) values
        ('40000000-0000-4000-8000-000000000007', '${libraryId}', 7);`);
    mutate({ type: 'insert', afterRowId: rowIds[2] });
    expect(expectOriginalTree().rowIds).toHaveLength(9);
  });

  it('rolls back source and rows when stale legacy membership cannot be identified safely', () => {
    sql(`insert into public.library_assets(id, library_id, row_index) values
      ('40000000-0000-4000-8000-000000000007', '${libraryId}', 7);`);
    expect(() => mutate({ type: 'insert', afterRowId: rowIds[2] })).toThrow();
    expect(saved().rowIds).toHaveLength(7);
    expect(saved().plan).toEqual(plan);
    expect(sql(`select content from public.documents where id = '${documentId}'`)).toBe('before');
  });

  it('supports legacy version-one plans without changing branch identity', () => {
    const { storyNodeOrder: _order, ...legacy } = plan;
    sql(`update public.libraries set plot_plan = ${literal({ ...legacy, version: 1 })}`);
    mutate({ type: 'insert', afterRowId: rowIds[2] });
    expect(expectOriginalTree().plan.version).toBe(2);
  });

  it('rejects a row-encoded plan with no surviving row anchors rather than collapsing all branches', () => {
    const unrelated = plan.storyNodeOrder.map((_, index) => `Row5000000000004000800000000000000${index}`);
    const stale = {
      ...plan, storyNodeOrder: unrelated,
      nodes: plan.nodes.map(node => ({ ...node, storyNodeIds: node.storyNodeIds.map(storyId => (
        unrelated[Number(storyId.slice(4)) - 1]
      )) })),
    };
    sql(`update public.libraries set plot_plan = ${literal(stale)}`);
    expect(() => mutate({ type: 'insert', afterRowId: rowIds[2] })).toThrow();
    expect(saved().rowIds).toEqual(rowIds);
    expect(saved().plan).toEqual(stale);
  });

  it('keeps a scene inserted before the first row in the opening, and appended dialogue in the last ending', () => {
    mutate({ type: 'insert', afterRowId: null, insertAtStart: true, speechType: '4' });
    expect(expectOriginalTree().plan.nodes[0].storyNodeIds).toHaveLength(3);
    mutate({ type: 'insert', afterRowId: null });
    expect(expectOriginalTree().plan.nodes[4].storyNodeIds).toHaveLength(3);
  });

  it('clears the plan when its final rows are removed, without retaining dangling branches', () => {
    sql(`delete from public.library_assets where id <> '${rowIds[0]}';
      update public.libraries set plot_plan = ${literal({
        ...plan, storyNodeOrder: ['Line1'], nodes: [{ ...plan.nodes[0], storyNodeIds: ['Line1'] }], edges: [],
      })}`);
    mutate({ type: 'delete', speechRowId: rowIds[0] });
    expect(saved()).toEqual({ plan: null, rowIds: null });
  });

  it('preserves topology through consecutive insert, edit, delete, and reload', () => {
    mutate({ type: 'insert', afterRowId: rowIds[2] });
    const inserted = expectOriginalTree().rowIds.filter(rowId => !rowIds.includes(rowId));
    mutate({ type: 'edit', speechRowId: inserted[1], actionRowId: inserted[0], action: 'Laughs' });
    expectOriginalTree();
    mutate({ type: 'delete', speechRowId: inserted[1], actionRowId: inserted[0] });
    expect(saved()).toEqual({ plan, rowIds });
  });

  it('can be reapplied without duplicating synchronization or changing permissions', () => {
    sql(fs.readFileSync(migrationPath, 'utf8'));
    sql(fs.readFileSync(migrationPath, 'utf8'));
    mutate({ type: 'insert', afterRowId: rowIds[2] });
    expect(expectOriginalTree().rowIds).toHaveLength(8);
    expect(sql(`select has_function_privilege('authenticated',
      'public.remap_script_plot_membership(jsonb,uuid[],uuid[],uuid)', 'execute')`)).toBe('f');
  });
});
