# Task 4 report: Demo-style Script dialogue editor

## Status

Implemented the demo-style Dialogue workspace on the existing production dialogue mutations and Script flow endpoint. This report ships in `feat: add demo-style Script dialogue editor`, based on `7c08fa33`.

## RED evidence

The interaction/controller suites were created before their production modules and initially failed because `ScriptDialogueView` and `useScriptConversationEditor` did not exist.

Self-review then identified a transactional insertion gap. The focused regression reproduced it before the fix:

```text
npm run test:unit -- --runInBand src/components/script-system/useScriptDialogueEditor.test.ts -t 'removes newly inserted'

FAIL useScriptDialogueEditor source-backed insertion
  Expected the second RPC call to be delete_script_dialogue_block.
  Received only insert_script_dialogue_block.

Test Suites: 1 failed, 1 total
Tests:       1 failed, 11 skipped, 12 total
```

The root cause was that the inserted row IDs were scoped inside the successful insertion path and were unavailable when source synchronization failed.

## GREEN evidence

Rollback regression after compensation was added:

```text
npm run test:unit -- --runInBand src/components/script-system/useScriptDialogueEditor.test.ts -t 'removes newly inserted'

Test Suites: 1 passed, 1 total
Tests:       1 passed, 11 skipped, 12 total
```

Final focused Task 4 gate:

```text
npm run test:unit -- --runInBand \
  src/components/script-system/ScriptDialogueView.test.tsx \
  src/components/script-system/useScriptConversationEditor.test.tsx \
  src/components/script-system/useScriptDialogueEditor.test.ts \
  src/components/script-system/ScriptSplitView.test.tsx

Test Suites: 4 passed, 4 total
Tests:       42 passed, 42 total
Snapshots:   0 total
```

Branch-regression gate:

```text
npm run test:unit -- --runInBand \
  tests/unit/database/script-flow-regeneration.behavior.test.ts \
  tests/unit/database/script-flow-editing.behavior.test.ts \
  tests/unit/script-system/build-script-flow-graph.test.ts

Test Suites: 2 skipped, 1 passed, 1 of 3 total
Tests:       8 skipped, 14 passed, 22 total
Snapshots:   0 total
```

The two database suites were skipped by their existing environment guards.

Additional verification:

- Scoped ESLint over all eight TypeScript/TSX task files: passed with exit 0.
- `npx tsc --noEmit -p tsconfig.task4.json`: passed with exit 0 using a temporary config that excluded generated `.next` output; the temporary config was removed afterward.
- `git diff --check`: passed before report creation.

The normal repository `tsc --noEmit` path remains blocked by the known stale generated `.next/dev/types/validator.ts`; generated output was not edited.

## Files

- Created `src/components/script-system/ScriptDialogueView.tsx`.
- Created `src/components/script-system/ScriptDialogueView.module.css`.
- Created `src/components/script-system/ScriptDialogueView.test.tsx`.
- Created `src/components/script-system/useScriptConversationEditor.ts`.
- Created `src/components/script-system/useScriptConversationEditor.test.tsx`.
- Modified `src/components/script-system/useScriptDialogueEditor.ts`.
- Modified `src/components/script-system/useScriptDialogueEditor.test.ts`.
- Modified `src/components/script-system/ScriptSplitView.tsx`.
- Modified `src/components/script-system/ScriptSplitView.test.tsx`.
- Created this report.

## Implementation notes

- Replaced the prior Dialogue surface with a compact cast strip, scene/narration/choice treatments, portrait dialogue bubbles, row controls, and a responsive anchored composer.
- Preserved Enter, Shift+Enter, IME, leading-`@`, inline edit, empty-Backspace removal, speaker change, movement, insert-below, and undo/redo interactions.
- Added `useScriptConversationEditor` as an adapter over `useScriptDialogueEditor`; it does not duplicate dialogue persistence.
- Choice writes wait for dialogue idle, fetch the latest flow fingerprint, post one `FlowEdit` with a UUID request ID, refresh production queries after success, and expose 409 responses as retryable without replaying stale edits.
- Scene and narration insertion use the existing source-document synchronization contract and maintain source insertion history.
- Composer dialogue insertion persists its draft and compensates newly created rows when source synchronization fails. Rollback prefers the atomic delete RPC, falls back to batch asset deletion, restores the pre-insert cache snapshot, and preserves the original error/toast/refresh behavior.
- View changes wait for the conversation editor to flush before replacing the canonical workspace URL.
- Flow graph/controller state and topology logic remain unchanged.

## Self-review

- Confirmed all Task 4 mutations delegate to existing production dialogue/source/flow paths.
- Confirmed choice editing uses the latest server fingerprint and does not infer graph topology.
- Confirmed the new rollback regression observes the atomic insert/delete sequence and exact cache restoration.
- Confirmed the speaker-picker test scopes its ARIA option query to the composer listbox rather than the unrelated native row selector.
- Confirmed no temporary typecheck config or generated `.next` files are included.
- Confirmed the final task and topology gates were rerun after the last source changes.

## Concerns and deferred contracts

- Scene/narration source insertion requires derived-Script context (`projectId`, `sourceDocumentId`, and `sourceToken`). Direct non-source Scripts cannot safely persist those row kinds through the current production APIs.
- Scene direct editing/removal is not exposed because this UI does not have an exact production-backed source edit mapping for scene items.
- Choice target editing is not exposed in this view, although `saveChoice` can persist target and text changes.
- Dialogue composer insertion now writes source-backed content, but its inherited dialogue `insert` undo/redo history remains row-oriented. A future source-history contract should make dialogue-insert undo/redo authoritative in the source document, as already done for scene/narration source insertions.
- The database regression suites require their database environment and were skipped by the current environment guard.

## Fix round 1: atomic Script dialogue edits

This round supersedes the scene-edit, choice-target, and dialogue-insert history limitations listed above. It adds the smallest Script-only extension to the existing synchronization contract:

- Derived dialogue inserts use one canonical source `insert` command and synchronize the origin Script in the same source/table transaction.
- Source-backed dialogue insert undo/redo uses source `delete`/`insert` while preserving the source block ID and both before/after anchors.
- Scene edit/delete uses the same atomic transaction. Type 4 edits update Label while preserving compiled Content; deletes remove the stable scene row.
- Choice text and target are editable through the existing Flow edit path.
- Scene, dialogue, and narration rows support keyboard edit entry, adjacent-row navigation, caret splitting, anchored composer focus, and draft flushing before view replacement.
- The forward migration is `supabase/migrations/20261225090000_atomic_origin_script_scene_sync.sql`; historical migrations were not changed.

### Fix-round RED evidence

Atomic synchronization contract before implementation:

```text
npm run test:unit -- --runInBand \
  src/lib/script-system/scriptDialogueDerivedTableSync.test.ts \
  src/app/api/script-dialogue-sync/route.test.ts \
  src/lib/server/scriptDialogueDocumentSyncService.test.ts \
  src/components/script-system/useScriptDialogueEditor.test.ts \
  tests/unit/script-derived-table-sync.test.ts

Test Suites: 4 failed, 1 passed, 5 total
Tests:       5 failed, 33 passed, 38 total
```

Dialogue interaction contract before implementation:

```text
npm run test:unit -- --runInBand \
  src/components/script-system/ScriptDialogueView.test.tsx \
  src/components/script-system/useScriptConversationEditor.test.tsx \
  src/components/script-system/ScriptSplitView.test.tsx

Test Suites: 3 failed, 3 total
Tests:       5 failed, 30 passed, 35 total
```

### Fix-round GREEN evidence

Final focused Task 4 gate after the last scene synchronization regression:

```text
npm run test:unit -- --runInBand \
  src/components/script-system/ScriptDialogueView.test.tsx \
  src/components/script-system/useScriptConversationEditor.test.tsx \
  src/components/script-system/useScriptDialogueEditor.test.ts \
  src/components/script-system/ScriptSplitView.test.tsx

Test Suites: 4 passed, 4 total
Tests:       48 passed, 48 total
Snapshots:   0 total
```

Synchronization contract gate:

```text
Test Suites: 7 passed, 7 total
Tests:       36 passed, 36 total
```

Branch regression gate:

```text
Test Suites: 2 skipped, 1 passed, 1 of 3 total
Tests:       8 skipped, 14 passed, 22 total
```

The two database suites were skipped by their existing environment guards.

Fresh final static verification after the last source change:

- `npx tsc --noEmit`: passed with exit 0.
- ESLint over all 16 changed TypeScript/TSX files: passed with exit 0.
- `git diff --check`: passed with exit 0.

### Fix-round self-review

- Confirmed the route captures the current origin Script fingerprint only when atomic origin synchronization is requested, and the service requires a matching origin operation before entering the transaction.
- Confirmed Type 4 scene edits reuse the existing atomic `edit` operation with Label as the name field and preserve compiled Content.
- Confirmed the forward migration uses the existing guarded `pg_get_functiondef` upgrade pattern and fails closed on an unexpected function body.
- Confirmed branch parsing, graph topology, Storyboard schema, and historical migrations remain unchanged.

## Fix round 2: complete Script dialogue row operations

This round closes the remaining Script dialogue row-operation gaps and two persistence-order regressions:

- Scene, dialogue, and narration rows expose delete controls; dialogue and narration rows expose conversion controls.
- Dialogue↔narration conversion preserves the stable source/speech row ID and updates source plus derived rows atomically. Dialogue→narration removes the obsolete paired action row; undo restores the dialogue type and recreates its cue/action row when required.
- Scene delete history records the source position, stable block ID, and compiled Content. Undo restores the Type 4 row with the same ID and position; redo removes it again.
- Enter splitting inserts the trailing block while the source anchor is unchanged, then shortens the original block.
- New-choice draft flushing uses the explicit persistence result, so failed saves preserve the draft and block view navigation.
- The forward migration is `supabase/migrations/20261225100000_atomic_script_scene_restore_and_conversion.sql`; historical migrations remain unchanged.

### Fix-round-2 RED evidence

The targeted pre-implementation gate failed in exactly the new contracts:

```text
Test Suites: 5 failed, 5 total
Tests:       7 failed, 85 passed, 92 total
```

The failures covered split persistence order, missing row controls, missing scene-delete history, the absent Type 4 restore/conversion planner, missing explicit source-style conversion, and failed choice saves still navigating.

A later ambiguity regression also failed before its fix: explicit dialogue conversion metadata was intercepted by an identically named scene and returned Type 4 instead of Type 3. Explicit conversion metadata now bypasses scene matching, and the focused regression passes.

### Fix-round-2 GREEN evidence

Final focused Task 4 gate:

```text
npm run test:unit -- --runInBand \
  src/components/script-system/ScriptDialogueView.test.tsx \
  src/components/script-system/useScriptConversationEditor.test.tsx \
  src/components/script-system/useScriptDialogueEditor.test.ts \
  src/components/script-system/ScriptSplitView.test.tsx

Test Suites: 4 passed, 4 total
Tests:       53 passed, 53 total
```

Synchronization gate:

```text
Test Suites: 9 passed, 9 total
Tests:       78 passed, 78 total
```

Branch/topology regression gate:

```text
Test Suites: 2 skipped, 1 passed, 1 of 3 total
Tests:       8 skipped, 14 passed, 22 total
```

The two database suites were skipped by their existing environment guards.

Fresh static verification after the final source changes:

- `npx tsc --noEmit`: passed with exit 0.
- Scoped ESLint over all 13 changed TypeScript/TSX files: passed with exit 0.
- `git diff --check`: passed with exit 0 before this report update.

### Fix-round-2 self-review

- Confirmed conversion commands carry explicit `sourceFormat` and target `speechType`, preserve parsed cues for undo, and keep the stable source/speech row ID.
- Confirmed Type 4 scene restore inserts the original ID, compiled Content, and source position, and redo deletes that same row again.
- Confirmed scene matching ignores explicit conversion metadata, including when a scene and dialogue have the same text.
- Confirmed the guarded migration re-entry path adds the Type 4 restore branch only once and fails closed on an unexpected function body.
- Confirmed split tests assert the trailing insert occurs before the source save, and both persistence calls complete.
- Confirmed failed choice persistence returns `false`, retains the draft, and prevents `router.replace` without consulting stale render-time error state.
- Confirmed branch parsing, graph topology, Storyboard schema, and historical migrations remain unchanged.

## Fix round 3: preserve Script dialogue consistency

This round addresses the three remaining review findings without expanding the row-operation scope:

- Failed split shortening now compensates the preinserted source/derived tail by its preallocated block ID and removes the matching source-insert history entry.
- Dialogue-to-narration conversion removes a legacy standalone cue when present; undo restores that cue with the same ID/text exactly once, while combined-cue source documents retain no standalone-cue metadata.
- A scene edited and immediately deleted uses the successfully persisted title, so delete history and undo restore the latest title.

### Fix-round-3 RED evidence

The targeted regressions failed before implementation:

- Split compensation: `result.current.split is not a function`.
- Legacy conversion: the standalone source cue remained after dialogue-to-narration conversion.
- Conversion history: the paired cue ID/text/speech metadata was absent.
- Immediate scene edit/delete: deletion sent `Moonlit dock` instead of the persisted `Upper hall`.

### Fix-round-3 GREEN evidence

Final focused Task 4 gate:

```text
npm run test:unit -- --runInBand \
  src/components/script-system/ScriptDialogueView.test.tsx \
  src/components/script-system/useScriptConversationEditor.test.tsx \
  src/components/script-system/useScriptDialogueEditor.test.ts \
  src/components/script-system/ScriptSplitView.test.tsx

Test Suites: 4 passed, 4 total
Tests:       56 passed, 56 total
Snapshots:   0 total
```

Synchronization gate:

```text
Test Suites: 9 passed, 9 total
Tests:       79 passed, 79 total
Snapshots:   0 total
```

Fresh static verification after the final source changes:

- `npx tsc --noEmit`: passed with exit 0.
- Scoped ESLint over all 10 changed TypeScript/TSX files: passed with exit 0.
- `git diff --check`: passed with exit 0 before this report update.

### Fix-round-3 self-review

- Confirmed split rollback deletes the exact preallocated tail block, synchronizes the derived Script consistently with the corresponding insert, and removes only the matching latest source-insert history entry.
- Confirmed cue history is retained only when the synchronization result reports that cue ID as changed; combined-cue documents therefore do not acquire a standalone cue on undo.
- Confirmed legacy cue undo restores the same cue ID/text immediately before the speech block, is idempotent, and redo removes it again.
- Confirmed immediate scene deletion uses the last successfully persisted title and undo restores `**Upper hall**` with the stable scene ID.
- Confirmed no migration, action-row UUID, graph topology, Storyboard schema, or historical migration changes are included.
