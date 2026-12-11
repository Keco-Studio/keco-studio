# Level Design MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a standalone project-scoped Level Design tool with persistent multi-page whitebox editing, annotations, recovery, and PNG/ZIP export while leaving Map untouched.

**Architecture:** A dedicated `/level-design` product route owns a vertical `src/features/level-design` module. PostgreSQL tables and security-definer RPCs persist versioned page scenes with compare-and-swap revisions; a pure TypeScript reducer drives an SVG editor and bounded undo history. React Query loads project/draft/page data, while local storage protects unsaved scenes and browser-only export serializes the same validated scene contract.

**Tech Stack:** Next.js 16, React 19, TypeScript 5.9, Supabase/PostgreSQL, Zod 3, TanStack Query 5, SVG, dnd-kit, JSZip 3, Jest/Testing Library, Playwright

**Spec:** `docs/superpowers/specs/2026-12-01-level-design-mvp-design.md`

## Global Constraints

- Keep `/create-map`, Map tables, Map services, and the existing `Map` navigation entry behaviorally unchanged.
- `Level Design` is a separate child of the Design product group and uses `/level-design`.
- One project can own multiple drafts; one draft owns one or more ordered pages.
- Scene payloads use strict `schemaVersion: 1` validation at browser and database-service boundaries.
- Owners, accepted admins, and accepted editors may write; accepted viewers are read-only.
- Autosave failures preserve local work; stale revisions never overwrite server state.
- MVP export is browser-side PNG for one page and ZIP-of-PNG for all pages; it creates no project Asset or Map record.
- AI effect-image generation and real-time co-editing are outside this plan.

---

### Task 1: Product Navigation And Empty Workspace Shell

**Files:**
- Create: `src/lib/level-design/isLevelDesignPath.ts`
- Create: `src/lib/level-design/projectPreference.ts`
- Create: `src/app/(dashboard)/level-design/page.tsx`
- Create: `src/features/level-design/LevelDesignWorkspace.tsx`
- Create: `src/features/level-design/LevelDesignWorkspace.module.css`
- Modify: `src/lib/create-map/productNavigation.ts`
- Modify: `src/components/layout/LeftNav.tsx`
- Modify: `src/components/layout/DashboardLayout.tsx`
- Modify: `src/lib/utils/routeParams.ts`
- Test: `tests/unit/level-design/navigation.test.tsx`
- Test: `tests/unit/layout/leftnav-design-group.test.tsx`
- Test: `tests/unit/layout/leftnav-wiring.test.ts`

**Interfaces:**
- Consumes: shared active-project preference functions from `src/lib/projects/activeProjectPreference.ts`.
- Produces: `isLevelDesignPath(pathname): boolean`, `readLevelDesignProjectPreference()`, `writeLevelDesignProjectPreference(preference)`, and `ProductNavigationItem = 'levelDesign'` support.

- [ ] **Step 1: Write failing navigation tests**

```tsx
expect(getProductNavigationState('/level-design').levelDesign).toBe(true);
expect(getProductNavigationState('/level-design').createMap).toBe(false);
expect(getProductNavigationDestination('/projects', 'levelDesign')).toBe('/level-design');
expect(getProductNavigationDestination('/level-design', 'createMap')).toBe('/create-map');

render(<LeftNav />);
fireEvent.click(screen.getByRole('button', { name: 'Design' }));
expect(within(screen.getByRole('group', { name: 'Design tools' }))
  .getAllByRole('button').map((button) => button.getAttribute('aria-label')))
  .toEqual(['Simulator', 'Script', 'Level Design', 'Map', 'System']);
```

- [ ] **Step 2: Run the tests and verify RED**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/navigation.test.tsx tests/unit/layout/leftnav-design-group.test.tsx tests/unit/layout/leftnav-wiring.test.ts`

Expected: FAIL because `levelDesign` and the route do not exist.

- [ ] **Step 3: Add the route, preference, navigation state, and dedicated-workspace chrome**

```ts
export function isLevelDesignPath(pathname: string | null): boolean {
  return pathname === '/level-design' || Boolean(pathname?.startsWith('/level-design/'));
}

export type LevelDesignProjectPreference = { projectId: string; projectName: string };
export const LEVEL_DESIGN_PROJECT_EVENT = 'keco-level-design-project';
```

Add `levelDesign` to `ProductNavigationItem`, navigation state, active project resolution, and destination resolution. Add a `Level Design` button before `Map` in `LeftNav`; use an inline ruler/blocks SVG icon so no new image package is required. Hide Studio's sidebar for `/level-design` in `DashboardLayout`, but keep the shared TopBar and product rail.

- [ ] **Step 4: Render the workspace empty state**

```tsx
export function LevelDesignWorkspace() {
  return (
    <main className={styles.workspace} data-testid="level-design-workspace">
      <aside className={styles.sidebar} aria-label="Level design drafts">
        <h1>Level Design</h1>
      </aside>
      <section className={styles.empty} aria-label="Level design editor">
        <h2>Create a level draft</h2>
        <p>Block out terrain, markers, and notes across multiple level pages.</p>
      </section>
    </main>
  );
}
```

- [ ] **Step 5: Run focused tests and commit**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/navigation.test.tsx tests/unit/layout/leftnav-design-group.test.tsx tests/unit/layout/leftnav-wiring.test.ts tests/unit/create-map/create-map-shell.test.ts`

Expected: PASS, including the unchanged Create Map shell test.

Commit: `feat: add level design product entry`

---

### Task 2: Versioned Scene Model And Pure Editing History

**Files:**
- Create: `src/features/level-design/model/scene.ts`
- Create: `src/features/level-design/model/editorReducer.ts`
- Create: `src/features/level-design/model/editorHistory.ts`
- Test: `tests/unit/level-design/scene.test.ts`
- Test: `tests/unit/level-design/editor-reducer.test.ts`
- Test: `tests/unit/level-design/editor-history.test.ts`

**Interfaces:**
- Produces: `LevelDesignSceneV1Schema`, `LevelDesignSceneV1`, `LevelElement`, `createEmptyLevelDesignScene()`, `snapToGrid(value, gridSize)`, `applyLevelDesignCommand(scene, command)`, and `createEditorHistory(scene)`.
- Later tasks consume the exact scene and command types from this task.

- [ ] **Step 1: Write schema and default-scene tests**

```ts
const scene = createEmptyLevelDesignScene();
expect(LevelDesignSceneV1Schema.parse(scene)).toEqual(scene);
expect(scene).toMatchObject({
  schemaVersion: 1,
  size: { width: 1600, height: 900 },
  grid: { visible: true, size: 32 },
  layers: {
    terrain: { visible: true, locked: false },
    markers: { visible: true, locked: false },
  },
  elements: [],
});
expect(LevelDesignSceneV1Schema.safeParse({ ...scene, schemaVersion: 2 }).success).toBe(false);
```

- [ ] **Step 2: Run the schema test and verify RED**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/scene.test.ts`

Expected: FAIL because the scene module does not exist.

- [ ] **Step 3: Implement strict discriminated scene schemas**

```ts
export const TerrainBlockSchema = BaseElementSchema.extend({
  kind: z.literal('terrain'), layer: z.literal('terrain'), width: PositiveSize,
  height: PositiveSize, traversal: z.enum(['neutral', 'passable', 'blocked', 'conditional']),
  notes: z.string().max(500),
}).strict();

export const MarkerSchema = BaseElementSchema.extend({
  kind: z.literal('marker'), layer: z.literal('markers'),
  markerType: z.enum(['spawn', 'player', 'npc', 'door', 'portal']),
  name: z.string().max(160), notes: z.string().max(500),
}).strict();
```

Add `TextLabelSchema` with `text`, `fontSize`, `color`, and nullable `{x,y}` anchor. Cap scene elements at 2,000 and validate canvas dimensions, finite coordinates, positive grid sizes, and unique element IDs.

- [ ] **Step 4: Write reducer and history tests**

```ts
const added = applyLevelDesignCommand(scene, { type: 'add', element: block });
expect(added.elements).toEqual([block]);
expect(applyLevelDesignCommand(added, {
  type: 'move', ids: [block.id], dx: 17, dy: 17,
}).elements[0]).toMatchObject({ x: 32, y: 32 });
expect(applyLevelDesignCommand({ ...added, layers: { ...added.layers,
  terrain: { visible: true, locked: true } } }, {
  type: 'delete', ids: [block.id],
})).toEqual(expect.objectContaining({ elements: [block] }));

const history = createEditorHistory(scene);
const next = history.execute({ type: 'add', element: block });
expect(next.undo().scene.elements).toHaveLength(0);
expect(next.undo().redo().scene.elements).toEqual([block]);
```

- [ ] **Step 5: Implement immutable commands and bounded history**

```ts
export type LevelDesignCommand =
  | { type: 'add'; element: LevelElement }
  | { type: 'move'; ids: string[]; dx: number; dy: number }
  | { type: 'resize'; id: string; x: number; y: number; width: number; height: number }
  | { type: 'update'; ids: string[]; patch: LevelElementPatch }
  | { type: 'delete'; ids: string[] }
  | { type: 'set-layer'; layer: LevelLayer; patch: Partial<LevelLayerState> }
  | { type: 'set-grid-visible'; visible: boolean };
```

The reducer ignores commands targeting locked layers, snaps block/marker coordinates to the current grid, clamps elements inside scene bounds, and returns the original reference for no-ops. History stores at most 100 validated scene snapshots and clears redo after a new command.

- [ ] **Step 6: Run model tests and commit**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/scene.test.ts tests/unit/level-design/editor-reducer.test.ts tests/unit/level-design/editor-history.test.ts`

Expected: PASS.

Commit: `feat: define level design scene editing model`

---

### Task 3: Persistent Draft/Page Database Contract

**Files:**
- Create: `supabase/migrations/20261202090000_level_design_mvp.sql`
- Create: `tests/unit/database/level-design-migration.test.ts`

**Interfaces:**
- Produces PostgreSQL tables `level_design_drafts`, `level_design_pages` and RPCs `create_level_design_draft`, `create_level_design_page`, `duplicate_level_design_page`, `reorder_level_design_pages`, `delete_level_design_page`, and `save_level_design_page`.
- `save_level_design_page(p_page_id uuid, p_expected_revision integer, p_scene jsonb)` returns the updated page row and raises `LEVEL_DESIGN_CONFLICT` with SQLSTATE `40001` for stale revisions.

- [ ] **Step 1: Write the migration contract test**

```ts
expect(sql).toMatch(/create table public\.level_design_drafts/i);
expect(sql).toMatch(/create table public\.level_design_pages/i);
expect(sql).toMatch(/unique \(draft_id, position\)/i);
expect(sql).toMatch(/public\.user_has_project_access/i);
expect(sql).toMatch(/public\.is_editor_or_admin_collaborator/i);
expect(sql).toMatch(/create or replace function public\.save_level_design_page/i);
expect(sql).toMatch(/p_expected_revision[\s\S]+revision = p_expected_revision/i);
expect(sql).toMatch(/errcode = '40001'[\s\S]+LEVEL_DESIGN_CONFLICT/i);
expect(sql).toMatch(/LEVEL_DESIGN_LAST_PAGE/i);
expect(sql).toMatch(/revoke all on table public\.level_design_drafts/i);
```

- [ ] **Step 2: Run the migration test and verify RED**

Run: `npm run test:unit -- --runInBand tests/unit/database/level-design-migration.test.ts`

Expected: FAIL because the migration does not exist.

- [ ] **Step 3: Create tables, indexes, RLS, and grants**

```sql
create table public.level_design_drafts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index level_design_drafts_project_name_idx
  on public.level_design_drafts(project_id, lower(btrim(name)));
```

Create the pages table with `scene jsonb`, `revision integer check (revision > 0)`, and unique `(draft_id, position)`. SELECT policies call `user_has_project_access`; draft write policies require project ownership or `is_editor_or_admin_collaborator`. Pages are mutated only through the RPCs, so authenticated users receive SELECT but not direct INSERT/UPDATE/DELETE grants.

- [ ] **Step 4: Implement atomic RPCs**

`create_level_design_draft` validates permission, inserts the draft and a `Level 1` page with the canonical empty V1 scene, and returns JSON containing both rows. Reorder takes `uuid[]`, verifies it exactly matches the draft's page IDs, temporarily offsets positions, and writes contiguous zero-based positions. Delete locks the draft's pages and raises `LEVEL_DESIGN_LAST_PAGE` when one remains. Save validates top-level scene invariants and updates only when `revision = p_expected_revision`.

- [ ] **Step 5: Run migration tests and commit**

Run: `npm run test:unit -- --runInBand tests/unit/database/level-design-migration.test.ts tests/unit/database/migration-version-uniqueness.test.ts`

Expected: PASS.

Commit: `feat: persist level design drafts and pages`

---

### Task 4: Typed Supabase Service And Project/Draft Data Hooks

**Files:**
- Create: `src/features/level-design/services/levelDesignService.ts`
- Create: `src/features/level-design/hooks/useLevelDesignData.ts`
- Test: `tests/unit/level-design/level-design-service.test.ts`
- Test: `tests/unit/level-design/level-design-data.test.tsx`

**Interfaces:**
- Consumes: `LevelDesignSceneV1Schema` and the Task 3 RPC names.
- Produces: `createLevelDesignService(supabase)` with `listProjects`, `getProjectRole`, `listDrafts`, `loadDraft`, `createDraft`, `renameDraft`, `deleteDraft`, `createPage`, `duplicatePage`, `renamePage`, `reorderPages`, `deletePage`, and `savePage`.
- Produces: `useLevelDesignData(projectId, draftId)` query/mutation facade.

- [ ] **Step 1: Write service tests against a chained Supabase mock**

```ts
await expect(service.savePage({
  pageId: PAGE_ID, expectedRevision: 4, scene,
})).resolves.toMatchObject({ id: PAGE_ID, revision: 5, scene });
expect(rpc).toHaveBeenCalledWith('save_level_design_page', {
  p_page_id: PAGE_ID, p_expected_revision: 4, p_scene: scene,
});

rpc.mockResolvedValueOnce({ data: null, error: { code: '40001', message: 'LEVEL_DESIGN_CONFLICT' } });
await expect(service.savePage({ pageId: PAGE_ID, expectedRevision: 4, scene }))
  .rejects.toMatchObject({ code: 'LEVEL_DESIGN_CONFLICT' });
```

- [ ] **Step 2: Run the service test and verify RED**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/level-design-service.test.ts`

Expected: FAIL because the service does not exist.

- [ ] **Step 3: Implement row parsing and stable errors**

```ts
export class LevelDesignServiceError extends Error {
  constructor(public readonly code: 'CONFLICT' | 'LAST_PAGE' | 'PERMISSION' | 'INVALID_SCENE' | 'UNKNOWN', message: string) {
    super(message);
  }
}

export type LevelDesignPage = {
  id: string; draftId: string; name: string; position: number;
  scene: LevelDesignSceneV1; revision: number; updatedAt: string;
};
```

Parse every loaded/saved scene with `LevelDesignSceneV1Schema`. Map SQLSTATE `40001` plus `LEVEL_DESIGN_CONFLICT`, `LEVEL_DESIGN_LAST_PAGE`, `42501`, and validation failures to stable client codes. Use `listProjects(supabase, userId)` from `projectService` and read the accepted collaborator role for read-only decisions.

- [ ] **Step 4: Write and implement the React Query facade**

Test that selecting a project loads only its drafts, selecting a draft loads ordered pages, and successful mutations invalidate `['level-design', projectId]` keys without invalidating any `create-map` key. Expose mutation pending/error state rather than duplicating it in components.

- [ ] **Step 5: Run service/hook tests and commit**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/level-design-service.test.ts tests/unit/level-design/level-design-data.test.tsx`

Expected: PASS.

Commit: `feat: add level design data service`

---

### Task 5: Draft/Page Workspace And Read-Only Permissions

**Files:**
- Create: `src/features/level-design/components/DraftSidebar.tsx`
- Create: `src/features/level-design/components/PageStrip.tsx`
- Create: `src/features/level-design/components/LevelDesignToolbar.tsx`
- Modify: `src/features/level-design/LevelDesignWorkspace.tsx`
- Modify: `src/features/level-design/LevelDesignWorkspace.module.css`
- Test: `tests/unit/level-design/workspace.test.tsx`

**Interfaces:**
- Consumes: `useLevelDesignData`, project preference, and the Task 2 scene/history types.
- Produces: a selected `{ projectId, draftId, pageId }` workspace state and editor callbacks for Task 6.

- [ ] **Step 1: Write workspace behavior tests**

```tsx
render(<LevelDesignWorkspace />);
await user.click(screen.getByRole('button', { name: 'Create level draft' }));
await user.type(screen.getByRole('textbox', { name: 'Draft name' }), 'Harbor Blockout');
await user.click(screen.getByRole('button', { name: 'Create draft' }));
expect(createDraft).toHaveBeenCalledWith('project-1', 'Harbor Blockout');

expect(screen.getByRole('tab', { name: 'Level 1' })).toHaveAttribute('aria-selected', 'true');
await user.click(screen.getByRole('button', { name: 'Duplicate page' }));
expect(duplicatePage).toHaveBeenCalledWith('page-1');
```

Add a viewer case asserting create/rename/delete/save controls are disabled while project switching and export remain available.

- [ ] **Step 2: Run the workspace test and verify RED**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/workspace.test.tsx`

Expected: FAIL because the components do not exist.

- [ ] **Step 3: Implement project/draft/page controls**

Use an accessible project combobox, draft list buttons, confirmation dialogs for draft/page delete, and dnd-kit sortable page tabs. Flush pending page save before changing project, draft, or page. Display loading, no-project, no-draft, and failure states in their owning region rather than replacing the whole workspace.

- [ ] **Step 4: Add toolbar state and responsive layout**

Toolbar tools are `select`, `rectangle`, `eraser`, and `label`. Marker buttons live below tools. Use the existing neutral/purple product styling, compact 36–40 px controls, clear focus rings, and no gradient backgrounds. At widths below 900 px, draft and inspector panels become overlay drawers while the canvas remains usable.

- [ ] **Step 5: Run workspace/navigation regressions and commit**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/workspace.test.tsx tests/unit/level-design/navigation.test.tsx tests/unit/layout/leftnav-design-group.test.tsx`

Expected: PASS.

Commit: `feat: build level design draft workspace`

---

### Task 6: SVG Canvas, Selection, Layers, Markers, Labels, And Inspector

**Files:**
- Create: `src/features/level-design/components/LevelDesignCanvas.tsx`
- Create: `src/features/level-design/components/LevelDesignToolRail.tsx`
- Create: `src/features/level-design/components/LevelDesignInspector.tsx`
- Create: `src/features/level-design/model/viewport.ts`
- Modify: `src/features/level-design/LevelDesignWorkspace.tsx`
- Modify: `src/features/level-design/LevelDesignWorkspace.module.css`
- Test: `tests/unit/level-design/canvas.test.tsx`
- Test: `tests/unit/level-design/inspector.test.tsx`
- Test: `tests/unit/level-design/viewport.test.ts`

**Interfaces:**
- Consumes: `LevelDesignSceneV1`, `LevelDesignCommand`, editor history, active tool, selection IDs, and read-only flag.
- Produces: `screenToScenePoint`, `sceneToScreenPoint`, SVG pointer interactions, and inspector property patches.

- [ ] **Step 1: Write viewport and canvas RED tests**

```ts
expect(screenToScenePoint({ x: 164, y: 132 }, { zoom: 2, panX: 100, panY: 100 }))
  .toEqual({ x: 32, y: 16 });
```

```tsx
fireEvent.pointerDown(canvas, { clientX: 64, clientY: 64, pointerId: 1 });
fireEvent.pointerMove(canvas, { clientX: 160, clientY: 128, pointerId: 1 });
fireEvent.pointerUp(canvas, { clientX: 160, clientY: 128, pointerId: 1 });
expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({
  type: 'add', element: expect.objectContaining({ kind: 'terrain', x: 64, y: 64, width: 96, height: 64 }),
}));
```

Add tests for shift selection, selection rectangle, Delete, grid-snapped marker placement, label independence, space-drag pan, wheel zoom, hidden layers, locked layers, and terrain resize handles.

- [ ] **Step 2: Run tests and verify RED**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/viewport.test.ts tests/unit/level-design/canvas.test.tsx tests/unit/level-design/inspector.test.tsx`

Expected: FAIL because canvas modules do not exist.

- [ ] **Step 3: Implement SVG rendering and pointer state machine**

Render a root SVG with a grid pattern, a transformed scene group, terrain rectangles, marker symbol groups, label text/leader lines, a marquee rectangle, and selected-element handles. Keep drag previews local; emit one reducer command on pointer up. Double-click empty space restores the select tool. Prevent selection and pointer mutation for hidden/locked layers and read-only users.

- [ ] **Step 4: Implement tool rail and inspector**

The rail exposes spawn, player, NPC, door, and portal placement plus terrain/marker visibility and lock toggles. The inspector shows page counts with no selection, traversal/notes for terrain, type/name/notes for markers, and text/font size/color/anchor controls for labels. Multi-selected terrain supports one traversal update. Enforce 500-character notes in the controlled input and announce validation with `role="alert"`.

- [ ] **Step 5: Connect history and shortcuts**

Connect toolbar and keyboard `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y`, Delete/Backspace, and `Ctrl/Cmd+D`. Ignore shortcuts while focus is inside input/textarea/contenteditable. Duplicate offsets elements by one grid cell and assigns new UUIDs.

- [ ] **Step 6: Run editor tests and commit**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/scene.test.ts tests/unit/level-design/editor-reducer.test.ts tests/unit/level-design/editor-history.test.ts tests/unit/level-design/viewport.test.ts tests/unit/level-design/canvas.test.tsx tests/unit/level-design/inspector.test.tsx tests/unit/level-design/workspace.test.tsx`

Expected: PASS.

Commit: `feat: add level design svg editor`

---

### Task 7: Autosave, Local Recovery, And Revision Conflict Flow

**Files:**
- Create: `src/features/level-design/model/recovery.ts`
- Create: `src/features/level-design/hooks/useLevelDesignAutosave.ts`
- Create: `src/features/level-design/components/RecoveryDialog.tsx`
- Modify: `src/features/level-design/LevelDesignWorkspace.tsx`
- Test: `tests/unit/level-design/recovery.test.ts`
- Test: `tests/unit/level-design/autosave.test.tsx`

**Interfaces:**
- Produces: `readLevelDesignRecovery(key)`, `writeLevelDesignRecovery(key, value)`, `clearLevelDesignRecovery(key)`, and `useLevelDesignAutosave({ page, scene, enabled, savePage })` returning `{ status, flush, conflict }`.
- Recovery key format: `keco.level-design.recovery:${userId}:${projectId}:${draftId}:${pageId}`.

- [ ] **Step 1: Write recovery and fake-timer autosave tests**

```ts
writeLevelDesignRecovery(key, { scene, revision: 3, savedAt: '2026-12-02T00:00:00.000Z' });
expect(readLevelDesignRecovery(key)).toEqual(expect.objectContaining({ revision: 3, scene }));

const { result } = renderHook(() => useLevelDesignAutosave(input));
act(() => result.current.update(changedScene));
act(() => jest.advanceTimersByTime(1999));
expect(savePage).not.toHaveBeenCalled();
act(() => jest.advanceTimersByTime(1));
expect(savePage).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 3 }));
```

Test successful clear, failed-save retention, conflict suspension, restore/discard prompt, flush-before-page-change, and read-only no-op.

- [ ] **Step 2: Run tests and verify RED**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/recovery.test.ts tests/unit/level-design/autosave.test.tsx`

Expected: FAIL because recovery/autosave modules do not exist.

- [ ] **Step 3: Implement validated local recovery**

Store only a scene that passes `LevelDesignSceneV1Schema`, the base revision, and ISO timestamp. Treat malformed JSON, wrong IDs, and unsupported scenes as absent; never throw during render. Write recovery immediately when a committed command makes the scene dirty.

- [ ] **Step 4: Implement autosave state machine and conflict UI**

States are `saved`, `dirty`, `saving`, `failed`, and `conflict`. Debounce for 2,000 ms, allow Save to call `flush()`, clear recovery only after the server returns the next revision, and keep it on every error. Conflict actions are `Reload server` and `Keep local as new page`; the latter creates a page, saves the local scene at its initial revision, then selects it.

- [ ] **Step 5: Run autosave/workspace tests and commit**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/recovery.test.ts tests/unit/level-design/autosave.test.tsx tests/unit/level-design/workspace.test.tsx`

Expected: PASS.

Commit: `feat: protect level design autosaves`

---

### Task 8: PNG And All-Page ZIP Export

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `src/features/level-design/model/exportScene.ts`
- Create: `src/features/level-design/hooks/useLevelDesignExport.ts`
- Modify: `src/features/level-design/components/LevelDesignToolbar.tsx`
- Test: `tests/unit/level-design/export-scene.test.ts`
- Test: `tests/unit/level-design/export-flow.test.tsx`

**Interfaces:**
- Produces: `renderSceneSvg(scene, options): string`, `sceneToPng(scene): Promise<Blob>`, `exportCurrentPage(page)`, and `exportAllPages(draftName, pages): Promise<Blob>`.
- Consumes: validated `LevelDesignSceneV1` and `jszip@^3.10.1`.

- [ ] **Step 1: Add JSZip as a direct dependency**

Run: `npm install jszip@^3.10.1`

Expected: `jszip` appears in `dependencies` and the lockfile remains valid.

- [ ] **Step 2: Write deterministic SVG serialization tests**

```ts
const svg = renderSceneSvg(sceneWithEveryElement, { includeGrid: true });
expect(svg).toContain('<svg');
expect(svg).toContain('data-element-kind="terrain"');
expect(svg).toContain('NPC &lt;Kobayashi&gt;');
expect(svg).toContain('marker-end="url(#leader-arrow)"');
expect(svg).not.toContain('selection-handle');
expect(svg).not.toContain('Hidden marker');
```

Test XML escaping, stable element order, hidden-layer omission, sanitized filenames, and ZIP entries `01-Level-1.png`, `02-Boss-Room.png`.

- [ ] **Step 3: Run tests and verify RED**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/export-scene.test.ts tests/unit/level-design/export-flow.test.tsx`

Expected: FAIL because export modules do not exist.

- [ ] **Step 4: Implement shared scene serialization and browser rasterization**

Build SVG markup from the same traversal colors and marker glyph definitions as the editor. Rasterize using an object URL, `Image`, an exact-size canvas, and `canvas.toBlob('image/png')`; revoke every URL in `finally`. ZIP export iterates ordered validated pages, rasterizes sequentially to bound memory, and calls `zip.generateAsync({ type: 'blob' })`.

- [ ] **Step 5: Connect save-before-export and download UI**

The toolbar menu offers `Export current page` and `Export all pages`. Call autosave `flush()` before serialization; if save fails, ask whether to export the retained local scene. Disable repeat export while running and announce completion/failure without mutating editor state.

- [ ] **Step 6: Run export/editor tests and commit**

Run: `npm run test:unit -- --runInBand tests/unit/level-design/export-scene.test.ts tests/unit/level-design/export-flow.test.tsx tests/unit/level-design/canvas.test.tsx tests/unit/level-design/workspace.test.tsx`

Expected: PASS.

Commit: `feat: export level design drafts`

---

### Task 9: End-To-End Flow, Map Regression, And Final Verification

**Files:**
- Create: `tests/e2e/specs/level-design.spec.ts`
- Modify: `tests/e2e/utils/data-factories.ts` only if the existing project factory cannot create an accepted viewer.
- Modify: `README.md` only to add the Level Design route to the product feature list.

**Interfaces:**
- Consumes the completed browser UI and migration.
- Produces release evidence for persistent editing, read-only behavior, export, and unchanged Map routing.

- [ ] **Step 1: Add the mocked browser acceptance flow**

```ts
test('creates, edits, reloads, and exports a multi-page level draft', async ({ page }) => {
  await page.goto('/level-design');
  await page.getByRole('button', { name: 'Create level draft' }).click();
  await page.getByRole('textbox', { name: 'Draft name' }).fill('Harbor Blockout');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await page.getByRole('button', { name: 'Rectangle tool' }).click();
  await page.getByTestId('level-design-canvas').dragTo(page.getByTestId('level-design-canvas'), {
    sourcePosition: { x: 100, y: 100 }, targetPosition: { x: 260, y: 196 },
  });
  await expect(page.getByText('Saved')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-element-kind="terrain"]')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export current page' }).click();
  expect((await download).suggestedFilename()).toMatch(/Level-1\.png$/);
});
```

The spec must mock Supabase endpoints deterministically unless the existing local database harness is already running. Add a viewer case and assert the product rail can navigate `Level Design -> Map -> Level Design` without losing the selected project.

- [ ] **Step 2: Run the focused unit and type gates**

Run: `npm run test:unit -- --runInBand tests/unit/level-design tests/unit/database/level-design-migration.test.ts tests/unit/layout/leftnav-design-group.test.tsx tests/unit/create-map/create-map-shell.test.ts`

Run: `npm run typecheck`

Expected: all PASS with zero TypeScript errors.

- [ ] **Step 3: Run lint and existing Map regressions**

Run: `npm run lint`

Run: `npm run test:create-map-v3`

Expected: all PASS; no Map snapshots, schemas, tables, or service files changed.

- [ ] **Step 4: Run the Level Design Playwright spec**

Run: `npx playwright test tests/e2e/specs/level-design.spec.ts --workers=1`

Expected: PASS with no page errors and a valid PNG download.

- [ ] **Step 5: Inspect the final diff and commit**

Run: `git status --short && git diff --check && git diff --stat dev-ting...HEAD`

Expected: no whitespace errors, no unrelated files, and no modification under `src/features/create-map` or Map migrations.

Commit: `test: cover level design mvp workflow`
