# Task 6 report: shared Storyboard controller and character picker

## Outcome

- Extracted the standalone Storyboard state machine into `useStoryboardEditorController`.
- Preserved the existing PATCH, generation, import preview/apply, export, 409 conflict, recovery-draft, preview, history, and 700 ms autosave behavior.
- Added `ScriptCharacterPicker` with compact popover selection, keyboard navigation, optional Narrator, character creation/editing, authenticated reference images, portrait generation states, and an attached profile/upload panel.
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
- There is no authenticated direct Storyboard reference-upload route. The attached panel therefore uses the authoritative `character-reference` generation action; no browser `File` or image bytes enter a character profile.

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
