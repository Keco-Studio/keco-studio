# Script Footer Demo Interaction Repair

**Goal:** Restore the existing approved demo interaction contract for dialogue insertion without persisting empty source blocks.

**Reference:** `docs/superpowers/specs/2026-12-24-script-storyboard-demo-workspace-design.md` and the local demo's `tkAddMenu`, `tkBind`, and `tkNext` functions.

**Architecture:** Reuse `ScriptInlineInsertRow` and the existing row-panel draft lifecycle for footer insertion. An insert panel with a null anchor renders at the conversation end and saves through `editor.insert` without an `afterItemId`. Keep empty drafts local, preserve failed drafts, and flush populated drafts before structural operations and view switches.

## Implementation

- [x] Add failing component tests for immediate blank rows, footer draft preservation, failed-save retention, inline Enter continuation, empty-footer Backspace, narrator insertion, speaker alternation, and accessible footer-menu navigation.
- [x] Extend insertion panels to allow a null anchor, share draft rendering, and replace footer mode switching with immediate insertion. Continue after inline Enter at the current row rather than redirecting text to the footer.
- [x] Resolve the next speaker from preceding dialogue, respect explicit picker choices, and persist Narrator input as narration. Restore empty-footer Backspace and menu dismissal/focus behavior.
- [x] Update browser acceptance to fill the new inline rows and document the interaction contract.
- [x] Run focused Jest regressions, TypeScript checks, targeted ESLint, and browser acceptance when the configured local services are available. Review the final diff without overwriting pre-existing workspace changes.

## Verification

- Focused component/editor/history/workspace regression: 4 suites, 102 tests passed.
- Script-system regression: 34 suites and 272 tests passed; `ScriptCreateDialog.test.tsx` cannot initialize because its existing jsdom fixture does not provide `TextEncoder`.
- Targeted ESLint, `npm run typecheck`, and `git diff --check`: passed.
- `script-footer-insertion.spec.ts`: passed in Chromium against the existing development server and local Supabase, covering all four blank types at 1280 px and 390 px, cancellation without persisted rows, and dialogue save/reload. Used a temporary Playwright configuration without server startup and the already-present Chromium shared-library directory.
- The broader `script-demo-workspace.spec.ts` reaches the existing character creation modal but stops on its `Appearance 1` selected-state assertion before footer coverage. This independent character-picker assertion was not changed.
- Review found and regression tests reproduced two edge cases: double flushing a populated row alongside footer text and a footer-menu click lost to blur autosave. Both are covered and fixed; rapid composer submissions are also deduplicated.
- Follow-up review reproduced stale source anchors between sequential appends and deferred menu openings surviving cancellation. The conversation hook now remembers a successful append anchor for the same conversation snapshot, and pending menu openings have cancellable request generations. Regression tests cover source ordering and Escape without delayed focus stealing; the dedicated browser acceptance passed again after these fixes.
- Tail-anchored insertions created by inline Enter also advance the remembered append position. Parameterized regression covers both anchored and unanchored tail insertion, and a separate test ensures middle-of-conversation insertion does not change the append target.

## Boundaries

- No database, converter, flow-graph, or Storyboard behavior changes.
- No demo HTML persistence or simplified demo branch algorithms in production.
- Existing row insertions retain their production save and retry semantics.
- Choice insertion continues through the existing production choice API rather than inventing placeholder branch destinations.
