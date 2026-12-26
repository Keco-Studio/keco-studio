# Unified Script workspace acceptance

The canonical saved-Script URL is:

```text
/script-system/:projectId/script/:libraryId?view=dialogue
```

The `view` query accepts exactly three production workspaces: `dialogue`, `flow`,
and `board`. Their visible labels are **Dialogue**, **Flow Chart**, and
**Storyboard**. The saved Script, production branch graph, and persisted
Storyboard remain the sources of truth; the static demo is only a visual and
interaction reference.

Entering **Storyboard** immediately displays the workspace layout while its saved
data loads or its first board is created in the background. There is no centered
Loading/Creating Storyboard interstitial. View tabs remain usable; editing is
available only after the saved board and current user resolve. Failures retain
the explicit retry action without creating a temporary editable board.

## Creation and editing contract

`New Script` exposes four modes in one dialog:

- **Blank** creates an empty persisted Script.
- **Template** resolves a server-owned template through the production converter.
- **Agent** sends the prompt through the same production converter.
- **Import** converts a selected document, `.txt`/`.md` file, or pasted source.

A failed conversion leaves the selected or pasted source and Script name in the
open dialog so the user can retry. Dialogue supports dialogue, narration, choice,
and scene insertion. Flow Chart continues to use the production nested
branch/merge graph and persistence APIs.

### Dialogue row interactions

- Hovering or keyboard-focusing a dialogue row reveals its drag handle, action /
  expression button, more-actions menu, and centered insert-below button. Touch
  layouts keep these controls visible.
- The avatar changes the row's speaker; character profiles remain available
  from the cast strip and the row menu. The row menu also preserves speaker-side
  positioning, move up/down, narration conversion, and deletion.
- Action presets, custom actions, and action removal save through the existing
  dialogue mutation path without replacing the line's text.
- Explicit inline speaker cues such as `Rain（Laughs）：Hello` import as a named Type 3
  action followed by a Type 1/2 speech row containing only `Hello`. The action keeps
  the original branch entry label; choices and commands remain on the speech row,
  so nested targets and independent endings do not change. Parentheses inside
  dialogue and standalone narration are preserved rather than guessed as cues.
- Imported speaker cues folded into speech Content (for example `Smiles\nHello`)
  are reconciled against the uniquely matching source cue before saving. The
  atomic write separates expression from dialogue in linked Script/Table rows,
  preserves choice fields, and returns the canonical edit for undo/redo. Ambiguous
  source or mirrored-row matches still fail without changing the document.
- Insert-below chooses dialogue, narration, choice, or scene and edits the new
  content in a normal row immediately after the selected row, not in a floating
  form or the footer. Enter or leaving the row saves; Escape cancels. Failed
  saves retain the inline draft.
- Branch insertion starts with two compact option cards (Option A / Option B),
  each with vertically stacked option text and an optional destination scene
  label. Cards wrap instead of stretching across the row; add/remove controls
  remain inline. Existing options use the same directly editable two-line layout.
  Enter or leaving an existing card saves; Escape cancels edits. New branch drafts
  save on Enter or leaving the row, persisting all options together in one
  fingerprint-checked flow request; failures keep the
  complete draft. An empty destination ends the conversation.
- The footer's add-block menu also immediately opens a focused local row at the
  conversation end instead of merely changing the footer input mode. Empty
  drafts are local and cancel with Escape; populated drafts save through the
  production insert API and remain available after failures. Opening a row does
  not discard text already typed in the footer.
- Enter at the end of an existing line continues in a new dialogue row directly
  below it. The next speaker follows the last different speaker in the preceding
  dialogue, falling back to another cast member; explicit footer selections are
  respected until submission. Selecting Narrator writes narration, not a
  character named Narrator. Backspace in an empty footer returns to editing the
  last editable row without deleting it.
- The footer menu has the same four icon-labelled block types as insert-below,
  supports arrow-key navigation, dismisses on outside click, and restores trigger
  focus when dismissed with Escape. If an insertion is saving, the requested
  menu waits for that save; Escape, outside interaction, or toggling again cancels
  the pending opening without stealing focus after the save finishes.
- Flushing both an inline insertion and footer text writes each once, in that
  order. Sequential appends use the last successful source anchor until the
  conversation snapshot refreshes, rather than inserting the second line before
  the newly saved first line. Rapid repeated submission is deduplicated.
- The centered insert button is 22 px. Its compact 160 px icon menu sits 6 px
  from the button, flips above it when necessary, and stays inside the viewport.
  More-actions and action/expression popovers use the same anchored positioning.
- Pointer/keyboard drag ordering uses the existing persisted reorder command;
  menu movement remains available as an alternative.
- Pending row edits are saved before structural operations or view changes.
  Failed saves keep their draft and block the follow-up operation. Source
  refreshes and undo/redo replace previously saved local presentation values.

Opening **Storyboard** for a saved Script creates its linked board once when none
exists. Re-entering the view reuses the newest linked Storyboard, including when
historical duplicates already exist; it does not delete older files. Later Script
edits never overwrite the board automatically. The user must choose **Update from
Script**, review the diff, and confirm **Update Storyboard**.

### Character portraits

- The Add character modal offers PNG/JPEG/WebP upload (up to 10 MiB), appearance
  notes, an explicit **Generate portrait** action, and an enabled-by-default
  **Generate portrait automatically** checkbox. Uploading takes precedence over
  generation; the checkbox can be cleared to create only a preset avatar.
- **Generate portrait** saves and adds the character. AI generation uses the
  existing project-credit-backed PixelLab service; opening the dialog alone
  never starts a paid request. Failed creation keeps the dialog and draft open.
- Each existing cast character has an **Edit profile** control with upload and
  generate/regenerate actions. Its editor opens as a body-level modal outside
  the horizontally scrolling cast strip so the panel is not clipped. Escape,
  Cancel, and backdrop clicks close it; keyboard focus returns to the pencil.
  In the Dialogue cast editor, upload and generation save the current Name and
  Appearance draft before requesting a portrait; a separate Save profile click
  is not required, including for speakers without a stored profile yet.
  Saved portraits appear in the cast strip,
  dialogue rows, and Storyboard rehearsal (when no board-specific image exists).
- Portraits are registered as character assets in Art Resource with the existing
  storage quota checks. Replacements remain available there; failed replacements
  preserve the previously linked image. Image reads use authenticated,
  project-scoped routes rather than public storage URLs.
- Apply `20261225140000_script_character_portraits.sql` after the Script profile
  migration before deploying the portrait UI/API. Only owners, admins, and
  editors can upload or generate; viewers can read portraits but cannot mutate.
  A missing Script character table or column returns HTTP 503 with code
  `SCRIPT_CHARACTER_SCHEMA_NOT_READY` and an actionable migration message,
  rather than a generic character-save failure.
- Local AI portraits also require the Edge Function runtime. Keep
  `supabase functions serve --env-file supabase/functions/.env` running against
  the same local stack as the app. The ignored function environment must contain
  `PIXELLAB_API_TOKEN` and a `KECO_SERVICE_ROLE_KEY` matching the service credential
  forwarded by the local gateway. For opaque `sb_secret_` app keys, this is the
  gateway's corresponding legacy service-role JWT, not the opaque key. Never
  commit or log either value. Function availability, provider token,
  provider credits, and rate-limit failures return distinct safe error codes and
  actionable messages; a failed generation never replaces the linked portrait.

- Generated portraits request full-color pixel art with visible face, hair, and
  clothing details. An authored appearance takes priority over placeholder
  avatar gender and colors; presets are only a fallback for an empty appearance.
  Previously generated images remain unchanged until the user regenerates or
  uploads a replacement.

## Browser acceptance

The targeted Playwright coverage verifies:

1. Script creation through the production dialog and converter.
2. Dialogue/narration/choice/scene insertion and persisted nested Flow output.
3. First-entry Storyboard creation exactly once, portrait upload, rehearsal,
   autosave, reload, and explicit Script updates.
4. Keyboard view switching, menu/line interaction, Flow-node focus, reduced
   motion, and a 390 px Storyboard drawer and horizontally scrolling shot strip.
5. Failed-creation source preservation, autosave conflicts, browser recovery
   drafts, legacy redirects, and missing-source recovery guidance.
6. Footer add-block opens each of the four blank row types with focus on desktop
   and 390 px layouts, cancellation writes no rows, and completed dialogue
   survives a reload (`script-footer-insertion.spec.ts`).
7. Explicit-expression import and legacy folded-expression editing persist
   across reload and undo/redo without changing choice fields
   (`script-expression-save.spec.ts`).

Run the focused verification from the repository root:

```bash
npm run test:unit -- --runInBand tests/unit/script-system src/components/script-system src/components/storyboard-system tests/unit/api/script-flow-editing.test.ts tests/unit/api/storyboards-route.test.ts tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-import-route.test.ts tests/unit/api/storyboard-export-route.test.ts tests/unit/database/script-flow-regeneration.behavior.test.ts tests/unit/database/script-flow-editing.behavior.test.ts tests/unit/database/storyboards.behavior.test.ts
npm run typecheck
npm run typecheck:api
npm run lint
npx playwright test tests/e2e/specs/script-demo-workspace.spec.ts tests/e2e/specs/keco-script-workspace.spec.ts tests/e2e/specs/script-flow-editing.spec.ts tests/e2e/specs/storyboard-system.spec.ts --workers=1
npm run build
```

The Playwright suite requires the configured local Supabase stack, current
migrations, a service-role fixture client, and a launchable Chromium runtime.
Unit/type/lint/build results do not substitute for browser acceptance when those
dependencies are unavailable; the task report records any exact environmental
blocker and the commands that were still run.
