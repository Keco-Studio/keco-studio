# Preserve Edited Script Branches Implementation Plan

> **For agentic workers:** Execute the regression-test and implementation steps in order. Preserve unrelated uncommitted changes. Do not commit without user approval.

**Goal:** Keep the original branch topology and selected chapter after dialogue edits, row insertion/deletion/reordering, and asynchronous title refreshes.

**Architecture:** Share a stateful graph reconciliation hook between the Script page and standalone workspace. Retain the last known graph while the persisted plan has a stale row count; remap chapter membership using stable row IDs. Recover saved memberships from surviving story labels when the mapping is unambiguous, including after reopening. Accept refreshed persisted graphs, apply asynchronous titles without replacing current topology, and keep the workspace mounted under a library-stable key.

**Tech Stack:** React, Next.js, TypeScript, Jest, Testing Library.

**Spec:** User screenshot and report: the first graph is correct, but editing causes it to collapse into a vertical chain.

## Global Constraints

- Do not invent branch nodes or modify saved story data to compensate for display bugs.
- Keep existing keyboard selection and read-only previews.
- Preserve unrelated ongoing workspace changes.

### Task 1: Regression coverage

**Files:** `src/components/script-system/ScriptSplitView.test.tsx`, `src/components/script-system/useScriptFlowGraph.test.tsx`, `tests/unit/script-system/script-page-graph.test.tsx`, `src/components/script-system/FlowChartPanel.test.tsx`.

**Interfaces:** Exercise graph updates through rendered components and stable row identities.

- [x] Add tests for a refreshed saved graph with unchanged row IDs.
- [x] Add tests for inserted, deleted, and reordered rows while the saved graph is temporarily unavailable.
- [x] Add a page-level regression for asynchronous title updates and editing without remounting or losing branch selection.
- [x] Assert that automatic fit shrinks wide graphs without enlarging compact graphs.
- [x] Run the focused tests and confirm the expected failures before implementation.

### Task 2: Reconcile graph state

**Files:** `src/components/script-system/useScriptFlowGraph.ts`, `src/components/script-system/ScriptSplitView.tsx`, `src/app/(dashboard)/script-system/[projectId]/script/[libraryId]/page.tsx`, `src/components/script-system/FlowChartPanel.tsx`, `src/lib/script-system/buildPersistedPlotGraph.ts`, `src/lib/script-system/buildPersistedPlotGraph.test.ts`, `src/lib/server/scriptPlotTitleService.ts`.

**Interfaces:** `useScriptFlowGraph({ libraryId, rows, flowRows, persistedGraph })` returns the current display graph without discarding existing topology on row-count mismatch.

- [x] Extract shared graph reconciliation and use it in the page and workspace.
- [x] Accept authoritative graph updates even when the row IDs do not change.
- [x] Keep the page key stable within the same library and overlay AI labels onto current graph topology.
- [x] Cap automatic enlargement at natural scale while retaining manual zoom.
- [x] Recover saved graphs from complete surviving story-label mappings; preserve positional compatibility for sparse or duplicated legacy labels and reject ambiguous stale mappings.
- [x] Run the focused regressions and related existing suites.

### Task 3: Verification

- [x] Run related graph, page, workspace, renderer, and title-route tests: 11 suites, 87 tests passed.
- [x] Run `npm run typecheck`, `npm run typecheck:api`, and focused `eslint --quiet`: passed.
- [x] Review the task diff and `git diff --check`: passed. No live-browser verification against the user's actual script was performed.
