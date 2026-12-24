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
- The optional picker upload callback passes a browser `File` directly to its consumer and never serializes bytes into a character profile.
