# Task 5 report: Active Script Storyboard resolution

## Status

Implemented the active Storyboard resolver, Script-linked create idempotency, and board-only shell integration. Dialogue and Flow remain independent of Storyboard loading and errors. The shell keeps a labelled temporary Storyboard state surface; the real `ScriptStoryboardView` remains deferred to Task 7 as required.

## RED evidence

Hook and route tests were added before production code:

```text
npm run test:unit -- --runInBand src/components/script-system/useScriptStoryboard.test.tsx tests/unit/api/storyboards-route.test.ts

FAIL useScriptStoryboard.test.tsx
Cannot find module './useScriptStoryboard'

FAIL storyboards-route.test.ts
Expected HTTP 200 for an existing linked Storyboard; received 201.

Test Suites: 2 failed, 2 total
Tests: 1 failed, 7 passed, 8 total
```

Shell integration tests then failed because `ScriptSplitView` did not invoke the resolver or project its error/resolved states.

## GREEN evidence

Focused hook and route gate:

```text
npm run test:unit -- --runInBand src/components/script-system/useScriptStoryboard.test.tsx tests/unit/api/storyboards-route.test.ts
Test Suites: 2 passed, 2 total
Tests: 12 passed, 12 total
```

Shell gate:

```text
npm run test:unit -- --runInBand src/components/script-system/ScriptSplitView.test.tsx
Test Suites: 1 passed, 1 total
Tests: 19 passed, 19 total
```

Combined Task 5 and Storyboard behavior gate:

```text
npm run test:unit -- --runInBand \
  src/components/script-system/useScriptStoryboard.test.tsx \
  tests/unit/api/storyboards-route.test.ts \
  tests/unit/database/storyboards.behavior.test.ts \
  src/components/script-system/ScriptSplitView.test.tsx

Test Suites: 1 skipped, 3 passed, 3 of 4 total
Tests: 6 skipped, 31 passed, 37 total
```

The database behavior suite was skipped by its existing environment guard.

Additional verification:

- `npm run typecheck` — passed.
- Scoped ESLint over all changed TypeScript/TSX files — passed.
- `git diff --check` — passed.

Full repository unit run:

```text
npm run test:unit -- --runInBand
Test Suites: 3 failed, 38 skipped, 889 passed, 892 of 930 total
Tests: 5 failed, 332 skipped, 6077 passed, 6414 total
```

All five failures are pre-existing future-task boundary expectations: missing `ScriptFlowView.tsx`, missing `ScriptStoryboardView.tsx`, and split-ratio wiring not yet present in `ScriptSplitView.tsx`. Those files/features are absent at the starting HEAD and belong to later tasks; Task 5 explicitly forbids creating the real Storyboard view early.

## Files

- Created `src/components/script-system/useScriptStoryboard.ts`.
- Created `src/components/script-system/useScriptStoryboard.test.tsx`.
- Modified `src/app/api/storyboards/route.ts`.
- Modified `tests/unit/api/storyboards-route.test.ts`.
- Modified `src/components/script-system/ScriptSplitView.tsx`.
- Modified `src/components/script-system/ScriptSplitView.test.tsx`.
- Created this report.

## Implementation notes

- The hook lists project Storyboards, filters by `source_script_library_id`, and selects the newest `updated_at` match.
- If none exists, it posts the exact Script-linked create payload. A module-level `${projectId}:${libraryId}` promise map shares one create across Strict Mode and concurrent consumers and removes settled entries in `finally`.
- Failed resolution remains stable until an explicit retry/refresh attempt; retry clears the error before resolving again.
- The POST route checks project role first, reuses the newest matching board with HTTP 200, and only runs the existing source snapshot validation/create path when no match exists, returning HTTP 201 for creation.
- `ScriptSplitView` always obeys hook rules but enables network work only for `view === 'board'` with project context. Its temporary surface exposes loading, creating, error/retry, and resolved-row state.
- No demo algorithms, schema changes, or premature production Storyboard view were added.

## Self-review

- Confirmed unrelated-library rows cannot satisfy resolution even when newer.
- Confirmed unordered matching rows select the latest timestamp on both client and server.
- Confirmed two Strict Mode consumers share one POST.
- Confirmed server reuse bypasses source reading, snapshot building, and creation.
- Confirmed Dialogue and Flow render without Storyboard requests and do not expose board errors.
