# Task 7 report — embedded demo-style Storyboard

## Status

Implemented the persisted Storyboard rehearsal workspace inside Script. The Board view now renders the stage, dialogue overlay, timed playback, branch choices, scene-boundary shot strip, 288px property panel, responsive property drawer, production toolbar actions, templates, recovery, preview, export, and autosave/controller status.

The implementation consumes `useScriptStoryboard`, `useStoryboardEditorController`, `ScriptCharacterPicker`, `TemplateControls`, and `PreviewOverlay`. It does not copy demo parsing, storage, cast, undo, graph, or branch-generation algorithms.

## TDD evidence

### RED

Command:

```text
npm run test:unit -- --runInBand src/components/script-system/StoryboardStage.test.tsx src/components/script-system/ScriptStoryboardView.test.tsx src/lib/storyboard-system/schema.test.ts
```

Expected failures observed:

```text
FAIL StoryboardStage.test.tsx — Cannot find module './StoryboardStage'
FAIL ScriptStoryboardView.test.tsx — Cannot find module './ScriptStoryboardView'
FAIL schema.test.ts — expected 12 / pan-left / camera-shake,
                      received 3 / static / fade-in
Test Suites: 3 failed, 3 total
```

This proved both new views were absent and the pre-existing parser override would discard the three required persisted direction fields.

A second RED/GREEN cycle covered current-user recovery isolation:

```text
npm run test:unit -- --runInBand --silent src/components/script-system/ScriptSplitView.test.tsx
```

RED: the current user's recovery draft was not found because SplitView passed `created_by`. The page now passes the authenticated user ID through SplitView; GREEN was 20/20 tests.

### GREEN — brief focused suite

Command:

```text
npm run test:unit -- --runInBand src/components/script-system/StoryboardStage.test.tsx src/components/script-system/ScriptStoryboardView.test.tsx src/components/storyboard-system/useStoryboardEditorController.test.tsx tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-import-route.test.ts tests/unit/api/storyboard-export-route.test.ts
```

Result:

```text
Test Suites: 6 passed, 6 total
Tests:       28 passed, 28 total
Snapshots:   0 total
```

The UI tests use the real controller, real character picker, real templates, and real preview component. Only HTTP and desktop file-save boundaries are replaced. Assertions cover visible selection/state changes and user-editable values, not mock presence.

## Regression and boundary evidence

Expanded Storyboard regression command:

```text
npm run test:unit -- --runInBand src/lib/storyboard-system src/components/storyboard-system src/components/script-system/ScriptSplitView.test.tsx src/lib/server/storyboardGeneration.test.ts src/lib/server/storyboardImportService.test.ts
```

Result:

```text
Test Suites: 16 passed, 16 total
Tests:       71 passed, 71 total
Snapshots:   0 total
```

Production separation command:

```text
npm run test:unit -- --runInBand tests/unit/script-system/storyboard-separation.test.ts
```

Result: 1 suite, 2 tests passed. A direct production scan also found none of `txScript`, `scNodes`, `scParse`, `scWrite`, `scHtml`, `tkParse`, `sbShots`, direct Storyboard table calls, or RPC calls in the new presentation files.

The combined Task 1 boundary command still has one pre-existing cross-task failure:

```text
npm run test:unit -- --runInBand tests/unit/script-system/storyboard-separation.test.ts tests/unit/script-system/demo-workspace-boundary.test.ts
```

`storyboard-separation` passes. `demo-workspace-boundary` fails before checking the new file with `ENOENT` for missing Task 8-owned `src/components/script-system/ScriptFlowView.tsx`. Per coordinator ruling, Task 7 did not create that unrelated component.

## Static verification

- `npm run typecheck` — exit 0.
- Scoped ESLint across every changed TS/TSX file — exit 0, no output.
- `npm run lint` — exit 0; repository baseline reports 463 warnings and 0 errors. No warning came from the Task 7 scoped lint set.
- `git diff --check` — exit 0.
- No schema shape, API shape, revision/CAS, autosave/recovery, generation, preview, export, graph, nesting, or merge algorithm was changed.

## Files

Created:

- `src/components/script-system/ScriptStoryboardView.tsx`
- `src/components/script-system/ScriptStoryboardView.module.css`
- `src/components/script-system/ScriptStoryboardView.test.tsx`
- `src/components/script-system/StoryboardStage.tsx`
- `src/components/script-system/StoryboardStage.test.tsx`

Modified:

- `src/components/script-system/ScriptSplitView.tsx`
- `src/components/script-system/ScriptSplitView.module.css`
- `src/components/script-system/ScriptSplitView.test.tsx`
- `src/app/(dashboard)/script-system/[projectId]/script/[libraryId]/page.tsx`
- `src/lib/storyboard-system/schema.ts`
- `src/lib/storyboard-system/schema.test.ts`
- `src/lib/server/storyboardGeneration.test.ts`

## Self-review

- The stage is the only dark focal surface (`#10131a`); surrounding workspace uses existing Script white, `#f8fafc`, line, and `#0b99ff` tokens.
- Layout follows demo order: stage/dialogue, previous-play-next/count, connected horizontal shot strip, then properties; desktop property width is 288px.
- Scene boundaries are encoded in the strip; selected shots use the requested white/blue double-ring focus.
- The authenticated export endpoint renders persisted artwork in the stage; character portraits use the authenticated character export path. No public storage URLs are introduced.
- Choice clicks follow persisted `targetShotId`; a null automatic exit advances by shot index.
- Direction edits preserve duration, camera movement, and ordered effects through validation and save. The approved parser fix returns Zod-validated values without changing the schema.
- Shared `ScriptCharacterPicker` owns selection, profiles, portrait generation, and upload. No parallel avatar picker exists.
- Focus-visible outlines, semantic labels, iframe text alternative, reduced-motion CSS/behavior, and the narrow drawer have behavior coverage.
- Current authenticated user ID namespaces recovery drafts; `created_by` is only a compatibility fallback if the caller has not supplied auth yet.

## Concern

The only outstanding concern is the Task 8-owned missing `ScriptFlowView.tsx`, which causes the unrelated Task 1 demo boundary test to throw `ENOENT`. Task 7's own production separation test and direct forbidden-identifier scan pass.

## Fix round 1 — Critical and Important review findings

This section supersedes the original review-sensitive statements above. In particular, recovery now requires the authenticated current-user ID; there is no `created_by` compatibility fallback.

### RED evidence

The remaining view findings were reproduced with:

```text
npx jest --runInBand src/components/script-system/ScriptStoryboardView.test.tsx
```

Observed result before the view fix:

```text
Test Suites: 1 failed, 1 total
Tests:       3 failed, 1 passed, 4 total
```

The failures were the absent Director notes/backdrop upload controls, missing keyboard-modal drawer behavior, and a synchronous full-preview assertion after `openPreview` became save-first and asynchronous.

The first expanded regression run exposed the same asynchronous preview contract in the standalone editor:

```text
npm run test:unit -- --runInBand src/lib/storyboard-system src/components/storyboard-system src/components/script-system/ScriptSplitView.test.tsx src/components/script-system/ScriptStoryboardView.test.tsx src/components/script-system/StoryboardStage.test.tsx src/lib/server/storyboardGeneration.test.ts src/lib/server/storyboardImportService.test.ts src/lib/server/storyboardShotBackdropUpload.test.ts tests/unit/api/storyboard-export-route.test.ts tests/unit/api/storyboard-shot-backdrop-route.test.ts tests/unit/script-system/storyboard-separation.test.ts
```

Observed result before synchronizing `StoryboardEditor.test.tsx`:

```text
Test Suites: 1 failed, 21 passed, 22 total
Tests:       2 failed, 105 passed, 107 total
```

A fresh uncached typecheck also found the rebase helper's entity-ID constraint was too narrow for this repository's non-strict Zod inference:

```text
npm run typecheck
```

Observed result before adding the parser-consistent identity guard:

```text
src/components/storyboard-system/useStoryboardEditorController.ts(107,37): error TS2345
src/components/storyboard-system/useStoryboardEditorController.ts(108,32): error TS2345
```

### GREEN evidence

Final focused command:

```text
npm run test:unit -- --runInBand src/components/script-system/ScriptStoryboardView.test.tsx src/components/script-system/StoryboardStage.test.tsx src/components/script-system/ScriptSplitView.test.tsx src/components/storyboard-system/StoryboardEditor.test.tsx src/components/storyboard-system/useStoryboardEditorController.test.tsx src/lib/storyboard-system/exportHtml.test.ts src/lib/server/storyboardShotBackdropUpload.test.ts tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-import-route.test.ts tests/unit/api/storyboard-export-route.test.ts tests/unit/api/storyboard-shot-backdrop-route.test.ts
```

```text
Test Suites: 11 passed, 11 total
Tests:       88 passed, 88 total
Snapshots:   0 total
```

Final expanded Storyboard regression command:

```text
npm run test:unit -- --runInBand src/lib/storyboard-system src/components/storyboard-system src/components/script-system/ScriptSplitView.test.tsx src/components/script-system/ScriptStoryboardView.test.tsx src/components/script-system/StoryboardStage.test.tsx src/lib/server/storyboardGeneration.test.ts src/lib/server/storyboardImportService.test.ts src/lib/server/storyboardShotBackdropUpload.test.ts tests/unit/api/storyboard-export-route.test.ts tests/unit/api/storyboard-shot-backdrop-route.test.ts tests/unit/script-system/storyboard-separation.test.ts
```

```text
Test Suites: 22 passed, 22 total
Tests:       107 passed, 107 total
Snapshots:   0 total
```

Static verification:

```text
npm run typecheck
```

Exit 0, no TypeScript diagnostics.

```text
npx eslint 'src/app/(dashboard)/script-system/[projectId]/script/[libraryId]/page.tsx' 'src/app/api/storyboards/[storyboardId]/export/route.ts' 'src/app/api/storyboards/[storyboardId]/shots/[shotId]/backdrop/route.ts' src/components/script-system/ScriptSplitView.test.tsx src/components/script-system/ScriptSplitView.tsx src/components/script-system/ScriptStoryboardView.test.tsx src/components/script-system/ScriptStoryboardView.tsx src/components/script-system/StoryboardStage.test.tsx src/components/script-system/StoryboardStage.tsx src/components/storyboard-system/StoryboardEditor.test.tsx src/components/storyboard-system/StoryboardEditor.tsx src/components/storyboard-system/useStoryboardEditorController.test.tsx src/components/storyboard-system/useStoryboardEditorController.ts src/lib/server/storyboardShotBackdropUpload.test.ts src/lib/server/storyboardShotBackdropUpload.ts src/lib/storyboard-system/exportHtml.test.ts src/lib/storyboard-system/exportHtml.ts tests/unit/api/storyboard-export-route.test.ts tests/unit/api/storyboard-shot-backdrop-route.test.ts
```

Exit 0, no output.

```text
npm run lint
```

Exit 0, no ESLint findings.

```text
git diff --check
```

Exit 0, no whitespace errors.

### Media behavior and Important 4

Generated artwork and uploaded backdrops remain two explicit production actions. `Generate art` continues through the existing authenticated generation endpoint. `Upload backdrop image` uses the new authenticated multipart shot-backdrop endpoint, which performs editor authorization, byte inspection, quota-accounted storage, CAS saving, rollback, and previous-media cleanup. A successful backdrop upload clears generated `artwork`, making the backdrop active immediately. A later artwork generation sets `artwork`, which takes display/export precedence over the retained backdrop. Both paths are rendered only through the authenticated `export?shotImageId=...` route.

No `NEEDS_CONTEXT` exception was required: the existing character-reference upload route and service provided the complete production pattern.

### Known cross-task boundary

```text
npm run test:unit -- --runInBand tests/unit/script-system/storyboard-separation.test.ts tests/unit/script-system/demo-workspace-boundary.test.ts
```

Current result remains exactly one Task 8-owned external failure:

```text
Test Suites: 1 failed, 1 passed, 2 total
Tests:       1 failed, 5 passed, 6 total
ENOENT: src/components/script-system/ScriptFlowView.tsx
```

Task 7's `storyboard-separation` suite passes; Task 7 does not create the Task 8 component.

## Fix round 2 — concurrent rebase/export and media provenance

### Root causes

The controller previously rebuilt entity arrays in server order. An entity absent from the latest local array was therefore reintroduced from the server response, and a local reorder was overwritten. The same defect affected generation and import. Export checked whether persisted content was stable after `fetch` but before `response.blob()`, so an edit made while the response body was being consumed could still save stale HTML.

Media cleanup previously accepted a bare persisted path and passed it to service-role deletion and quota settlement. Ordinary authenticated PATCH also accepted a schema-valid new media path. A forged path could therefore survive in Storyboard content and later become a privileged cleanup target.

The fix uses operation-start base content for a three-way entity merge. Local structural edits own membership/order; retained entities merge fields against base; unchanged local structure adopts server structure; and local field edits survive a concurrent server deletion. Export now consumes each blob before its stability check and saves only the final stable response.

Physical cleanup now requires structured project, Storyboard, entity-kind, and entity-ID provenance. The storage boundary verifies the exact generated path namespace, active storage registry metadata, the single compatible location, and absence of any live Storyboard reference before service-role deletion. A just-uploaded object whose finalization failed may instead be proven by its exact pending reservation. Lookup errors fail closed. Ordinary PATCH may retain an exact media reference in its original entity slot or remove it, but cannot add, replace, or move one. Server generation/upload routes remain the only writers of new references.

### RED evidence

Controller and export race:

```text
npx jest --runInBand src/components/storyboard-system/useStoryboardEditorController.test.tsx
```

```text
Test Suites: 1 failed, 1 total
Tests:       6 failed, 16 passed, 22 total
```

The six failures reproduced in-flight shot deletion, reorder, template replacement, character deletion, import-time deletion, and an edit made while the first export response's `blob()` was unresolved.

Storage provenance:

```text
npx jest --runInBand src/lib/server/storyboardAssetStorage.test.ts
```

```text
Test Suites: 1 failed, 1 total
Tests:       11 failed, 2 passed, 13 total
```

The failures showed that cross-project, cross-Storyboard, cross-shot, incompatible-registry, shared-location, and still-referenced paths reached physical deletion, and lookup failures did not fail closed. A subsequent focused RED added finalize-failure rollback provenance: 1 failed / 13 passed until pending-reservation verification was implemented.

PATCH and committed-cleanup behavior:

```text
npx jest --runInBand tests/unit/api/storyboards-route.test.ts
```

The forged media reference returned HTTP 200 instead of 422 (1 failed / 10 passed).

```text
npx jest --runInBand src/lib/server/storyboardGeneration.test.ts tests/unit/api/storyboard-generation-route.test.ts
```

The service silently returned a committed row after old-media cleanup failure and the route mapped the typed-warning expectation to 502 (2 failed / 8 passed).

### GREEN evidence

Final focused command:

```text
npx jest --runInBand src/components/storyboard-system/useStoryboardEditorController.test.tsx src/lib/server/storyboardAssetStorage.test.ts src/lib/server/storyboardShotBackdropUpload.test.ts src/lib/server/storyboardCharacterReferenceUpload.test.ts src/lib/server/storyboardGeneration.test.ts tests/unit/api/storyboards-route.test.ts tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-export-route.test.ts
```

```text
Test Suites: 8 passed, 8 total
Tests:       73 passed, 73 total
Snapshots:   0 total
```

Final expanded Task 7 regression:

```text
npm run test:unit -- --runInBand src/lib/storyboard-system src/components/storyboard-system src/components/script-system/ScriptSplitView.test.tsx src/components/script-system/ScriptStoryboardView.test.tsx src/components/script-system/StoryboardStage.test.tsx src/lib/server/storyboardAssetStorage.test.ts src/lib/server/storyboardGeneration.test.ts src/lib/server/storyboardImportService.test.ts src/lib/server/storyboardShotBackdropUpload.test.ts src/lib/server/storyboardCharacterReferenceUpload.test.ts tests/unit/api/storyboards-route.test.ts tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-import-route.test.ts tests/unit/api/storyboard-export-route.test.ts tests/unit/api/storyboard-shot-backdrop-route.test.ts tests/unit/api/storyboard-character-reference-route.test.ts tests/unit/script-system/storyboard-separation.test.ts
```

```text
Test Suites: 28 passed, 28 total
Tests:       162 passed, 162 total
Snapshots:   0 total
```

Static verification:

- `npm run typecheck` — exit 0, no diagnostics.
- Scoped ESLint over all 14 round-2 TS/TSX files — exit 0, no output.
- `npm run lint` — exit 0, no findings.
- `git diff --check` — exit 0.

No Storyboard schema/database table or Script branch logic changed. Zod strips client-only fields such as `bytes` before the PATCH comparison/save; coverage proves those bytes are not persisted. Cleanup refusal after a successful CAS is returned as HTTP 200 with the committed Storyboard plus a deterministic warning/code for artwork, backdrop, and portrait replacement. Rollback cleanup failure remains logged while preserving the original CAS/finalization error.

## Fix round 3 — merge completeness, global reference safety, and stale PATCH precedence

### Root causes

The local-structure branch of the three-way entity merge iterated only local entities. Concurrent server-added characters and shots were therefore omitted whenever the local client had reordered, deleted, or added an entity. A retained branch targeting a concurrently added shot then made the merged content invalid after the server CAS had already committed. The same validation failure occurred when a locally edited shot retained a branch to a concurrently server-deleted target.

The live-reference guard scoped its Storyboard scan to `input.projectId`. Although path provenance is project-scoped, a forged or legacy Storyboard in another project can contain the same exact path. The scoped scan could miss that reference and physically delete shared content.

PATCH compared media slots against the current Storyboard before checking the submitted revision. A stale client retaining a formerly valid reference therefore received 422 media validation instead of the required 409 conflict.

### Merge semantics

When local entity IDs are unchanged from the operation-start base, the server controls additions, deletions, and order; a locally edited entity deleted by the server is appended so that its local field change is not silently lost. When local structure changed, surviving locally owned entities keep local order, locally deleted base entities stay deleted, unchanged server-deleted entities stay deleted, locally edited server-deleted entities survive, and local additions survive.

Concurrent server-only additions are inserted deterministically in server order: after the nearest retained server predecessor, otherwise before the nearest retained server successor, otherwise at the end. The predecessor wins when local reordering reverses both anchors. After shot membership is merged, every branch target absent from the final shot IDs is normalized to `null` before schema validation. A malformed operation response rejects only that operation and does not poison the serialized save queue.

### Global media-reference safety

Physical removal now performs three bounded service-role JSONB containment queries over all Storyboards, with no project filter and `limit(1)` on each exact supported slot shape: character `reference.path`, shot `artwork.path`, and shot `backdrop.path`. Query errors and malformed results fail closed; any match blocks both physical removal and storage settlement. This avoids an unbounded table load while covering cross-project references.

Replacement cleanup does not mistake the current entity's old slot for a live reference. Character upload, backdrop upload, and generation all await the atomic `saveStoryboard` CAS before calling removal for `previousPath`, so the global queries evaluate post-CAS content. On CAS failure, rollback targets only the newly uploaded path, which was never persisted. The current Storyboard is intentionally not excluded from the global query: another slot in that same Storyboard may still legitimately share the old path and must block deletion.

### RED evidence

Concurrent merge completeness and branch validity:

```text
npx jest --runInBand src/components/storyboard-system/useStoryboardEditorController.test.tsx
```

```text
Test Suites: 1 failed, 1 total
Tests:       2 failed, 23 passed, 25 total
```

The failures reproduced omission of concurrently server-added entities under local structural edits and a dangling branch after concurrent server deletion. Coverage also proves local field precedence, server-deleted unchanged/edited entity behavior, deterministic ordering, branch normalization, and queue recovery after a malformed response.

Cross-project exact-path reference:

```text
npx jest --runInBand src/lib/server/storyboardAssetStorage.test.ts
```

```text
Test Suites: 1 failed, 1 total
Tests:       1 failed, 15 passed, 16 total
```

The cross-project Storyboard reference was invisible to the project-scoped scan, so removal resolved instead of rejecting.

Stale revision precedence:

```text
npx jest --runInBand tests/unit/api/storyboards-route.test.ts
```

```text
Test Suites: 1 failed, 1 total
Tests:       1 failed, 17 passed, 18 total
```

The stale request retaining its formerly valid character reference returned 422 instead of 409.

### GREEN evidence

Final focused command:

```text
npx jest --runInBand src/components/storyboard-system/useStoryboardEditorController.test.tsx src/lib/server/storyboardAssetStorage.test.ts tests/unit/api/storyboards-route.test.ts
```

```text
Test Suites: 3 passed, 3 total
Tests:       59 passed, 59 total
Snapshots:   0 total
```

Related media-service regression:

```text
npx jest --runInBand src/lib/server/storyboardShotBackdropUpload.test.ts src/lib/server/storyboardCharacterReferenceUpload.test.ts src/lib/server/storyboardGeneration.test.ts tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-shot-backdrop-route.test.ts tests/unit/api/storyboard-character-reference-route.test.ts
```

```text
Test Suites: 6 passed, 6 total
Tests:       37 passed, 37 total
Snapshots:   0 total
```

Final expanded Task 7 regression:

```text
npm run test:unit -- --runInBand src/lib/storyboard-system src/components/storyboard-system src/components/script-system/ScriptSplitView.test.tsx src/components/script-system/ScriptStoryboardView.test.tsx src/components/script-system/StoryboardStage.test.tsx src/lib/server/storyboardAssetStorage.test.ts src/lib/server/storyboardGeneration.test.ts src/lib/server/storyboardImportService.test.ts src/lib/server/storyboardShotBackdropUpload.test.ts src/lib/server/storyboardCharacterReferenceUpload.test.ts tests/unit/api/storyboards-route.test.ts tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-import-route.test.ts tests/unit/api/storyboard-export-route.test.ts tests/unit/api/storyboard-shot-backdrop-route.test.ts tests/unit/api/storyboard-character-reference-route.test.ts tests/unit/script-system/storyboard-separation.test.ts
```

```text
Test Suites: 28 passed, 28 total
Tests:       174 passed, 174 total
Snapshots:   0 total
```

Static verification:

- `npm run typecheck` — exit 0, no TypeScript diagnostics.
- Scoped ESLint over all six round-3 TS/TSX files — exit 0, no output.
- `npm run lint` — exit 0 with 0 errors and 463 repository warnings.
- `git diff --check` — exit 0.

PATCH now checks the fetched current revision before parsing/sanitizing media slots. Current-revision reference replacement and cross-entity movement still return 422, exact retention and removal still succeed, and the final database CAS continues to reject any change that races after the preliminary revision check. No Storyboard schema/database migration or Script branch logic changed.
