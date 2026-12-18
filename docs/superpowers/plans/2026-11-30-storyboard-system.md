# Independent Storyboard System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract shot staging from Script into an independent, persistent Storyboard Design tool with one-way Script import, editing, preview, and self-contained HTML export.

**Architecture:** A dedicated `storyboards` aggregate stores one validated, revisioned JSON document per file while generated media is project-scoped. Authenticated API routes own CRUD and Script snapshot reconciliation. A new `/storyboard-system` product UI consumes those APIs; Script loses all Storyboard editing imports and views.

**Tech Stack:** Next.js App Router, React 19, TypeScript, Supabase/PostgreSQL RLS, Zod, TanStack Query, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-storyboard-system-design.md`

## Global Constraints

- Storyboard is a Design product independent from Script.
- Data flows only from an explicitly selected saved Script snapshot into Storyboard.
- Script must not read, link to, summarize, or mutate Storyboard.
- Each project may contain multiple folder-scoped Storyboard files.
- Dialogue, Characters, and Shot Script are the only tabs; full preview is an overlay.
- Export is one self-contained interactive `.html` file.
- Failed import, generation, update, or save must preserve the previous saved file.
- Branch targets remain inside one Storyboard; folders never encode narrative links.

---

### Task 1: Storyboard domain contract and reconciliation

**Files:**
- Create: `src/lib/storyboard-system/schema.ts`
- Create: `src/lib/storyboard-system/reconcile.ts`
- Create: `src/lib/storyboard-system/exportHtml.ts`
- Create: `src/lib/storyboard-system/schema.test.ts`
- Create: `src/lib/storyboard-system/reconcile.test.ts`
- Create: `src/lib/storyboard-system/exportHtml.test.ts`
- Modify: `src/lib/script-system/shotScript.ts`

**Interfaces:**
- Produces: `StoryboardContent`, `StoryboardShot`, `parseStoryboardContent(input)`, `storyboardFromScript(rows, scenes)`, `reconcileStoryboard(current, source)`, `renderStoryboardHtml(content, options)`.
- Consumes: `FlowRow` and `analyzeFlow` from the existing Script flow model without importing Script UI.

- [ ] **Step 1: Write failing domain tests**

```ts
expect(() => parseStoryboardContent({ version: 1, shots: [{ id: 'a', exits: [{ target: 'missing' }] }] })).toThrow();
expect(reconcileStoryboard(current, source).candidate.shots[0]).toMatchObject({ artwork: current.shots[0].artwork, dialogue: source.shots[0].dialogue });
expect(reconcileStoryboard(current, source).diff).toEqual({ added: 1, removed: 1, invalidated: 1 });
```

- [ ] **Step 2: Run the tests and confirm RED**

Run: `npx jest --runInBand src/lib/storyboard-system/schema.test.ts src/lib/storyboard-system/reconcile.test.ts src/lib/storyboard-system/exportHtml.test.ts`

Expected: FAIL because `storyboard-system` modules do not exist.

- [ ] **Step 3: Implement the versioned aggregate and preservation merge**

```ts
export const storyboardContentSchema = z.object({
  version: z.literal(1),
  directorNotes: z.string().max(1000).default(''),
  dialogue: z.array(dialogueLineSchema).max(5000),
  characters: z.array(characterSchema).max(64),
  shots: z.array(shotSchema).max(5000),
  source: sourceSnapshotSchema.nullable(),
}).superRefine(validateUniqueIdsAndTargets);

export function reconcileStoryboard(current: StoryboardContent, source: StoryboardContent) {
  const oldBySource = new Map(current.shots.filter(s => s.sourceRowId).map(s => [s.sourceRowId, s]));
  const shots = source.shots.map(next => preserveVisualConfiguration(oldBySource.get(next.sourceRowId), next));
  return { candidate: parseStoryboardContent({ ...current, dialogue: source.dialogue, shots, source: source.source }), diff: countDiff(current, source) };
}
```

- [ ] **Step 4: Move the shared player contract out of Script ownership**

Keep a temporary re-export in `src/lib/script-system/shotScript.ts` so generation tests remain green while callers migrate:

```ts
export { parseStoryboardContent as checkBoard } from '@/lib/storyboard-system/schema';
export { renderStoryboardHtml as sceneHtml } from '@/lib/storyboard-system/exportHtml';
```

- [ ] **Step 5: Run focused tests and commit**

Run: `npx jest --runInBand src/lib/storyboard-system/*.test.ts src/lib/script-system/shotScript.test.ts`

Commit: `feat(storyboard): add versioned file domain`

### Task 2: Storyboard persistence and RLS

**Files:**
- Create: `supabase/migrations/20261130010000_storyboards.sql`
- Create: `tests/unit/database/storyboards.behavior.test.ts`

**Interfaces:**
- Produces: `public.storyboards`, `public.storyboard_templates`, `save_storyboard(uuid,bigint,jsonb)`, and project-scoped RLS policies.
- Consumes: existing `projects`, `folders`, `libraries`, `project_collaborators`, and role conventions.

- [ ] **Step 1: Write failing database behavior tests**

```ts
it('allows an accepted project editor to save with the expected revision', async () => {
  const saved = await editor.rpc('save_storyboard', { p_storyboard_id: id, p_expected_revision: 1, p_content: validContent });
  expect(saved.error).toBeNull();
  expect(saved.data.revision).toBe(2);
});

it('rejects a stale revision without changing content', async () => {
  const stale = await editor.rpc('save_storyboard', { p_storyboard_id: id, p_expected_revision: 1, p_content: otherContent });
  expect(stale.error?.code).toBe('SB409');
});
```

- [ ] **Step 2: Run the database test and confirm RED**

Run: `npm run test:unit:db -- storyboards.behavior.test.ts`

Expected: FAIL because `storyboards` and `save_storyboard` do not exist.

- [ ] **Step 3: Add tables, constraints, trigger, CAS RPC, and RLS**

```sql
create table public.storyboards (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  folder_id uuid references public.folders(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  source_script_library_id uuid references public.libraries(id) on delete set null,
  source_version text,
  source_fingerprint text,
  content jsonb not null,
  revision bigint not null default 1 check (revision > 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
```

The migration must enforce folder/project and source Script/project consistency in triggers and copy the repository's accepted-collaborator role policy pattern exactly.

- [ ] **Step 4: Reset local Supabase and run behavior tests GREEN**

Run: `npm run supabase:reset && npm run test:unit:db -- storyboards.behavior.test.ts`

Expected: PASS with viewer read-only, editor write, cross-project denial, and CAS conflict cases.

- [ ] **Step 5: Commit**

Commit: `feat(storyboard): persist project storyboard files`

### Task 3: CRUD service and authenticated API

**Files:**
- Create: `src/lib/storyboard-system/storyboardService.ts`
- Create: `src/app/api/storyboards/route.ts`
- Create: `src/app/api/storyboards/[storyboardId]/route.ts`
- Create: `tests/unit/api/storyboards-route.test.ts`

**Interfaces:**
- Produces: `listStoryboards`, `getStoryboard`, `createStoryboard`, `saveStoryboard`, `moveStoryboard`, `deleteStoryboard` and JSON endpoints.
- Consumes: `parseStoryboardContent`, `withAuth`, `getUserProjectRole`, and `save_storyboard` RPC.

- [ ] **Step 1: Write failing route tests**

```ts
expect((await POST(createRequest({ projectId, folderId, name: 'Opening' }))).status).toBe(201);
expect((await PATCH(saveRequest({ revision: 1, content }))).status).toBe(200);
expect((await PATCH(saveRequest({ revision: 1, content: changed }))).status).toBe(409);
expect((await DELETE(deleteRequest())).status).toBe(204);
```

- [ ] **Step 2: Run tests RED**

Run: `npx jest --runInBand tests/unit/api/storyboards-route.test.ts`

Expected: FAIL because the routes are missing.

- [ ] **Step 3: Implement services with explicit project authorization**

```ts
export async function saveStoryboard(client: SupabaseClient, input: SaveStoryboardInput) {
  const content = parseStoryboardContent(input.content);
  const { data, error } = await client.rpc('save_storyboard', {
    p_storyboard_id: input.storyboardId,
    p_expected_revision: input.revision,
    p_content: content,
  });
  if (error?.code === 'SB409') throw new StoryboardConflictError();
  if (error) throw error;
  return parseStoryboardRow(data);
}
```

Routes return 401 for no session, 403 for no project role, 404 for missing files, 409 for stale revision, and 422 for invalid Storyboard content.

- [ ] **Step 4: Run tests GREEN and commit**

Run: `npx jest --runInBand tests/unit/api/storyboards-route.test.ts src/lib/storyboard-system/schema.test.ts`

Commit: `feat(storyboard): add authenticated file API`

### Task 4: One-way Script import and guarded update

**Files:**
- Create: `src/lib/server/storyboardImportService.ts`
- Create: `src/app/api/storyboards/[storyboardId]/import/route.ts`
- Create: `tests/unit/api/storyboard-import-route.test.ts`
- Create: `src/lib/storyboard-system/sourceSnapshot.ts`
- Create: `src/lib/storyboard-system/sourceSnapshot.test.ts`

**Interfaces:**
- Produces: `readPersistedScriptSnapshot`, `previewStoryboardImport`, `applyStoryboardImport`.
- Consumes: existing saved Script library rows/assets/plot plan, Task 1 reconciliation, and Task 3 save service.

- [ ] **Step 1: Write failing import tests**

```ts
expect(await previewStoryboardImport({ storyboard, script })).toMatchObject({
  diff: { added: 2, removed: 1, invalidated: 1 },
});
expect(candidate.shots[0].artwork).toEqual(storyboard.content.shots[0].artwork);
expect(convertDocumentToScript).not.toHaveBeenCalled();
```

- [ ] **Step 2: Run tests RED**

Run: `npx jest --runInBand src/lib/storyboard-system/sourceSnapshot.test.ts tests/unit/api/storyboard-import-route.test.ts`

Expected: FAIL because import service and route do not exist.

- [ ] **Step 3: Implement dry-run and confirmed apply**

`POST /api/storyboards/:id/import` accepts:

```ts
z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('preview'), scriptLibraryId: z.string().uuid() }),
  z.object({ mode: z.literal('apply'), scriptLibraryId: z.string().uuid(), expectedRevision: z.number().int().positive(), expectedFingerprint: z.string() }),
]);
```

The apply path recomputes the candidate, requires the preview fingerprint, and saves once through CAS. It reads persisted Script data only and never invokes AI conversion.

- [ ] **Step 4: Run tests GREEN and commit**

Run: `npx jest --runInBand src/lib/storyboard-system/sourceSnapshot.test.ts tests/unit/api/storyboard-import-route.test.ts`

Commit: `feat(storyboard): import saved scripts with guarded updates`

### Task 5: Storyboard-owned generation and media references

**Files:**
- Move: `src/lib/server/shotGeneration.ts` to `src/lib/server/storyboardGeneration.ts`
- Move: `src/lib/server/shotArtwork.ts` to `src/lib/server/storyboardArtwork.ts`
- Move: `src/lib/script-system/shotCast.ts` to `src/lib/storyboard-system/cast.ts`
- Move: `src/lib/script-system/shotContinuity.ts` to `src/lib/storyboard-system/continuity.ts`
- Move: `src/lib/script-system/shotPrompts.ts` to `src/lib/storyboard-system/prompts.ts`
- Create: `src/app/api/storyboards/[storyboardId]/generate/route.ts`
- Create: `tests/unit/api/storyboard-generation-route.test.ts`
- Modify: `tests/unit/api/script-shot-generation.test.ts`

**Interfaces:**
- Produces: revision-aware `directions`, `character-profile`, `character-reference`, and `shot-artwork` generation actions.
- Consumes: Task 3 file service and existing PixelLab/LLM clients.

- [ ] **Step 1: Write failing authority and preservation tests**

```ts
expect(await generate({ action: 'shot-artwork', storyboardId, shotId, revision: 2 })).toHaveProperty('revision', 3);
expect(storage.upload).toHaveBeenCalledWith(expect.stringContaining(`${projectId}/storyboards/${storyboardId}/shots/${shotId}`), expect.anything(), expect.anything());
expect(saved.content.shots[0].artwork).toEqual(previousArtworkWhenGenerationFails);
```

- [ ] **Step 2: Run tests RED**

Run: `npx jest --runInBand tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/script-shot-generation.test.ts`

- [ ] **Step 3: Move domain ownership and make the saved file authoritative**

Generation requests contain IDs and an expected revision, not a complete client board. The server loads the Storyboard, generates a candidate, uploads new media under the Storyboard path, validates the aggregate, and saves via CAS. It returns the new row. On failure it does not update the file or delete the old asset.

- [ ] **Step 4: Keep a temporary compatibility route only until the Script UI is removed**

The old `/api/script-shot-generation` route may re-export a 410 response during migration. Delete its tests and route in Task 9 after proving no callers remain.

- [ ] **Step 5: Run tests GREEN and commit**

Run: `npx jest --runInBand tests/unit/api/storyboard-generation-route.test.ts src/lib/storyboard-system/*.test.ts`

Commit: `feat(storyboard): own generation and project media`

### Task 6: Product navigation and Storyboard file browser

**Files:**
- Modify: `src/components/layout/LeftNav.tsx`
- Modify: `src/lib/create-map/productNavigation.ts`
- Create: `src/lib/storyboard-system/isStoryboardPath.ts`
- Create: `src/lib/storyboard-system/projectPreference.ts`
- Create: `src/app/(dashboard)/storyboard-system/layout.tsx`
- Create: `src/app/(dashboard)/storyboard-system/page.tsx`
- Create: `src/app/(dashboard)/storyboard-system/[projectId]/page.tsx`
- Create: `src/components/storyboard-system/StoryboardSidebar.tsx`
- Create: `src/components/storyboard-system/StoryboardSidebar.module.css`
- Create: `tests/unit/storyboard-system/product-navigation.test.tsx`

**Interfaces:**
- Produces: Storyboard product state, landing/project routes, and file selection/create/rename/move/delete UI.
- Consumes: Task 3 list/CRUD endpoints and existing project/folder queries.

- [ ] **Step 1: Write failing navigation tests**

```ts
expect(getProductNavigationState('/storyboard-system/p/s').storyboard).toBe(true);
expect(getProductNavigationDestination('/projects', 'storyboard', { activeProjectId: 'p' })).toBe('/storyboard-system/p');
expect(screen.getByRole('button', { name: 'Storyboard' })).toBeInTheDocument();
```

- [ ] **Step 2: Run tests RED**

Run: `npx jest --runInBand tests/unit/storyboard-system/product-navigation.test.tsx`

- [ ] **Step 3: Add the Design navigation item and product shell**

Extend `ProductNavigationItem` and `ProductNavigationState` with `storyboard`, include it in `designActive`, and render a Storyboard button beneath Script. Use `/storyboard-system/:projectId` as the product destination.

- [ ] **Step 4: Build the folder-only Storyboard browser**

Reuse existing project/folder services and render only Storyboard rows in those folders. Opening a file routes to `/storyboard-system/:projectId/:storyboardId`; creating from a folder sets that exact `folderId`.

- [ ] **Step 5: Run tests GREEN and commit**

Run: `npx jest --runInBand tests/unit/storyboard-system/product-navigation.test.tsx tests/unit/script-system/leftnav-script-wiring.test.ts`

Commit: `feat(storyboard): add independent Design workspace`

### Task 7: Persistent three-tab editor, preview, and export

**Files:**
- Create: `src/app/(dashboard)/storyboard-system/[projectId]/[storyboardId]/page.tsx`
- Create: `src/components/storyboard-system/StoryboardEditor.tsx`
- Create: `src/components/storyboard-system/StoryboardEditor.module.css`
- Create: `src/components/storyboard-system/DialogueTab.tsx`
- Move and adapt: `src/components/script-system/CharacterCards.tsx` to `src/components/storyboard-system/CharactersTab.tsx`
- Move and adapt: `src/components/script-system/ShotScriptPanel.tsx` to `src/components/storyboard-system/ShotScriptTab.tsx`
- Create: `src/components/storyboard-system/PreviewOverlay.tsx`
- Create: `src/components/storyboard-system/useStoryboardDraft.ts`
- Create: `src/components/storyboard-system/useStoryboardHistory.ts`
- Create: `src/components/storyboard-system/StoryboardEditor.test.tsx`
- Create: `src/app/api/storyboards/[storyboardId]/export/route.ts`

**Interfaces:**
- Produces: three-tab editor, recovery draft, debounced CAS saves, update confirmation, quick/full preview, and HTML download.
- Consumes: Tasks 1, 3, 4, and 5 APIs.

- [ ] **Step 1: Write failing editor tests**

```tsx
expect(screen.getAllByRole('tab')).toHaveLength(3);
await user.click(screen.getByRole('tab', { name: 'Characters' }));
expect(saveDraft).toHaveBeenCalledBefore(expect.anything());
await user.click(screen.getByRole('button', { name: 'Undo' }));
expect(screen.getByLabelText('Dialogue')).toHaveValue(previousDialogue);
```

Include tests for missing-character counts, positive integer durations, ordered effects, automatic blank branches, dirty-template confirmation, source-update diff confirmation, generation failure preservation, fullscreen preview close, and `.html` download naming.

- [ ] **Step 2: Run tests RED**

Run: `npx jest --runInBand src/components/storyboard-system/StoryboardEditor.test.tsx`

- [ ] **Step 3: Implement editor state and recovery draft**

`useStoryboardDraft` stores `{ storyboardId, userId, baseRevision, content, savedAt }` under `keco.storyboard.draft.v1:<userId>:<storyboardId>`. Restore is offered only when its content differs from the server row. A 409 save conflict pauses autosave and displays reload/restore choices.

- [ ] **Step 4: Adapt existing character, shot, generation queue, and player UI**

Replace `projectId + libraryId + localStorage` ownership with `storyboardId + revision + API mutation`. Keep undo/redo session-local and use Task 1 schemas at every save boundary.

- [ ] **Step 5: Implement import/update confirmation and export**

Preview import first, show exact added/removed/invalidated counts, and require confirmation before apply. Export calls the authenticated export route and downloads `<storyboard-name>.html`.

- [ ] **Step 6: Run tests GREEN and commit**

Run: `npx jest --runInBand src/components/storyboard-system/StoryboardEditor.test.tsx src/lib/storyboard-system/*.test.ts tests/unit/api/storyboard-*.test.ts`

Commit: `feat(storyboard): add persistent editing and playback`

### Task 8: Project templates and source selection

**Files:**
- Create: `src/app/api/storyboard-templates/route.ts`
- Create: `src/app/api/storyboard-templates/[templateId]/route.ts`
- Create: `src/components/storyboard-system/ScriptSourcePicker.tsx`
- Create: `src/components/storyboard-system/TemplateControls.tsx`
- Create: `tests/unit/api/storyboard-templates-route.test.ts`
- Modify: `src/components/storyboard-system/StoryboardEditor.test.tsx`

**Interfaces:**
- Produces: project-scoped template CRUD, explicit overwrite, and accessible saved-Script picker.
- Consumes: `storyboard_templates`, existing accessible Script listing, and Task 1 schema.

- [ ] **Step 1: Write failing template and source tests**

```ts
expect((await saveTemplate({ name: 'Door', content })).status).toBe(201);
expect((await saveTemplate({ name: 'door', content })).status).toBe(409);
expect((await overwriteTemplate(templateId, content)).status).toBe(200);
expect(screen.queryByText('Unvalidated source document')).not.toBeInTheDocument();
```

- [ ] **Step 2: Run tests RED**

Run: `npx jest --runInBand tests/unit/api/storyboard-templates-route.test.ts src/components/storyboard-system/StoryboardEditor.test.tsx`

- [ ] **Step 3: Implement template CRUD and saved-Script picker**

List only `libraries.document_export_type = 'script'` rows visible to the user. Template content excludes generated media and source identity. A case-insensitive duplicate returns 409 unless the request explicitly targets that template ID for overwrite.

- [ ] **Step 4: Run tests GREEN and commit**

Run: `npx jest --runInBand tests/unit/api/storyboard-templates-route.test.ts src/components/storyboard-system/StoryboardEditor.test.tsx`

Commit: `feat(storyboard): add reusable project templates`

### Task 9: Remove Storyboard behavior from Script

**Files:**
- Modify: `src/components/script-system/ScriptSplitView.tsx`
- Modify: `src/components/script-system/ScriptSplitView.test.tsx`
- Delete: `src/components/script-system/ShotScriptPanel.tsx`
- Delete: `src/components/script-system/ShotScriptPanel.module.css`
- Delete: `src/components/script-system/CharacterCards.tsx`
- Delete: `src/components/script-system/ReuseBackdrop.tsx`
- Delete: `src/components/script-system/ShotScriptPanel.parallel.test.tsx`
- Delete: `src/app/api/script-shot-generation/route.ts`
- Delete: `tests/unit/api/script-shot-generation.test.ts`
- Delete compatibility re-exports in: `src/lib/script-system/shotScript.ts`
- Add: `tests/unit/script-system/storyboard-separation.test.ts`

**Interfaces:**
- Produces: a Script workspace containing Dialogue and Flow Chart only, with no Storyboard imports or API calls.
- Consumes: no Storyboard modules.

- [ ] **Step 1: Write the failing separation test**

```ts
expect(scriptSplitSource).not.toMatch(/ShotScriptPanel|Characters|Quick preview|script-shot-generation/);
expect(scriptFiles.join('\n')).not.toMatch(/storyboard-system/);
```

- [ ] **Step 2: Run the test RED**

Run: `npx jest --runInBand tests/unit/script-system/storyboard-separation.test.ts`

- [ ] **Step 3: Remove embedded tabs and obsolete Script-owned files**

Keep Dialogue editing and the right-side Flow Chart unchanged. Remove shot-view state, transition guards used only for shot tabs, local shot keys, and old API code.

- [ ] **Step 4: Run Script and Storyboard regression tests GREEN**

Run: `npx jest --runInBand tests/unit/script-system src/components/storyboard-system src/lib/storyboard-system tests/unit/api/storyboard-*.test.ts`

- [ ] **Step 5: Commit**

Commit: `refactor(script): separate storyboard product`

### Task 10: End-to-end acceptance and full verification

**Files:**
- Create: `tests/e2e/specs/storyboard-system.spec.ts`
- Modify: `docs/script/acceptance.md`
- Create: `docs/storyboard/acceptance.md`

**Interfaces:**
- Produces: acceptance evidence for the complete PRD flow.
- Consumes: all earlier tasks.

- [ ] **Step 1: Write the failing end-to-end flow**

The test creates a project/folder/Script fixture, opens Design → Storyboard,
creates a Storyboard, imports the Script, edits a shot, reloads to prove
persistence, previews a branch, triggers an update dry run, cancels once,
confirms once, and downloads a `.html` export.

- [ ] **Step 2: Run E2E RED before final fixes**

Run: `npx playwright test tests/e2e/specs/storyboard-system.spec.ts --workers=1`

- [ ] **Step 3: Correct only acceptance gaps revealed by the test**

Do not add Script integration. Fix route, state, accessible-name, or persistence defects in the owning Storyboard module and add a focused regression test for each correction.

- [ ] **Step 4: Run focused and repository verification**

Run:

```bash
npm run lint
npm run typecheck
npm run test:unit -- --runInBand
npm run test:unit:db
npx playwright test tests/e2e/specs/storyboard-system.spec.ts --workers=1
npm run build
```

Expected: every command exits 0; Storyboard E2E passes with no failed steps.

- [ ] **Step 5: Confirm clean ownership and commit**

Run:

```bash
rg -n "ShotScriptPanel|script-shot-generation|keco\.script\.cast|keco\.shots\.templates" src
git status --short
```

Expected: the ownership search has no results and status contains only intended acceptance documentation before commit.

Commit: `test(storyboard): cover independent product flow`
