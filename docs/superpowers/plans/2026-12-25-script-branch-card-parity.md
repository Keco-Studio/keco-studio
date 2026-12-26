# Restore dialogue branch card parity

## Goal
Match the original dialogue demo: inserting a branch opens two compact, wrapping option cards. Each card has an option text field above an optional destination, with inline add/remove controls. Preserve current flow validation and failure recovery.

## Implementation
1. Reproduce the differences in `ScriptDialogueView.test.tsx`: two initial cards, direct editing, adding/removing draft cards, retaining failed drafts, and Escape cancellation.
2. Extend choice insertion in `useScriptConversationEditor.ts` to accept multiple options and save them in one fingerprint-checked flow request. Cover sparse existing indexes and destination resolution in its hook tests.
3. Render draft choice cards in `ScriptInlineInsertRow.tsx`; keep the parent row panel responsible for unsaved values and flush operations. Restore directly editable existing cards in `ScriptDialogueView.tsx` without changing source-row identities.
4. Match the demo CSS: wrapping flex layout, 220px cards, 8px gap, 12px radius, stacked compact fields, amber empty-destination hint, and mobile-safe widths.
5. Run focused Jest suites, type checking, ESLint, CSS Modules compilation, and desktop/mobile browser layout checks. Do not change unrelated in-progress work or commit changes.
