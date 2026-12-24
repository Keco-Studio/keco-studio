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

## Fix round 1: stable errors and cross-process creation idempotency

### Review findings

- Disabling the hook cleared its error, so returning to the board view silently retried a failed POST.
- Route-level list-then-create and the client in-flight map could not prevent duplicate Storyboards across concurrent server processes.

### RED evidence

The focused pre-fix command failed in the intended contracts:

```text
npm run test:unit -- --runInBand \
  src/components/script-system/useScriptStoryboard.test.tsx \
  tests/unit/api/storyboards-route.test.ts \
  tests/unit/database/script-storyboard-idempotency-migration.test.ts \
  tests/unit/database/storyboards.behavior.test.ts

FAIL useScriptStoryboard.test.tsx
Expected the creation error after disable; received null.

FAIL storyboards-route.test.ts
Concurrent linked creates both returned HTTP 201.

FAIL script-storyboard-idempotency-migration.test.ts
The atomic migration did not exist.
```

### Implementation

- The hook preserves a same-resource error while disabled and refuses to fetch when re-enabled until `retry()` or `refresh()` explicitly clears the error and advances the request version. Resource identity changes still clear stale state.
- Added `createScriptStoryboard` to validate content through `parseStoryboardContent` and invoke one atomic database RPC.
- Added forward migration `20261225110000_script_storyboard_idempotency.sql`. The RPC authenticates a project writer, validates the Script-linked aggregate, takes a transaction advisory lock keyed by project and Script library, rechecks the latest matching row, and either returns it or inserts exactly one row before releasing the transaction.
- The route retains its permission check, fast existing-row response, and source flow/snapshot construction. Concurrent misses converge in the RPC and map to HTTP 201 for the creator and HTTP 200 for the waiter.
- No Storyboard table/index/constraint change was introduced, and existing duplicate rows are neither deleted nor rewritten.

### Tests

- Added a failed-POST transition regression covering enabled → disabled → enabled and explicit retry.
- Added an explicit refresh recovery regression.
- Added parallel route status mapping coverage.
- Added migration assertions for lock-before-recheck-before-insert ordering, fixed search path, writer authority, grants, and absence of uniqueness/table alterations.
- Added a live database behavior test that invokes the service concurrently and expects one ID, one created result, one reused result, and one stored matching row. This test remains protected by the existing local-RLS environment gate.
