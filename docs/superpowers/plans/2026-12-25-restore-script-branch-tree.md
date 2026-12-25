# Restore Script Branch Tree Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore the Flow Chart workspace to the original compact top-down branch tree shown in the former right-hand Script pane.

**Architecture:** Keep `ScriptFlowView` as the workspace boundary, but make it delegate to the established `FlowChartPanel` tree renderer instead of the recently introduced `InlineFlowChart` card-and-socket canvas. Restore the panel's original 180×48 node geometry and remove the semantic-card and corner-zoom presentation added by the regression commit.

**Tech Stack:** Next.js 16, React 19, TypeScript 5.9, Jest 30, Testing Library, CSS Modules.

**Spec:** User-provided before/after screenshots in the 2026-12-25 conversation; the target is the original right-side `Branch Structure` tree.

## Global Constraints

- Preserve all unrelated uncommitted workspace changes.
- Keep the saved production `FlowGraph` as the source of topology and labels.
- Do not restore the old split-pane page layout; only restore its compact tree visualization inside the current Flow Chart tab.
- Keep keyboard node selection and read-only graph preview behavior supplied by `FlowChartPanel`.

---

### Task 1: Restore the compact branch-tree renderer

**Files:**
- Modify: `src/components/script-system/ScriptSplitView.test.tsx`
- Modify: `src/components/script-system/ScriptFlowView.tsx`
- Modify: `src/components/script-system/ScriptFlowView.test.tsx`
- Modify: `src/components/script-system/FlowChartPanel.tsx`
- Modify: `src/components/script-system/FlowChartPanel.test.tsx`
- Modify: `src/components/script-system/InlineFlowChart.tsx`
- Modify: `src/components/script-system/ScriptSplitView.module.css`

**Interfaces:**
- Consumes: `FlowChartPanelProps.graph`, `selectedPlotNodeId`, `previewNodeIds`, and `onSelectPlotNode`.
- Produces: a `ScriptFlowView` whose visible SVG uses the original compact nodes and automatically routed tree edges.

- [ ] **Step 1: Write the failing workspace regression test**

Update the project-context Flow Chart test to assert the consumer-visible tree contract:

```tsx
expect(markup).toContain('aria-label="Script flow chart"');
expect(markup).toContain('data-flow-route="direct"');
expect(markup).not.toContain('role="status"');
expect(markup).not.toContain('data-flow-card-kind');
expect(markup).not.toContain('aria-label="Flow zoom controls"');
```

- [ ] **Step 2: Run the regression test and verify RED**

Run: `npm run test:unit -- --runInBand src/components/script-system/ScriptSplitView.test.tsx -t "keeps the original compact branch tree"`

Expected: FAIL because the current project-context view mounts `InlineFlowChart`, semantic cards, and corner zoom controls.

- [ ] **Step 3: Restore the tree boundary and original node geometry**

Make `ScriptFlowView` render `FlowChartPanel` directly with:

```tsx
<FlowChartPanel
  graph={graph}
  title="Branch Structure"
  selectedPlotNodeId={selectedNodeId}
  previewNodeIds={previewNodeIds}
  readOnly={readOnly}
  referenceLabel={readOnly ? 'Agent preview' : undefined}
  onSelectPlotNode={onSelectNode}
/>
```

Restore `FLOW_NODE_HEIGHT` to `48`, center the node label at `y={29}`, and remove the recently added semantic-card metadata/content and fixed corner zoom buttons. Keep the exported width/height constants so the dormant direct-wiring editor remains type-safe.

- [ ] **Step 4: Align focused component tests with the restored behavior**

Replace the full-canvas editor expectations with assertions that `ScriptFlowView` renders ordinary tree routes, compact nodes, no sockets/status surface, and still selects nodes from the keyboard. Remove card-projection tests that no longer describe the user-facing workspace.

- [ ] **Step 5: Run focused tests and verify GREEN**

Run: `npm run test:unit -- --runInBand src/components/script-system/ScriptSplitView.test.tsx src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.test.tsx`

Expected: PASS.

- [ ] **Step 6: Run static verification**

Run: `npm run typecheck`

Run: `npm run lint -- --quiet src/components/script-system/ScriptFlowView.tsx src/components/script-system/FlowChartPanel.tsx src/components/script-system/InlineFlowChart.tsx src/components/script-system/ScriptSplitView.test.tsx src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.test.tsx`

Expected: both commands PASS.

- [ ] **Step 7: Review the final diff**

Run: `git diff --check`

Run: `git diff -- src/components/script-system/ScriptFlowView.tsx src/components/script-system/FlowChartPanel.tsx src/components/script-system/InlineFlowChart.tsx src/components/script-system/ScriptSplitView.module.css src/components/script-system/ScriptSplitView.test.tsx src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.test.tsx`

Expected: only the branch-tree regression fix and its tests are present; unrelated dirty files remain untouched.
