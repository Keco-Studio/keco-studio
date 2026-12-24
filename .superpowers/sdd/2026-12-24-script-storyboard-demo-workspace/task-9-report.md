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

## Fix round 1: server template authority and short-viewport containment

### Root-cause analysis

Template creation crossed the UI → route → service boundary with both `templateId` and caller-provided `sourceText`. The route accepted any nonempty ID and did not cap the template text, while `createScriptWorkspace` ignored the ID and converted the submitted text. The template label therefore described only a client convention: neither identity nor source was established by the server, and the import payload ceiling could be bypassed through template mode.

The creation dialog capped its outer height and clipped overflow, but `.dialog` was not a column flex container. Although `.form` and `.body` had partial flex declarations, the form did not consume and constrain the remaining dialog height and the body did not flex into the remaining form height. On short viewports, content could therefore extend through the clipped dialog instead of only the body scrolling, making the footer unreachable.

The fix moves the existing templates into one server-safe shared catalog. The client sends only a catalog ID; the strict route schema accepts only catalog IDs and rejects any template `sourceText`; the service resolves the canonical source before persistence and rejects unknown or over-10-MB catalog entries. The production converter remains the single resolver after that lookup. The layout fix completes the height chain with a column-flex dialog, a constrained/overflow-hidden flex form, and a flexing scroll body while keeping the footer outside that body.

### Strict TDD command record

Template identity/source RED:

```text
npm run test:unit -- --runInBand src/components/script-system/ScriptCreateDialog.test.tsx 'src/app/api/script-workspace/[projectId]/create/route.test.ts' src/lib/server/scriptWorkspaceCreationService.test.ts
Result: exit 1; 2 suites failed, 2 tests failed, 8 passed. The dialog sent `sourceText`, and the service converted attacker-supplied text. Jest pattern selection did not include the bracketed route path.

npm run test:unit -- --runInBand --runTestsByPath 'src/app/api/script-workspace/[projectId]/create/route.test.ts'
Result: exit 1; 1 suite failed, 2 tests failed, 9 passed. A template request without source returned 400, while a source-bearing template request returned 201.
```

Minimal identity/source GREEN:

```text
npm run test:unit -- --runInBand src/components/script-system/ScriptCreateDialog.test.tsx src/lib/server/scriptWorkspaceCreationService.test.ts
Result: exit 0; 2 suites passed, 10 tests passed.

npm run test:unit -- --runInBand --runTestsByPath 'src/app/api/script-workspace/[projectId]/create/route.test.ts'
Result: exit 0; 1 suite passed, 11 tests passed.
```

Unknown-template RED:

```text
npm run test:unit -- --runInBand src/lib/server/scriptWorkspaceCreationService.test.ts
Result: exit 1; 1 suite failed, 1 test failed, 5 passed. The service threw an undefined-property error instead of an explicit unknown-template error.

npm run test:unit -- --runInBand --runTestsByPath 'src/app/api/script-workspace/[projectId]/create/route.test.ts'
Result: exit 1; 1 suite failed, 1 test failed, 11 passed. An invented template ID returned 201.
```

Unknown-template GREEN:

```text
npm run test:unit -- --runInBand src/lib/server/scriptWorkspaceCreationService.test.ts
Result: exit 0; 1 suite passed, 6 tests passed.

npm run test:unit -- --runInBand --runTestsByPath 'src/app/api/script-workspace/[projectId]/create/route.test.ts'
Result: exit 0; 1 suite passed, 12 tests passed.
```

Oversized-template RED and GREEN:

```text
npm run test:unit -- --runInBand src/lib/server/scriptWorkspaceCreationService.test.ts
RED result: exit 1; 1 suite failed, 1 test failed, 6 passed. A 10 MB + 1 catalog source resolved and persisted instead of rejecting.

npm run test:unit -- --runInBand src/lib/server/scriptWorkspaceCreationService.test.ts
GREEN result: exit 0; 1 suite passed, 7 tests passed.
```

Short-mobile layout RED and GREEN:

```text
npm run test:unit -- --runInBand src/components/script-system/ScriptCreateDialog.test.tsx
Harness result 1: exit 1; `toMatchObject` could not inspect `CSSStyleDeclaration`; test corrected to compare extracted computed values without changing production.
Harness result 2: exit 1; the global CSS stub removed class names; test corrected with explicit dialog/form/body/footer module mappings without changing production.
RED result: exit 1; 1 suite failed, 1 test failed, 5 passed. Computed dialog style was `display: block` with no column flex direction.

npm run test:unit -- --runInBand src/components/script-system/ScriptCreateDialog.test.tsx
GREEN result: exit 0; 1 suite passed, 6 tests passed.
```

### Fix-round verification

```text
npm run test:unit -- --runInBand src/components/script-system/ScriptCreateDialog.test.tsx src/lib/script-system/scriptCreation.test.ts src/lib/server/scriptWorkspaceCreationService.test.ts tests/unit/api-import-script-route.test.ts tests/unit/script-conversion-service.test.ts tests/unit/agent/import-script-story-ir.test.ts
Result: exit 0; 6 suites passed, 43 tests passed.

npm run test:unit -- --runInBand --runTestsByPath 'src/app/api/script-workspace/[projectId]/create/route.test.ts'
Result: exit 0; 1 suite passed, 12 tests passed.

npm run typecheck
Result: exit 0.

npm run typecheck:api
Result: exit 0.

npx eslint 'src/app/api/script-workspace/[projectId]/create/route.ts' 'src/app/api/script-workspace/[projectId]/create/route.test.ts' src/components/script-system/ScriptCreateDialog.tsx src/components/script-system/ScriptCreateDialog.test.tsx src/lib/script-system/scriptCreation.ts src/lib/script-system/scriptCreationTemplates.ts src/lib/server/scriptWorkspaceCreationService.ts src/lib/server/scriptWorkspaceCreationService.test.ts
Result: exit 0; no findings.
```

## Fix round 2: UTF-8 template size enforcement

### Root-cause analysis

The shared catalog guard compared `template.sourceText.length` with the 10 MiB limit. JavaScript string length counts UTF-16 code units, not encoded bytes, while the existing file-import contract uses `File.size` and therefore enforces bytes. A multibyte source could consequently remain below 10,485,760 code units while exceeding 10,485,760 UTF-8 bytes.

The focused fixture makes the unit mismatch observable without relying on the production size helper: an exact-limit source (`3,495,253` U+754C characters plus one ASCII byte) and an over-limit source (`3,495,254` U+754C characters) both contain `3,495,254` JavaScript code units, but encode to 10,485,760 and 10,485,762 UTF-8 bytes. `TextEncoder` is already used by shared client/server modules in this repository and is available in both Next server and supported browser runtimes, so the catalog resolver now compares `encode(source).byteLength` while retaining the existing strict-greater-than boundary.

### Strict TDD command record

```text
npm run test:unit -- --runInBand src/lib/script-system/scriptCreationTemplates.test.ts
RED result: exit 1; 1 suite failed, 1 test failed. The 10,485,762-byte multibyte source did not throw because its code-unit length was below the limit.

npm run test:unit -- --runInBand src/lib/script-system/scriptCreationTemplates.test.ts
GREEN result: exit 0; 1 suite passed, 1 test passed. The exact 10 MiB source was accepted and the over-limit multibyte source was rejected.
```

### Fix-round verification

```text
npm run test:unit -- --runInBand src/lib/script-system/scriptCreationTemplates.test.ts src/lib/script-system/scriptCreation.test.ts src/lib/server/scriptWorkspaceCreationService.test.ts
Result: exit 0; 3 suites passed, 15 tests passed.

npm run test:unit -- --runInBand --runTestsByPath 'src/app/api/script-workspace/[projectId]/create/route.test.ts'
Result: exit 0; 1 suite passed, 12 tests passed.

npm run typecheck
Result: exit 0.

npm run typecheck:api
Result: exit 0.

npx eslint src/lib/script-system/scriptCreationTemplates.ts src/lib/script-system/scriptCreationTemplates.test.ts
Result: exit 0; no findings.
```
