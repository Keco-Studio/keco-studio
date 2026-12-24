# Dialogue rendering fix report

## Scope

This fix changes only the Script Dialogue presentation and the shared character picker presentation. It does not change the production conversation model, editor calls, branch generation, parsing, graph persistence, API payloads, or Storyboard schema.

Reference comparison:

- Desired hierarchy: `/mnt/c/Users/Administrator/Pictures/Screenshots/屏幕截图 2026-12-25 062739.png`
- Broken rendering: `/mnt/c/Users/Administrator/Pictures/Screenshots/屏幕截图 2026-12-25 062826.png`
- Language differences were intentionally ignored.

## Root cause

The conversation data was present, but default display rows were implemented with raw native controls whose selectors did not match the presentation CSS:

- Dialogue and narration display text used bare `<button>` elements while the intended typography targeted `.bubble p` and `.narrationCard p`. Global form styles therefore rendered the rows as visible browser controls.
- Every dialogue row permanently rendered a native speaker `<select>`, exposing editor chrome in display mode.
- The header rendered one picker trigger rather than the complete cast strip.
- Avatar fallbacks were single letters, choices were stacked in an editor panel, scenes were boxed editor cards, and narration retained an editor heading.

The defect was presentation-state composition, not missing data or production projection logic.

## RED evidence

Tests were added before production changes for these observable behaviors:

- Existing scene/dialogue/narration rows render semantic text with no row textbox or combobox by default.
- Pointer and Enter/Space activation enter inline edit mode.
- Existing-row speaker selection appears only after explicit activation.
- Every cast character is visible as a pill with a code-native pixel avatar.
- Scene, narration, and choice hierarchy matches the demo presentation.
- Choice and existing mutation calls remain live.
- The bottom composer picker opens upward instead of below the viewport.

Commands and results:

```text
npm run test:unit -- src/components/script-system/ScriptDialogueView.test.tsx
FAIL — 7 failed, 15 passed. Failures matched the missing divider/display paragraphs/cast pills/activated speaker picker/choice card contract.

npm run test:unit -- src/components/script-system/ScriptCharacterPicker.test.tsx --runInBand
FAIL — 1 failed, 7 passed. The shared picker did not render the cast strip.

npm run test:unit -- src/components/script-system/ScriptDialogueView.test.tsx --runInBand -t "opens the speaker picker only"
FAIL — the composer picker had no upward placement contract.
```

## GREEN implementation

- Added a `strip` variant to `ScriptCharacterPicker`; the existing trigger/listbox/profile contract remains the default for Storyboard and composer consumers.
- Added a deterministic, code-native pixel avatar used by the shared picker and Dialogue rows. No image asset or demo algorithm was imported.
- Replaced default row chrome with reset semantic display buttons containing headings/paragraphs; textareas appear only after explicit activation.
- Replaced the permanent speaker select with a name button and an activated select that closes after selection/Escape/blur.
- Restyled Dialogue as a centered white conversation: compact avatar/name/bubble rows, plain centered narration, divider scenes, responsive horizontal choice cards, and a single-line rounded composer.
- Kept stable-row focus/flash, save/split/delete/move/convert/change-speaker, choice add/edit/remove, undo/redo, IME handling, keyboard navigation, insertion anchoring, and draft flushing on their existing production editor calls.
- Added top placement for the bottom composer picker so its list remains visible.
- Added 390px-oriented responsive rules, visible focus behavior, and retained reduced-motion handling.

## Files

- `src/components/script-system/ScriptDialogueView.tsx`
- `src/components/script-system/ScriptDialogueView.module.css`
- `src/components/script-system/ScriptDialogueView.test.tsx`
- `src/components/script-system/ScriptCharacterPicker.tsx`
- `src/components/script-system/ScriptCharacterPicker.module.css`
- `src/components/script-system/ScriptCharacterPicker.test.tsx`

## Verification

```text
npm run test:unit -- src/components/script-system/ScriptDialogueView.test.tsx src/components/script-system/ScriptCharacterPicker.test.tsx --runInBand
PASS — 2 suites, 30 tests.

npm run test:unit -- src/components/script-system/ScriptSplitView.test.tsx --runInBand -t "renders only the entry plot rows|projects content-bearing scene rows|shows filled choices"
PASS — 3 relevant integration tests, 19 skipped by filter.

npm run typecheck
PASS.

npx eslint src/components/script-system/ScriptDialogueView.tsx src/components/script-system/ScriptDialogueView.test.tsx src/components/script-system/ScriptCharacterPicker.tsx src/components/script-system/ScriptCharacterPicker.test.tsx
PASS with no output.
```

The unfiltered `ScriptSplitView.test.tsx` run currently has one unrelated Flow Chart assertion failure: a concurrent branch-tree test expects the demo card/status/zoom markup to be absent while the current Flow implementation renders it. Dialogue's three relevant ScriptSplitView projection tests pass, and none of the Dialogue/picker files alter Flow.

## Screenshot self-review

Against the desired reference, the resulting DOM/CSS now has the same major visual hierarchy: horizontal avatar/name cast pills, white centered conversation canvas, plain narration, left-aligned avatar/name/bubble dialogue, responsive choice cards with destination subtitles and inline add, centered divider scenes, and a rounded bottom composer. The broken reference's exposed narration box, permanent speaker select, boxed scene editor, gray choice editor panel, and single cast dropdown are removed from default display mode.

The avatars are deliberately code-native approximations rather than copied demo assets. This keeps the shared picker usable without introducing demo storage or generation logic.

## Add Character modal follow-up boundary

The later request for a demo-style Add Character modal cannot be safely completed on the current Dialogue surface because no production persistence operation exists for a cast-only character:

- `ScriptDialogueView` receives a read-only `characters` projection, the conversation editor, and an optional `onOpenCharacter`; it receives no create/list-library mutation.
- `ScriptSplitView` supplies `dialogueEditor.characters`, which is derived by `listScriptDialogueCharacters(rows, fields)` exclusively from speakers already present in Script rows.
- The production Script page does not currently supply even `onOpenCharacter`.
- `ScriptCharacterPicker.onChangeProfile` persists only when a parent owns a character collection. It is wired for Storyboard content, not Script Dialogue, and must not be used to create a browser-local Script cast.

The missing production-owned interface is a project/library character query plus an authorized mutation such as:

```ts
addCharacterToScript(input: {
  sourceCharacterId?: string;
  name: string;
  appearancePreset: string;
  hairColor: string;
  clothingColor: string;
  staging: 'auto' | 'left' | 'right';
}): Promise<ScriptDialogueCharacter>
```

Its persisted result must be reflected in the Script rows/cast query. If product instead intends a zero-dialogue Script row to own cast membership, that storage contract and RPC must be defined explicitly; the current editor only inserts content-bearing conversation rows. The modal, production Library tab, focus trap, and create workflow therefore require a dedicated controller-backed task. This fix intentionally leaves the header `+` opening the shared existing-character picker and does not fabricate local persistence.
