# Script and Storyboard Demo Workspace Design

**Date:** 2026-12-24
**Status:** Approved for implementation
**Reference UI:** `/home/ltt/project/ryanwei0815.github.io/keco/index.html`

## Objective

Rebuild the production Script and Storyboard user interfaces around the
interaction model demonstrated by the static Keco demo. Script becomes the
single product workspace and contains three views:

1. Dialogue
2. Flow Chart
3. Storyboard

The change is a presentation and orchestration refactor. Production Script
conversion, branch generation, flow persistence, Storyboard persistence, AI
generation, validation, preview, export, and concurrency behavior remain the
source of truth. The demo's in-memory parsers and simplified branch algorithms
must not enter production.

## Product decisions

- Remove Storyboard as a separate item in the main Design navigation.
- Present Storyboard inside each saved Script.
- Keep one active Storyboard per Script in the initial UI.
- If historical data contains several Storyboards for one Script, open the most
  recently updated one. Do not delete, merge, or migrate the others.
- When the Storyboard view is opened for a Script that has none, automatically
  create one through the existing persisted Script import path.
- Preserve the current explicit **Update from Script** behavior after creation.
  Later Script edits must not silently overwrite staged Storyboard work.
- Keep existing Storyboard features that are absent from the demo, including
  character profiles and art generation, AI shot generation, templates,
  preview, and export.
- Put character profiles, portrait selection, upload, and generation behind the
  shared character/avatar picker.
- Use the demo's creation flow and interactions for new Scripts while routing
  every persisted operation through production services.

## Non-goals

- Replacing production branch generation with the demo's `txScript`,
  `scNodes`, or other local parsing functions.
- Changing the Storyboard schema, database tables, storage layout, RLS, or
  revision protocol.
- Automatically reconciling an existing Storyboard whenever Script changes.
- Displaying Dialogue and Flow Chart at the same time. The first release uses
  the demo's separate views.
- Deleting extra historical Storyboards associated with one Script.
- Reproducing demo-only sample content or browser-local persistence.

## Workspace architecture

The canonical Script route remains:

`/script-system/:projectId/script/:libraryId`

The selected view is represented as `dialogue`, `flow`, or `board`. It may be
stored in a query parameter so refreshes, redirects, and deep links preserve the
view without introducing a second product route.

The current `ScriptSplitView` becomes a single Script workspace shell. The
shell owns the shared title toolbar, the three-view segmented control, view
selection, and the active Storyboard lookup. Each view is otherwise isolated:

- Dialogue owns conversation rendering and calls the existing dialogue editor
  controller.
- Flow Chart owns the full-canvas graph surface and calls the existing graph
  and flow-editing controllers.
- Storyboard owns staging and playback rendering and calls the existing
  Storyboard controller and APIs.

Switching views flushes pending edits before rendering the next view. It does
not convert or copy the Script into a second client-side representation.

## Production logic that remains authoritative

The implementation must retain and reuse:

- Script workspace membership and permission checks.
- Script library, schema, asset-row, source-document, and source-token queries.
- `useScriptDialogueEditor` and its mutation, ordering, undo, redo, and source
  synchronization behavior.
- `buildPersistedPlotGraph`, `displayScriptFlowGraph`, graph reconciliation,
  graph title generation, and `flow-editing/*`.
- Document-derived Script import, validation, audit, retry, and persistence.
- Storyboard schemas, services, APIs, source reconciliation, generation,
  templates, draft recovery, compare-and-swap revisions, preview, and export.

The reference demo supplies interaction and visual behavior only. Its HTML
string storage, local cast store, local undo stack, and simplified flow builder
are not production dependencies.

## Script creation

The Script sidebar's create action opens a demo-style creation dialog with the
same four entry points:

- **Blank**: create an editable production Script with a valid backing source.
- **Template**: select a Script template and create it through the production
  persistence path.
- **AI description**: enter a story request and send it through the current
  validated Script generation pipeline.
- **Import**: select a Library document, paste text, or choose a supported text
  file and send the exact source through the current import pipeline.

The dialog matches the demo's naming, selection, text input, file selection,
source preview, validation summary, disabled-state, and completion behavior.
Creating a Script navigates directly to its Dialogue view.

For generated and imported content, the production converter decides scenes,
dialogue rows, branch declarations, merge nodes, and validation results. The UI
must not pre-parse branch topology with demo regular expressions.

## Dialogue view

The Dialogue view follows the demo conversation editor:

- A character strip shows the Script cast, portraits, and an add-character
  action.
- Undo and redo controls remain visible and keyboard shortcuts remain active.
- Dialogue appears as editable conversation bubbles with portrait, speaker,
  action or expression, and dialogue text.
- Consecutive lines from the same speaker use the demo's compact grouping.
- Narration, choice groups, and scene headings use distinct row treatments.
- The bottom composer shows the next speaker, accepts a line, and supports
  `@` to change speaker.
- The add menu inserts dialogue, narration, a choice group, or a scene.
- Row menus change speaker, convert dialogue and narration, move, insert, or
  delete.
- Enter creates or splits the next line, Backspace removes an empty row, arrow
  navigation moves between editable rows, and drag handles reorder rows.
- Choice rows edit option labels and outcomes and allow option insertion and
  removal.

Every action delegates to production mutations. Temporary UI drafts may make
typing responsive, but successful writes, rollback, undo boundaries, and flow
reconciliation remain controlled by existing services.

## Shared character and avatar picker

Dialogue and Storyboard use one picker so a character has a consistent identity
in both views. The picker provides:

- Current Script and Storyboard characters.
- Speaker selection and left/right staging where applicable.
- New-character creation.
- Character profile editing.
- Existing portrait selection.
- Portrait upload.
- Existing character portrait generation.

The compact picker matches the demo's avatar menu. Detailed profile and art
actions open an attached popover, drawer, or modal rather than introducing a
separate primary tab. Existing generated media references and storage-accounting
rules remain unchanged.

## Flow Chart view

The Flow Chart view uses the demo's full-canvas presentation:

- Scene, story, choice, result, merge, start, and end nodes use compact cards.
- Connections, choice labels, missing-result warnings, selection, zoom, and fit
  controls are available on the canvas.
- Selecting a dialogue-related node can return to and focus the corresponding
  Dialogue row.
- Editing branch outcomes uses the existing production editing path.
- Switching from Dialogue shows the latest successfully persisted graph.

The graph model, stable row identities, node reconciliation, nested branches,
merge behavior, generated titles, and Script writeback do not change.

## Storyboard view

The Storyboard view follows the demo's staging layout:

- A central stage renders the current shot and dialogue overlay.
- Previous, play or pause, and next controls sit below the stage.
- A horizontal shot strip shows scene boundaries, thumbnails, and the selected
  shot.
- A property panel edits the selected shot.
- Choice shots display playable choices and preserve their production targets.

The property panel includes the demo controls plus existing production fields:

- Character and portrait.
- Character position.
- Dialogue and narration.
- Scene and backdrop.
- Shot duration.
- Camera movement.
- Ordered effects.
- Branch exits and targets.
- Generated or uploaded artwork.

The Storyboard toolbar contains Update from Script, AI direction or shot
generation, templates, full preview, and export. Autosave, local recovery,
revision conflicts, validation, and generation errors keep their current
behavior and are expressed in the new visual language.

## Storyboard creation and selection

On first entry to the Storyboard view:

1. List the project's accessible Storyboards using the current API.
2. Filter by `source_script_library_id` for the active Script.
3. Select the most recently updated match.
4. If there is no match, call the current Storyboard creation/import endpoint
   with the active Script library ID.
5. Deduplicate concurrent attempts so navigation, React remounts, or retries do
   not create two Storyboards.
6. Render the new Storyboard only after the server returns a validated persisted
   document.

Creation failure shows a retryable in-view error and leaves the Script views
usable. It never falls back to a browser-only demo board.

## Navigation migration

- Remove the Storyboard item from `LeftNav` and stop mounting
  `StoryboardSidebar` as a product sidebar.
- `/storyboard-system/:projectId/:storyboardId` resolves the Storyboard, reads
  its source Script library, and redirects to the canonical Script route with
  the Storyboard view selected.
- A Storyboard without an accessible source Script shows an explicit recovery
  message instead of guessing a destination.
- Existing data and API routes remain available; navigation changes do not
  delete files.

## Error handling

- Script creation displays production validation and conversion failures in the
  creation dialog and preserves the user's source text.
- Dialogue mutation failures restore the last persisted row state and identify
  the failed operation.
- Flow errors preserve the last valid graph and keep missing or invalid targets
  visible as diagnostics.
- Storyboard auto-creation failures provide Retry and do not loop.
- Storyboard save conflicts keep the local recovery draft and require the
  existing reload or restore decision.
- Generation failure keeps the last valid portrait, shot, or artwork.
- View switches and redirects must not discard pending edits.

## Accessibility and responsive behavior

- The segmented control, menus, rows, graph nodes, shot strip, and avatar picker
  support keyboard navigation and visible focus.
- Composer shortcuts do not capture IME composition events.
- Drag operations have menu or keyboard alternatives.
- The Storyboard stage and graph expose meaningful accessible labels instead of
  relying on canvas content alone.
- On narrow screens the property panel becomes a drawer, the shot strip remains
  horizontally scrollable, and conversation rows keep usable edit targets.
- Motion respects `prefers-reduced-motion`.

## Testing strategy

### Regression protection

- Keep existing Script conversion, nested-branch, merge, graph persistence,
  flow editing, and Script writeback suites passing without changed expected
  topology.
- Keep existing Storyboard schema, reconciliation, generation, save, preview,
  and export suites passing.
- Add a static boundary test proving production UI does not import or reproduce
  the demo's `txScript` or `scNodes` algorithms.

### Component behavior

- Cover Dialogue insertion, editing, scene and narration rows, choice editing,
  speaker changes, drag reorder, keyboard navigation, undo, and redo.
- Cover character picker selection, profile editing, portrait upload, and
  portrait generation entry points.
- Cover Flow Chart selection, zoom, fit, dialogue focus, result editing, and
  fresh graph display after Dialogue saves.
- Cover Storyboard stage playback, shot selection, property editing, branches,
  templates, generation, preview, and export entry points.

### Integration and end-to-end

- Cover all four Script creation modes while asserting the production converter
  or persistence path receives the request.
- Cover automatic Storyboard creation exactly once and reuse on later visits.
- Cover selection of the most recently updated Storyboard when historical
  duplicates exist without deleting other files.
- Cover explicit Update from Script and verify ordinary Script edits do not
  silently overwrite Storyboard fields.
- Cover old Storyboard route redirects and inaccessible-source recovery.
- Cover autosave failure, revision conflict, draft recovery, permission denial,
  responsive layouts, and keyboard-only operation.

## Delivery order

1. Lock branch and Storyboard regression boundaries with tests.
2. Add the Script workspace shell and three-view navigation.
3. Implement the demo-style Dialogue view on existing mutations.
4. Implement the demo-style full-canvas Flow Chart view.
5. Add Storyboard lookup and idempotent automatic creation.
6. Implement the embedded demo-style Storyboard view.
7. Add the shared character and avatar picker.
8. Add the demo-style Script creation dialog.
9. Remove standalone Storyboard navigation and add legacy redirects.
10. Run focused, integration, end-to-end, visual, type, and lint verification.
