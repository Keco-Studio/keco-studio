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
