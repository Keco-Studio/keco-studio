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
