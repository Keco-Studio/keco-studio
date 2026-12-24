# Task 9 implementation report

## Outcome

Implemented the demo-style Script creation dialog and retained one authoritative production conversion path.

- Added the four creation modes: Blank, Template, Agent, and Import.
- Added template selection, Agent prompt entry, Library document selection, pasted text, and `.txt` / `.md` file import with a content summary.
- Added pending/error behavior that preserves the current draft on failure, query invalidation, workspace expansion, and navigation to the canonical Dialogue URL.
- Added an authenticated, project-scoped creation endpoint with Zod validation and admin/editor authorization.
- Added all-or-cleaned-up backing Document and workspace membership lifecycle handling.
- Extracted conversion, cache selection, semantic-audit behavior, AI usage recording, progress, fallback rejection, Story IR/plot-plan persistence, source synchronization, and synchronization cleanup into one shared server service used by both creation and `/api/import-script`.
- Added the explicit `createEmptyDerivedScript` operation for Blank mode without changing `importStoryDocument`'s empty-content rejection.

## Production flow

`resolveAndPersistScript` is now the sole shared resolve-and-persist orchestration. The existing import route passes its verified source snapshot, folder placement, abort signal, and progress callback into it. The new creation endpoint first creates the source Document and workspace membership, then:

- Blank calls `createEmptyDerivedScript` and creates the normal 17 Script fields with zero asset rows.
- Template, Agent, and Import call `resolveAndPersistScript` exactly once and persist through `importStoryDocument`.

If creation fails after the backing Document is made, the service removes workspace membership and deletes the Document. Library insertion retains its existing internal cleanup, and source synchronization retains library cleanup before the outer workspace cleanup runs.

## UI and accessibility

The dialog follows the demo's shared modal hierarchy and restrained blue workspace language. The four-mode segmented control is the signature interaction; the remaining controls inherit the existing Script workspace palette and typography.

Implemented:

- narrow-screen bottom-sheet layout;
- visible keyboard focus and arrow-key tab switching;
- focus entry, trapping, and restoration;
- Escape handling with IME composition guards;
- disabled submission and modal dismissal while creation is pending;
- reduced-motion behavior;
- accessible dialog, tablist, listbox, status, and error semantics.

## TDD evidence

Focused behavioral tests were written before production implementation. The RED run failed because the new client helper, dialog, creation service, route, and explicit empty operation did not exist; the two empty-operation tests failed with `createEmptyDerivedScript is not a function`.

The GREEN tests cover:

- name validation and disabled submission;
- all four creation modes;
- template source selection;
- Agent prompt submission without client-side generation;
- Library document selection;
- pasted source and dialogue/narration summary;
- `.txt` and `.md` reading and unsupported-file rejection;
- progress and preserved source after failure;
- query invalidation and canonical Dialogue navigation;
- authenticated route validation and project ownership;
- one resolver/import call for Template, Agent, and Import;
- explicit zero-row Blank creation without resolver use;
- workspace membership and backing Document cleanup;
- unchanged import streaming, Story IR, plot-plan, cache, and source synchronization behavior.

## Verification

- Focused creation/import/conversion suites: 51 tests passed.
- `npm run typecheck`: passed.
- `npm run typecheck:api`: passed.
- Scoped ESLint: 0 errors; three existing warnings remain in `ScriptSidebar.tsx` (`react-hooks/set-state-in-effect` and two treeitem `aria-selected` warnings).
- Full `npm run test:unit -- --runInBand`: 908 suites passed, 6,233 tests passed, 38 suites / 333 tests skipped by the repository configuration, 0 failures.

## Scope notes

No Storyboard schema/API, graph persistence, branch/merge model, or Script synchronization contract was changed. No demo parsing, generation, cast, undo, or HTML-string state implementation was copied.
