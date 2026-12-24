# Task 8 report — production Flow demo canvas

## Result

Implemented the production Script Flow workspace as the full-canvas demo-style view while preserving the existing persisted editor. `ScriptSplitView` now mounts `ScriptFlowView`, which projects production rows into compact start, scene, story, choice, result, and end cards and delegates editing to `InlineFlowChart`.

The canvas includes bottom-right zoom controls, missing-target warnings, keyboard-selectable nodes, a diagnostic disclosure, responsive styling, focus-visible treatment, and reduced-motion handling. The existing flow endpoint, fingerprints, option edits, wiring, copy/paste, duplication, undo, and 409 reload paths remain in `InlineFlowChart`.

Flow node actions can now flush pending Dialogue drafts, route to `?view=dialogue&rowId=<stable-id>`, focus the owning conversation item, scroll it into view without smooth motion, and briefly flash it. Explicit graph previews remain read-only even when `createdNodeIds` is empty.

## TDD evidence

Initial RED command:

```bash
npm run test:unit -- --runInBand src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.test.tsx
```

It failed because `ScriptFlowView` did not exist and because `FlowChartPanel` did not render caller-projected card metadata. Subsequent RED coverage also caught an empty-created-node preview incorrectly mounting the persisted editor and source focus requesting smooth scrolling.

Focused GREEN command on the final implementation:

```bash
npm run test:unit -- --runInBand src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.test.tsx
```

Result: 2 suites passed, 18 tests passed, 0 failed.

The full repository suite exposed one obsolete source-text test that still required the pre-Task-2 permanent split pane (`FlowChartPanel`, split-ratio persistence, mouse divider handlers, and collapse state) inside `ScriptSplitView`. The approved workspace shell renders one tabbed surface at a time, and rendered `ScriptSplitView` tests cover the replacement behavior. The obsolete source-grep block was removed; independent storage, page, TopBar, and Flow panel checks remain. Its focused GREEN command was:

```bash
npm run test:unit -- --runInBand tests/unit/script-system/script-split-wiring.test.ts src/components/script-system/ScriptSplitView.test.tsx
```

Result: 2 suites passed, 26 tests passed, 0 failed.

## Final verification

Exact Task 8 Flow and branch command:

```bash
npm run test:unit -- --runInBand src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.test.tsx src/components/script-system/ScriptSplitView.test.tsx tests/unit/api/script-flow-editing.test.ts tests/unit/database/script-flow-editing.behavior.test.ts tests/unit/database/script-flow-regeneration.behavior.test.ts
```

Result: 4 suites passed, 2 database suites skipped by the environment; 42 tests passed, 8 skipped, 0 failed.

Task 1 integration boundary:

```bash
npm run test:unit -- --runInBand tests/unit/script-system/storyboard-separation.test.ts tests/unit/script-system/demo-workspace-boundary.test.ts
```

Result: 2 suites passed, 6 tests passed, 0 failed.

Full repository unit suite:

```bash
npm run test:unit -- --runInBand
```

Result: 904 suites passed, 38 skipped; 6,198 tests passed, 333 skipped, 0 failed.

Static checks:

```bash
npm run typecheck
npm run lint
git diff --check
```

Results:

- TypeScript exited 0 with no diagnostics.
- ESLint exited 0 with 0 errors and the existing repository baseline of 463 warnings.
- `git diff --check` exited 0.
- Scoped ESLint over all changed TypeScript/TSX files exited 0 with no findings.

## Review

- Confirmed `FlowChartPanel` consumes caller-projected presentation metadata and does not infer production row types.
- Confirmed `ScriptFlowView` wraps `InlineFlowChart` rather than rebuilding persistence or topology behavior.
- Confirmed explicit previews cannot fetch or expose persisted editing actions, including empty created-node previews.
- Confirmed source routing flushes drafts before navigation and uses stable persisted row IDs.
- Confirmed source focus handles merged conversation items, focuses an actionable child where available, and cleans up its flash timer.
- Confirmed the 64px card geometry is shared by the graph and wiring layers.
- Confirmed responsive, keyboard, focus-visible, and reduced-motion paths have implementation and test coverage.

No Task 8 code concern remains. The only verification caveat is the expected environment skip for the two database behavior suites; the full repository suite also retains its existing skip policy and lint warning baseline.

## Files

- Added `src/components/script-system/ScriptFlowView.tsx`
- Added `src/components/script-system/ScriptFlowView.module.css`
- Added `src/components/script-system/ScriptFlowView.test.tsx`
- Updated `src/components/script-system/FlowChartPanel.tsx`
- Updated `src/components/script-system/FlowChartPanel.test.tsx`
- Updated `src/components/script-system/InlineFlowChart.tsx`
- Updated `src/components/script-system/ScriptFlowEditor.module.css`
- Updated `src/components/script-system/ScriptSplitView.tsx`
- Updated `src/components/script-system/ScriptSplitView.module.css`
- Updated `src/components/script-system/ScriptSplitView.test.tsx`
- Updated `src/components/script-system/ScriptDialogueView.tsx`
- Updated `src/components/script-system/ScriptDialogueView.module.css`
- Updated `src/components/script-system/ScriptDialogueView.test.tsx`
- Updated `tests/unit/script-system/script-split-wiring.test.ts`

## Fix round 1 — semantic cards and diagnostic mutation guards

### Root cause

1. `projectFlowNodePresentations` classified the first graph node as `start` and any node without outgoing graph edges as `end` before examining production rows. That made graph ordering and resolved topology override authoritative choice rows, option-result edges, and `Commands: End`. The existing production model already exposes the required semantic primitives through `optionIndexes` and `commandTokens`; presentation was applying them too late.
2. Adding source-dialogue navigation widened context-menu availability from `editable` to `editable || onFocusDialogue`, but persistence actions inside that menu and the `place()` mutation path still checked only `data.canEdit`. A diagnostic snapshot therefore reopened Duplicate Script, Paste, and Duplicate nodes, and native paste could reach the POST endpoint. The original invariant is `canEdit && diagnostics.length === 0`; it needed to remain authoritative at both the UI and function boundaries.

The fix keeps semantic row kinds ahead of topology fallback, uses node position only as the explicit entry cue, renders a semantic entry as `Start · <kind>`, and recognizes exact `End` command tokens. `InlineFlowChart` now computes one diagnostic-aware `editable` predicate before its mutation functions, guards `place()` and Duplicate Script with it, and uses it for persistence-changing menu actions. Copy and Edit source dialogue remain available because they do not mutate flow persistence.

### RED

Focused command after correcting a jsdom-only `TextEncoder` fixture prerequisite, before any production change:

```bash
npm run test:unit -- --runInBand src/components/script-system/ScriptFlowView.test.tsx
```

Result:

```text
FAIL src/components/script-system/ScriptFlowView.test.tsx
Test Suites: 1 failed, 1 total
Tests:       5 failed, 7 passed, 12 total
```

The five expected failures were:

- first-node unresolved choice received `kind: start` instead of `kind: choice` and `Start · Choice`;
- terminal option destination received `kind: end` instead of `kind: result`;
- an entry row containing `Score +1; End` received `kind: start` instead of `kind: end`;
- Duplicate Script remained visible while diagnostics disabled editing;
- native paste called `beforeOpen`, proving it entered the mutation path despite diagnostics.

After fixing only semantic projection, the same command showed the intended incremental state:

```text
Test Suites: 1 failed, 1 total
Tests:       2 failed, 10 passed, 12 total
```

Only the mutation-menu and native-paste authorization tests remained RED.

### GREEN

Focused command:

```bash
npm run test:unit -- --runInBand src/components/script-system/ScriptFlowView.test.tsx
```

Result:

```text
Test Suites: 1 passed, 1 total
Tests:       12 passed, 12 total
Snapshots:   0 total
```

Task 8 Flow and branch coverage:

```bash
npm run test:unit -- --runInBand src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.test.tsx src/components/script-system/ScriptSplitView.test.tsx tests/unit/api/script-flow-editing.test.ts tests/unit/database/script-flow-editing.behavior.test.ts tests/unit/database/script-flow-regeneration.behavior.test.ts
```

Result:

```text
Test Suites: 2 skipped, 4 passed, 4 of 6 total
Tests:       8 skipped, 47 passed, 55 total
Snapshots:   0 total
```

Boundary coverage:

```bash
npm run test:unit -- --runInBand tests/unit/script-system/storyboard-separation.test.ts tests/unit/script-system/demo-workspace-boundary.test.ts
```

Result: 2 suites passed, 6 tests passed, 0 failed.

Full repository regression:

```bash
npm run test:unit -- --runInBand
```

Result:

```text
Test Suites: 38 skipped, 904 passed, 904 of 942 total
Tests:       333 skipped, 6203 passed, 6536 total
Snapshots:   0 total
```

Static verification:

```bash
npm run typecheck
npx eslint src/components/script-system/ScriptFlowView.tsx src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/InlineFlowChart.tsx
npm run lint
git diff --check
```

Results: typecheck passed with no diagnostics; scoped ESLint passed with no findings; repository lint exited 0 with 0 errors and the unchanged 463-warning baseline; diff whitespace validation passed.

No fix-round concern remains. The two database behavior suites remain environment-skipped, and no production topology, persistence payload, endpoint, fingerprint, copy/paste semantics, or branch-generation logic changed.
