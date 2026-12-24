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
