# Task 6 report: shared Storyboard controller and character picker

## Outcome

- Extracted the standalone Storyboard state machine into `useStoryboardEditorController`.
- Preserved the existing PATCH, generation, import preview/apply, export, 409 conflict, recovery-draft, preview, history, and 700 ms autosave behavior.
- Added `ScriptCharacterPicker` with compact popover selection, keyboard navigation, optional Narrator, character creation/editing, authenticated reference images, portrait generation/upload states, and an attached profile/upload panel.
- Refactored `StoryboardEditor` and `CharactersTab` to consume the shared modules while preserving the standalone editor interactions.
- Kept character image bytes out of Script rows and made no Storyboard schema changes.

## TDD evidence

The two new test files first failed because the controller and picker modules did not exist. After implementation, the focused and regression run passed:

```text
npx jest --runInBand \
  src/components/storyboard-system/useStoryboardEditorController.test.tsx \
  src/components/script-system/ScriptCharacterPicker.test.tsx \
  src/components/storyboard-system/StoryboardEditor.test.tsx \
  tests/unit/api/storyboard-generation-route.test.ts \
  tests/unit/api/storyboard-import-route.test.ts \
  tests/unit/api/storyboard-export-route.test.ts

Test Suites: 6 passed, 6 total
Tests:       34 passed, 34 total
```

The plan's `npm test` form was unavailable because this package has no `test` script; `npx jest` is the configured equivalent.

## Static verification

```text
npm run typecheck
npm run lint
git diff --check
```

All completed with exit code 0.

## Contract notes

- Autosave still sends `{ revision, content }` after 700 ms.
- Generation still appends the current revision to the existing action body.
- Import preview still sends `{ mode: 'preview', scriptLibraryId }`.
- Import apply still sends `mode`, `scriptLibraryId`, `expectedRevision`, and `expectedFingerprint`.
- Character media still resolves through `/api/storyboards/:id/export?characterId=...&revision=...`.
- The authenticated direct Storyboard reference-upload route accepts multipart portrait files and the current revision; no browser `File`, image bytes, or base64 data enter a character profile row.

## Review correction round 1

- Replaced Dialogue's bespoke cast strip and composer speaker popover with selection-only instances of `ScriptCharacterPicker`; the existing `onOpenCharacter` profile callback still receives the selected production `ScriptDialogueCharacter`.
- Reworked picker keyboard handling to one roving-tabindex model. Each option handles its own Arrow/Home/End/Enter/Space events, so Enter always selects the option that owns focus.
- Removed the disabled upload placeholder. The attached Storyboard profile panel now exposes only the production generation action and consumes the persisted asset reference returned by the Storyboard API.
- Added integration coverage proving the attached action sends `character-reference`, renders the authenticated returned asset, and stores only its reference metadata in the recovery draft.

Combined Task 4 and Task 6 verification:

```text
Test Suites: 2 skipped, 11 passed, 11 of 13 total
Tests:       8 skipped, 109 passed, 117 total
```

The skipped tests are the existing environment-gated database behavior suites; all runnable suites passed.

## Review correction round 2: authenticated portrait upload

- Added `POST /api/storyboards/:storyboardId/characters/:characterId/reference` with authentication, UUID/character/revision validation, editor-role enforcement, and sanitized 400/403/404/409/413/502 responses.
- Added actual-byte inspection for PNG, JPEG, and WebP portraits, the shared project-asset 10 MiB limit, and the Storyboard schema's 8192 px dimension ceiling.
- Extracted the reserve/upload/finalize/remove sequence into a shared Storyboard asset-storage helper used by both generated artwork and direct portrait uploads.
- Uploads are stored privately in `project-assets`; CAS persistence writes only `{ path, mimeType, width, height }` to `character.reference`.
- A failed upload/finalization releases its reservation and removes any new object. A failed DB/CAS save removes the new object and leaves the old reference/object untouched. The old object is removed only after a successful CAS save.
- Wired the shared picker, `CharactersTab`, and `useStoryboardEditorController` to multipart upload with revision adoption, history replacement, recovery-draft persistence, busy state, and preserved-file error messaging.

Red evidence was captured before implementation: the backend suites failed because the route/service modules did not exist, and the UI suites failed because the upload callback and controller method did not exist.

Focused backend/UI green run:

```text
Test Suites: 6 passed, 6 total
Tests:       31 passed, 31 total
```

Task 6 and Storyboard API regression run:

```text
Test Suites: 26 passed, 26 total
Tests:       110 passed, 110 total
```

Fresh static verification:

```text
npm run typecheck
npm run lint
git diff --check
```

All completed with exit code 0. A broader name-based diagnostic also selected the unrelated `storyboard-separation.test.ts`; its two assertions fail against `HEAD` because the baseline does not contain `ScriptStoryboardView.tsx`. The three baseline files involved are unchanged by Task 6.

## Review correction round 3: accounted cleanup and upload serialization

- Replaced best-effort portrait deletion with service-role physical removal followed by the exact `service_settle_project_storage_file_deletion` accounting RPC. Returned storage and settlement errors are now inspected and surfaced.
- Kept finalization/CAS failures primary when rollback cleanup also fails, with explicit server logging for the secondary cleanup risk.
- Awaited old-reference cleanup after successful CAS. If that cleanup fails, the upload route returns the committed Storyboard with a retry warning instead of falsely reporting that the previous portrait was preserved or deleting the newly committed portrait.
- Applied the same committed-versus-rollback boundary to generated Storyboard artwork so an old-file cleanup failure cannot remove the new committed file.
- Serialized autosave and portrait upload mutations. Upload first flushes dirty content and adopts its revision, then merges only the returned character reference into the latest local history.
- Rebased the reference across undo/redo history rather than replacing local history. Edits made during an in-flight upload remain dirty and are autosaved afterward with the new reference.
- Added a synchronous latest-content handoff for the case where the 700 ms autosave fires while upload is still in flight; the queued save cannot overwrite the newly committed reference with a pre-merge snapshot.

RED evidence was captured before implementation for returned storage errors, service-role accounting settlement, rollback cleanup masking, committed cleanup semantics, dirty-content flush, and in-flight edit preservation. The final review tightened two additional regressions and observed both fail before their fixes:

```text
useStoryboardEditorController: queued autosave body omitted the uploaded reference
storyboardGeneration: committed replacement rejected with "settlement unavailable"
```

Focused upload/controller/storage green run:

```text
Test Suites: 6 passed, 6 total
Tests:       38 passed, 38 total
```

Task 6 regression run:

```text
Test Suites: 28 passed, 28 total
Tests:       125 passed, 125 total
```

Fresh static verification:

```text
npm run typecheck  # exit 0
npm run lint       # exit 0; 0 errors, 463 existing repository warnings
git diff --check   # exit 0
```
