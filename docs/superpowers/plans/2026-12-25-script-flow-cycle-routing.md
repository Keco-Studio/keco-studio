# Script Flow Cycle Routing

**Goal:** Render edited script graphs faithfully without flattening cyclic branches or overlapping choices with the same destination.

**Evidence:** Read-only inspection of the reported script found two Start options targeting O2 and an O1/O1B cycle. No stored rows or connections will be changed.

**Architecture:** Exclude DFS back edges only from the layout dependency graph, not from rendered edges. Route feedback outside node rectangles, separate parallel choice paths and labels, and bundle only forward merge edges.

**Scope:** `src/components/script-system/FlowChartPanel.tsx` and its existing test suite.

- [x] Add failing renderer tests for sibling branches with a cycle, the reported topology, and a forward merge sharing a feedback target.
- [x] Implement cycle-aware layering and distinct feedback/parallel routing without changing graph data.
- [x] Run renderer, page, graph, and state-sync regressions, typecheck, lint, and diff checks.
- [x] Render the actual script graph and verify distinct choice routes and visible feedback without writing to the database.

## Verification

- Watched three original reproductions fail before implementing the fix, then three additional parallel-routing cases fail before extending routing for self loops, feedback, and skipped layers.
- Focused regression run: 11 suites, 94 tests passed. Renderer suite: 17 tests passed.
- Focused ESLint and `git diff --check` passed. `npm run typecheck` passed before the final review adjustment; its final rerun reports an unrelated concurrent edit at `src/app/api/storyboards/[storyboardId]/export/route.ts:90` (`Uint8Array<ArrayBufferLike>` is not assignable to `BodyInit`). No flow-chart type errors were reported; the unrelated export code was left untouched.
- During verification the live script had 21 rows while the saved plan still described 19. Used the production `buildPersistedPlotGraph` / `displayScriptFlowGraph` fallback on current row values, not a fabricated fixture.
- Actual graph output: five nodes, six edges, two distinct Start-to-O2 option curves/label positions, one feedback route. All database access was read-only.
- Generated HTML at `/tmp/keco-script-flow-actual.html` and visually inspected Chromium screenshot `/tmp/keco-script-flow-actual.png` using existing local shared libraries. This checks the actual graph renderer, not a signed-in full-page end-to-end session.
- Start options still share O2 because that is the stored script behavior. A renderer fix must not silently change the user's story targets to invent a tree.
- Independent review identified self-loop paths and labels overlapping a same-layer sibling. Reproduced the canvas clipping with a failing test, then reserved loop-aware canvas padding and sibling spacing; the regression now passes.
