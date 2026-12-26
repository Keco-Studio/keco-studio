# Script and Storyboard Demo Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the production Script and Storyboard presentation with the reference demo's creation, dialogue, flow, and staging experience while preserving all production persistence, branch generation, synchronization, validation, and media behavior.

**Architecture:** Keep the canonical Script route and introduce a three-view workspace shell (`dialogue`, `flow`, `board`). New demo-style view components consume adapters around the existing Script dialogue editor, persisted flow graph, and Storyboard controller; the demo's browser-local parsers never enter production. Storyboard lookup and creation are keyed by the active Script library, while legacy Storyboard routes redirect into the Script workspace.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript 5.9, CSS Modules, TanStack Query, Supabase, Zod, Jest/Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-script-storyboard-demo-workspace-design.md`

## Global Constraints

- The reference demo at `/home/ltt/project/ryanwei0815.github.io/keco/index.html` is a UI and interaction reference only.
- Do not import, copy, or reimplement the demo's `txScript`, `scNodes`, HTML-string storage, local cast store, or local undo stack.
- Keep production Script conversion, nested-branch generation, merge behavior, graph persistence, Storyboard persistence, validation, preview, export, RLS, and revision semantics authoritative.
- Do not change the Storyboard schema or database tables.
- Keep Dialogue, Flow Chart, and Storyboard as separate views; do not restore simultaneous Dialogue and Flow rendering.
- Show one active Storyboard per Script. Reuse the most recently updated matching Storyboard and never delete older matches.
- Automatically create a Storyboard only when the Storyboard view is first opened and no matching persisted Storyboard exists.
- Later Script edits require the existing explicit Update from Script action; never overwrite Storyboard work silently.
- Preserve IME composition, keyboard access, reduced motion, narrow-screen usability, and non-drag alternatives.

---

### Task 1: Lock production branch and Storyboard boundaries

**Files:**
- Modify: `tests/unit/script-system/storyboard-separation.test.ts`
- Create: `tests/unit/script-system/demo-workspace-boundary.test.ts`
- Test: `tests/unit/database/script-flow-regeneration.behavior.test.ts`
- Test: `tests/unit/database/script-flow-editing.behavior.test.ts`
- Test: `tests/unit/database/storyboards.behavior.test.ts`

**Interfaces:**
- Consumes: current production branch, flow, and Storyboard modules.
- Produces: a regression fence that later tasks must keep green.

- [ ] **Step 1: Replace the obsolete separation assertion with the new integration boundary**

```ts
it('embeds Storyboard presentation without importing demo algorithms', () => {
  const shell = read('src/components/script-system/ScriptSplitView.tsx');
  expect(shell).toMatch(/ScriptStoryboardView/);
  expect(shell).not.toMatch(/txScript|scNodes|scParse|D\.docs/);
});

it('keeps production Storyboard services outside Script presentation files', () => {
  const view = read('src/components/script-system/ScriptStoryboardView.tsx');
  expect(view).not.toMatch(/from\(['"]storyboards['"]\)|\.rpc\(/);
  expect(view).toMatch(/useScriptStoryboard/);
});
```

- [ ] **Step 2: Add a repository boundary test for demo-only identifiers**

```ts
const productionFiles = [
  'src/components/script-system/ScriptDialogueView.tsx',
  'src/components/script-system/ScriptFlowView.tsx',
  'src/components/script-system/ScriptStoryboardView.tsx',
  'src/lib/script-system/scriptConversationModel.ts',
];

for (const file of productionFiles) {
  const source = read(file);
  expect(source).not.toMatch(/\b(txScript|scNodes|scHtml|tkParse|sbShots)\b/);
}
```

- [ ] **Step 3: Run the boundary test and verify it fails before the new views exist**

Run: `npm test -- --runInBand tests/unit/script-system/storyboard-separation.test.ts tests/unit/script-system/demo-workspace-boundary.test.ts`

Expected: FAIL because the Script workspace does not yet embed `ScriptStoryboardView` and the referenced presentation files do not exist.

- [ ] **Step 4: Record the untouched production behavior baseline**

Run: `npm test -- --runInBand tests/unit/database/script-flow-regeneration.behavior.test.ts tests/unit/database/script-flow-editing.behavior.test.ts tests/unit/database/storyboards.behavior.test.ts tests/unit/script-system/build-script-flow-graph.test.ts`

Expected: PASS. Save the command output in the task notes; later tasks use this exact command as the branch-regression gate.

- [ ] **Step 5: Commit the red boundary tests**

```bash
git add tests/unit/script-system/storyboard-separation.test.ts tests/unit/script-system/demo-workspace-boundary.test.ts
git commit -m "test: define Script Storyboard integration boundary"
```

### Task 2: Add canonical workspace-view routing and the three-view shell

**Files:**
- Create: `src/lib/script-system/scriptWorkspaceView.ts`
- Create: `src/lib/script-system/scriptWorkspaceView.test.ts`
- Create: `src/components/script-system/ScriptWorkspaceTabs.tsx`
- Create: `src/components/script-system/ScriptWorkspaceTabs.module.css`
- Modify: `src/components/script-system/ScriptSplitView.tsx`
- Modify: `src/components/script-system/ScriptSplitView.module.css`
- Modify: `src/components/script-system/ScriptSplitView.test.tsx`

**Interfaces:**
- Produces: `ScriptWorkspaceView`, `parseScriptWorkspaceView`, and `scriptWorkspaceHref`.
- Produces: `ScriptWorkspaceTabs({ value, onChange, disabled })`.
- Later tasks mount their views through `ScriptSplitView` using these interfaces.

- [ ] **Step 1: Write failing tests for view parsing and canonical URLs**

```ts
expect(parseScriptWorkspaceView(null)).toBe('dialogue');
expect(parseScriptWorkspaceView('flow')).toBe('flow');
expect(parseScriptWorkspaceView('board')).toBe('board');
expect(parseScriptWorkspaceView('unknown')).toBe('dialogue');
expect(scriptWorkspaceHref({ projectId: 'p', libraryId: 'l', view: 'board' }))
  .toBe('/script-system/p/script/l?view=board');
```

- [ ] **Step 2: Run the pure helper test and verify it fails**

Run: `npm test -- --runInBand src/lib/script-system/scriptWorkspaceView.test.ts`

Expected: FAIL because `scriptWorkspaceView.ts` does not exist.

- [ ] **Step 3: Implement the view contract**

```ts
export type ScriptWorkspaceView = 'dialogue' | 'flow' | 'board';

export function parseScriptWorkspaceView(value: string | null): ScriptWorkspaceView {
  return value === 'flow' || value === 'board' ? value : 'dialogue';
}

export function scriptWorkspaceHref(input: {
  projectId: string;
  libraryId: string;
  view: ScriptWorkspaceView;
}): string {
  const base = `/script-system/${input.projectId}/script/${input.libraryId}`;
  return input.view === 'dialogue' ? base : `${base}?view=${input.view}`;
}
```

- [ ] **Step 4: Build the accessible segmented control**

`ScriptWorkspaceTabs` renders three buttons labelled `Dialogue`, `Flow Chart`, and `Storyboard`, with `aria-pressed`, roving keyboard focus, and the active class. ArrowLeft and ArrowRight move between buttons; Enter or Space calls `onChange`.

```tsx
const VIEWS: Array<[ScriptWorkspaceView, string]> = [
  ['dialogue', 'Dialogue'],
  ['flow', 'Flow Chart'],
  ['board', 'Storyboard'],
];
```

- [ ] **Step 5: Convert `ScriptSplitView` into the shell without changing data controllers**

Read `view` from `useSearchParams`, update it with `router.replace`, and render one surface at a time. Initially reuse `VisualNovelScriptView` for Dialogue and `InlineFlowChart`/`FlowChartPanel` for Flow. Render a labelled Storyboard loading surface until Task 5 supplies the persisted board.

```tsx
<ScriptWorkspaceTabs value={view} onChange={changeView} disabled={dialogueEditor.isBusy} />
{view === 'dialogue' ? dialogueSurface : null}
{view === 'flow' ? flowSurface : null}
{view === 'board' ? <ScriptStoryboardView {...storyboardProps} /> : null}
```

- [ ] **Step 6: Run focused tests**

Run: `npm test -- --runInBand src/lib/script-system/scriptWorkspaceView.test.ts src/components/script-system/ScriptSplitView.test.tsx src/components/script-system/ScriptWorkspaceChrome.test.tsx`

Expected: PASS; server-rendered markup contains all three view labels and no longer contains a permanent two-pane separator.

- [ ] **Step 7: Commit the workspace shell**

```bash
git add src/lib/script-system/scriptWorkspaceView.ts src/lib/script-system/scriptWorkspaceView.test.ts src/components/script-system/ScriptWorkspaceTabs.tsx src/components/script-system/ScriptWorkspaceTabs.module.css src/components/script-system/ScriptSplitView.tsx src/components/script-system/ScriptSplitView.module.css src/components/script-system/ScriptSplitView.test.tsx
git commit -m "feat: add Script workspace views"
```

### Task 3: Project production rows into demo-style conversation items

**Files:**
- Create: `src/lib/script-system/scriptConversationModel.ts`
- Create: `src/lib/script-system/scriptConversationModel.test.ts`
- Modify: `src/lib/script-system/scriptDialogueBlocks.ts`
- Modify: `src/lib/script-system/scriptDialogueBlocks.test.ts`

**Interfaces:**
- Consumes: `AssetRow`, `ScriptColumns`, `FlowRow`, and `ScriptDialogueBlock`.
- Produces: `ScriptConversationItem`, `ScriptChoiceOption`, and `buildScriptConversationItems(rows, columns)`.
- Produces: stable row IDs used by the Dialogue view and focus links from Flow.

- [ ] **Step 1: Write projection tests for all row kinds**

Create fixtures containing scene labels, narration, action plus speech pairs, consecutive dialogue, and `Option0`/`Option0_Next` values. Assert the exact union:

```ts
expect(buildScriptConversationItems(rows, columns)).toEqual([
  { kind: 'scene', id: 'scene-1', title: 'Dock', rowIds: ['scene-1'] },
  { kind: 'dialogue', id: 'speech-1', speaker: 'Mara', action: 'waves', dialogue: 'Hello', rowIds: ['action-1', 'speech-1'] },
  { kind: 'narration', id: 'narration-1', text: 'Rain starts.', rowIds: ['narration-1'] },
  { kind: 'choice', id: 'choice-1', rowIds: ['choice-1'], options: [{ index: 0, text: 'Stay', targetLabel: 'StayPath', commands: '' }] },
]);
```

- [ ] **Step 2: Run the model test and verify it fails**

Run: `npm test -- --runInBand src/lib/script-system/scriptConversationModel.test.ts`

Expected: FAIL because the projection and union types do not exist.

- [ ] **Step 3: Implement the discriminated union and pure projection**

```ts
export type ScriptConversationItem =
  | { kind: 'scene'; id: string; title: string; rowIds: string[] }
  | { kind: 'dialogue'; id: string; speaker: string; action: string; dialogue: string; rowIds: string[]; speechType: '1' | '2' }
  | { kind: 'narration'; id: string; text: string; rowIds: string[] }
  | { kind: 'choice'; id: string; rowIds: string[]; options: ScriptChoiceOption[] };

export type ScriptChoiceOption = {
  index: number;
  text: string;
  targetLabel?: string;
  commands: string;
};
```

Use the existing dialogue-block merger for action/speech rows and `optionIndexes`, `flowText`, and `targetLabel` from `flow-editing/model` for choices. Do not infer branch topology beyond persisted row values.

- [ ] **Step 4: Add focus lookup helpers**

Add `conversationItemForRowId(items, rowId)` and test that every constituent action/speech row resolves to the same visible bubble.

- [ ] **Step 5: Run the model suites**

Run: `npm test -- --runInBand src/lib/script-system/scriptConversationModel.test.ts src/lib/script-system/scriptDialogueBlocks.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit the conversation model**

```bash
git add src/lib/script-system/scriptConversationModel.ts src/lib/script-system/scriptConversationModel.test.ts src/lib/script-system/scriptDialogueBlocks.ts src/lib/script-system/scriptDialogueBlocks.test.ts
git commit -m "feat: project Script rows as conversation items"
```

### Task 4: Implement the demo-style Dialogue view on production mutations

**Files:**
- Create: `src/components/script-system/ScriptDialogueView.tsx`
- Create: `src/components/script-system/ScriptDialogueView.module.css`
- Create: `src/components/script-system/ScriptDialogueView.test.tsx`
- Create: `src/components/script-system/useScriptConversationEditor.ts`
- Create: `src/components/script-system/useScriptConversationEditor.test.tsx`
- Modify: `src/components/script-system/useScriptDialogueEditor.ts`
- Modify: `src/components/script-system/ScriptSplitView.tsx`

**Interfaces:**
- Consumes: `ScriptConversationItem[]`, existing dialogue mutations, and `/api/script-flow/:projectId/:libraryId`.
- Produces: `ScriptDialogueView` and `useScriptConversationEditor` with `insert`, `save`, `remove`, `move`, `changeSpeaker`, `saveChoice`, `undo`, `redo`, and `flush`.
- Later tasks supply portrait actions through an optional `onOpenCharacter` callback.

- [ ] **Step 1: Write interaction tests before the view exists**

Cover composer Enter, IME Enter suppression, `@` speaker menu, add-menu row kinds, direct bubble editing, empty-row Backspace, option insertion/removal, row menu movement, drag alternative buttons, and undo/redo.

```tsx
fireEvent.change(screen.getByLabelText('Write the next line'), { target: { value: 'Meet me at dawn.' } });
fireEvent.keyDown(screen.getByLabelText('Write the next line'), { key: 'Enter' });
await waitFor(() => expect(editor.insert).toHaveBeenCalledWith({ kind: 'dialogue', speaker: 'Mara', text: 'Meet me at dawn.' }));
```

- [ ] **Step 2: Run the new tests and verify they fail**

Run: `npm test -- --runInBand src/components/script-system/ScriptDialogueView.test.tsx src/components/script-system/useScriptConversationEditor.test.tsx`

Expected: FAIL because the view and controller do not exist.

- [ ] **Step 3: Build the controller as an adapter, not a second editor**

Delegate dialogue operations to `useScriptDialogueEditor`. Delegate choice target/text operations to the existing flow endpoint using the latest fingerprint and `FlowEdit`. Flush pending dialogue before a flow write, invalidate `queryKeys.libraryAssets(libraryId)`, and surface a retryable error on 409.

```ts
export type ScriptConversationEditor = {
  busy: boolean;
  canUndo: boolean;
  canRedo: boolean;
  flush(): Promise<boolean>;
  insert(input: ConversationInsert): Promise<boolean>;
  save(itemId: string, values: ConversationDraft): Promise<boolean>;
  saveChoice(rowId: string, option: ScriptChoiceOption): Promise<boolean>;
  remove(itemId: string): Promise<boolean>;
  move(itemId: string, direction: -1 | 1): Promise<boolean>;
  changeSpeaker(itemId: string, speaker: string): Promise<boolean>;
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
};
```

- [ ] **Step 4: Build the Dialogue presentation**

Render the demo structure: cast strip, undo/redo actions, scrollable conversation list, scene/narration/choice treatments, dialogue portrait and bubble rows, inline menus, and the fixed composer. Use buttons for move up/down and insert below so every drag operation has a keyboard alternative.

- [ ] **Step 5: Preserve editing semantics**

Enter commits/splits, Shift+Enter stays within multiline text where allowed, `@` opens the speaker picker only at the beginning, IME composition never submits, and view changes call `editor.flush()` before updating the URL.

- [ ] **Step 6: Mount the new view and run focused tests**

Run: `npm test -- --runInBand src/components/script-system/ScriptDialogueView.test.tsx src/components/script-system/useScriptConversationEditor.test.tsx src/components/script-system/useScriptDialogueEditor.test.ts src/components/script-system/ScriptSplitView.test.tsx`

Expected: PASS.

- [ ] **Step 7: Re-run the branch-regression gate**

Run: `npm test -- --runInBand tests/unit/database/script-flow-regeneration.behavior.test.ts tests/unit/database/script-flow-editing.behavior.test.ts tests/unit/script-system/build-script-flow-graph.test.ts`

Expected: PASS with unchanged topology assertions.

- [ ] **Step 8: Commit the Dialogue view**

```bash
git add src/components/script-system/ScriptDialogueView.tsx src/components/script-system/ScriptDialogueView.module.css src/components/script-system/ScriptDialogueView.test.tsx src/components/script-system/useScriptConversationEditor.ts src/components/script-system/useScriptConversationEditor.test.tsx src/components/script-system/useScriptDialogueEditor.ts src/components/script-system/ScriptSplitView.tsx
git commit -m "feat: add demo-style Script dialogue editor"
```

### Task 5: Resolve and automatically create the active Storyboard

**Files:**
- Create: `src/components/script-system/useScriptStoryboard.ts`
- Create: `src/components/script-system/useScriptStoryboard.test.tsx`
- Modify: `src/app/api/storyboards/route.ts`
- Modify: `tests/unit/api/storyboards-route.test.ts`
- Modify: `src/components/script-system/ScriptSplitView.tsx`

**Interfaces:**
- Produces: `useScriptStoryboard({ projectId, libraryId, libraryName, enabled })`.
- Produces: `{ storyboard, loading, creating, error, retry, refresh }`.
- Consumes: existing `GET /api/storyboards?projectId=...` and `POST /api/storyboards`.

- [ ] **Step 1: Write hook tests for reuse, ordering, creation, and retry**

Assert that matches are filtered by `source_script_library_id`, sorted by `updated_at` descending, and that POST is called once when none exists. Render twice under React Strict Mode and assert only one POST promise is shared.

```ts
expect(fetch).toHaveBeenCalledWith('/api/storyboards', expect.objectContaining({
  method: 'POST',
  body: JSON.stringify({ projectId: 'p', folderId: null, name: 'Quest board', scriptLibraryId: 'l' }),
}));
```

- [ ] **Step 2: Run the hook/API tests and verify the missing behavior**

Run: `npm test -- --runInBand src/components/script-system/useScriptStoryboard.test.tsx tests/unit/api/storyboards-route.test.ts`

Expected: FAIL because the hook does not exist and duplicate-create protection is not implemented.

- [ ] **Step 3: Add server-side idempotency for Script-linked creation**

Before creating, list or query Storyboards in the project for the same source library and return the most recently updated match with HTTP 200. Only create with HTTP 201 when no match exists. Keep the existing permission and source-snapshot validation path.

```ts
if (input.scriptLibraryId) {
  const existing = (await listStoryboards(supabase, input.projectId))
    .filter((board) => board.source_script_library_id === input.scriptLibraryId)
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
  if (existing) return NextResponse.json({ storyboard: existing, reused: true });
}
```

- [ ] **Step 4: Implement the hook with a module-level in-flight map**

Key creation promises by `${projectId}:${libraryId}` and delete the key in `finally`. Fetch only when `enabled` is true. Preserve the error until `retry()` is invoked; do not create in a render loop.

- [ ] **Step 5: Mount the hook only for `view === 'board'`**

Pass the resolved row to `ScriptStoryboardView`. The Dialogue and Flow views remain usable when Storyboard loading or creation fails.

- [ ] **Step 6: Run focused tests and Storyboard behavior tests**

Run: `npm test -- --runInBand src/components/script-system/useScriptStoryboard.test.tsx tests/unit/api/storyboards-route.test.ts tests/unit/database/storyboards.behavior.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit Storyboard resolution**

```bash
git add src/components/script-system/useScriptStoryboard.ts src/components/script-system/useScriptStoryboard.test.tsx src/app/api/storyboards/route.ts tests/unit/api/storyboards-route.test.ts src/components/script-system/ScriptSplitView.tsx
git commit -m "feat: resolve Storyboard inside Script"
```

### Task 6: Extract the Storyboard controller and add the shared character picker

**Files:**
- Create: `src/components/storyboard-system/useStoryboardEditorController.ts`
- Create: `src/components/storyboard-system/useStoryboardEditorController.test.tsx`
- Create: `src/components/script-system/ScriptCharacterPicker.tsx`
- Create: `src/components/script-system/ScriptCharacterPicker.module.css`
- Create: `src/components/script-system/ScriptCharacterPicker.test.tsx`
- Modify: `src/components/storyboard-system/StoryboardEditor.tsx`
- Modify: `src/components/storyboard-system/CharactersTab.tsx`

**Interfaces:**
- Produces: `useStoryboardEditorController(initialStoryboard, userId)` containing content, revision, save state, history, import preview, generation, preview, export, and recovery actions.
- Produces: `ScriptCharacterPicker({ characters, selectedName, allowNarrator, onSelect, onChangeProfile, onGenerateReference })`.
- Storyboard and Dialogue views consume the same picker.

- [ ] **Step 1: Write controller parity tests**

Move the current autosave, 409 conflict, draft restore/discard, import preview/apply, generation, and export expectations into a hook test. Assert 700 ms debounce and the exact revision sent to PATCH.

- [ ] **Step 2: Write character-picker tests**

Cover keyboard selection, Narrator, new-character form, appearance editing, existing reference image, Generate portrait, and a busy/failed generation message.

- [ ] **Step 3: Run both test files and verify they fail**

Run: `npm test -- --runInBand src/components/storyboard-system/useStoryboardEditorController.test.tsx src/components/script-system/ScriptCharacterPicker.test.tsx`

Expected: FAIL because the extracted hook and shared picker do not exist.

- [ ] **Step 4: Extract behavior without changing request bodies**

Return stable controller methods with the current API contracts:

```ts
export type StoryboardEditorController = {
  content: StoryboardContent;
  revision: number;
  message: string;
  busyKey: string;
  generationError: string;
  canUndo: boolean;
  canRedo: boolean;
  change(next: StoryboardContent): void;
  undo(): void;
  redo(): void;
  generate(body: Record<string, unknown>, key: string): Promise<void>;
  previewImport(scriptLibraryId: string): Promise<void>;
  applyImport(): Promise<void>;
  exportHtml(): Promise<void>;
  openPreview(shotId?: string): void;
};
```

- [ ] **Step 5: Build the shared picker**

Keep compact selection in the popover. Open profile, upload, and generation actions in an attached panel. Use the existing `character-reference` generation action and authenticated export URL; do not store image bytes in Script rows.

- [ ] **Step 6: Refactor the standalone editor to consume the hook**

Keep its current visible behavior temporarily so existing Storyboard tests stay meaningful while Task 7 introduces the embedded view.

- [ ] **Step 7: Run focused and existing Storyboard tests**

Run: `npm test -- --runInBand src/components/storyboard-system/useStoryboardEditorController.test.tsx src/components/script-system/ScriptCharacterPicker.test.tsx tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-import-route.test.ts tests/unit/api/storyboard-export-route.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit the shared controller and picker**

```bash
git add src/components/storyboard-system/useStoryboardEditorController.ts src/components/storyboard-system/useStoryboardEditorController.test.tsx src/components/script-system/ScriptCharacterPicker.tsx src/components/script-system/ScriptCharacterPicker.module.css src/components/script-system/ScriptCharacterPicker.test.tsx src/components/storyboard-system/StoryboardEditor.tsx src/components/storyboard-system/CharactersTab.tsx
git commit -m "refactor: share Storyboard controls with Script"
```

### Task 7: Build the embedded demo-style Storyboard view

**Files:**
- Create: `src/components/script-system/ScriptStoryboardView.tsx`
- Create: `src/components/script-system/ScriptStoryboardView.module.css`
- Create: `src/components/script-system/ScriptStoryboardView.test.tsx`
- Create: `src/components/script-system/StoryboardStage.tsx`
- Create: `src/components/script-system/StoryboardStage.test.tsx`
- Modify: `src/components/script-system/ScriptSplitView.tsx`
- Reuse: `src/components/storyboard-system/PreviewOverlay.tsx`
- Reuse: `src/components/storyboard-system/TemplateControls.tsx`

**Interfaces:**
- Consumes: `StoryboardRow`, `userId`, and `useStoryboardEditorController`.
- Produces: the stage, playback controls, shot strip, property panel, toolbar, and responsive drawer.

- [ ] **Step 1: Write stage and workspace interaction tests**

Cover first/previous/next shot, timed play/pause, reduced motion, choice targets, strip selection, dialogue edits, character selection, position, backdrop/artwork, duration, camera movement, effects, branch targets, Update from Script, templates, full preview, and export.

```tsx
fireEvent.click(screen.getByRole('button', { name: 'Play Storyboard' }));
act(() => jest.advanceTimersByTime(3000));
expect(screen.getByRole('button', { name: 'Shot 2' })).toHaveAttribute('aria-current', 'true');
```

- [ ] **Step 2: Run tests and verify they fail**

Run: `npm test -- --runInBand src/components/script-system/StoryboardStage.test.tsx src/components/script-system/ScriptStoryboardView.test.tsx`

Expected: FAIL because the embedded stage and view do not exist.

- [ ] **Step 3: Implement `StoryboardStage` as a renderer over persisted content**

Use `content.shots`, `content.characters`, and authenticated artwork URLs. Keep playback selection in component state only. Clicking a branch sets the shot whose ID equals `targetShotId`; a null automatic branch advances by index.

- [ ] **Step 4: Implement the workspace layout**

Render the demo order: stage, previous/play/next controls, count, horizontally scrollable shot strip, and property panel. On narrow screens, open the property panel as a drawer. Give canvas/iframe content a text alternative containing scene, speaker, and dialogue.

- [ ] **Step 5: Wire all existing production actions**

Use the controller for autosave, update preview/apply, generation, templates, preview, export, undo/redo, conflict messages, and recovery. Use `ScriptCharacterPicker` for speaker/profile/reference actions.

- [ ] **Step 6: Run focused and Storyboard regression suites**

Run: `npm test -- --runInBand src/components/script-system/StoryboardStage.test.tsx src/components/script-system/ScriptStoryboardView.test.tsx src/components/storyboard-system/useStoryboardEditorController.test.tsx tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-import-route.test.ts tests/unit/api/storyboard-export-route.test.ts`

Expected: PASS.

- [ ] **Step 7: Run the boundary test from Task 1**

Run: `npm test -- --runInBand tests/unit/script-system/storyboard-separation.test.ts tests/unit/script-system/demo-workspace-boundary.test.ts`

Expected: PASS; no demo algorithm identifier appears in production files.

- [ ] **Step 8: Commit the embedded Storyboard**

```bash
git add src/components/script-system/ScriptStoryboardView.tsx src/components/script-system/ScriptStoryboardView.module.css src/components/script-system/ScriptStoryboardView.test.tsx src/components/script-system/StoryboardStage.tsx src/components/script-system/StoryboardStage.test.tsx src/components/script-system/ScriptSplitView.tsx
git commit -m "feat: embed demo-style Storyboard in Script"
```

### Task 8: Present the production Flow editor as the demo full-canvas view

**Files:**
- Create: `src/components/script-system/ScriptFlowView.tsx`
- Create: `src/components/script-system/ScriptFlowView.module.css`
- Create: `src/components/script-system/ScriptFlowView.test.tsx`
- Modify: `src/components/script-system/FlowChartPanel.tsx`
- Modify: `src/components/script-system/FlowChartPanel.test.tsx`
- Modify: `src/components/script-system/InlineFlowChart.tsx`
- Modify: `src/components/script-system/ScriptSplitView.tsx`

**Interfaces:**
- Consumes: the existing `FlowChartPanelProps`, `InlineFlowChart`, persisted graph, row IDs, and dialogue `flush`/focus callbacks.
- Produces: `ScriptFlowView({ graph, rows, selectedNodeId, onSelectNode, onFocusDialogue, ... })`.

- [ ] **Step 1: Write full-canvas view tests**

Assert scene/story/choice/result/start/end cards, missing-target warning, zoom out/fit/zoom in, keyboard node selection, option editing, and `onFocusDialogue(rowId)`.

- [ ] **Step 2: Run the Flow tests and verify the new view is missing**

Run: `npm test -- --runInBand src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.test.tsx`

Expected: FAIL because `ScriptFlowView` does not exist.

- [ ] **Step 3: Wrap the existing graph editor instead of rebuilding topology**

`ScriptFlowView` mounts `InlineFlowChart` across the full workspace. Move zoom/fit controls to the demo bottom corner, use compact node cards, and expose a top diagnostic action. Keep the existing endpoint requests, fingerprints, copy/paste, duplication, undo, and 409 reload behavior unchanged.

- [ ] **Step 4: Add Dialogue focus routing**

When a node action requests source editing, navigate to `dialogue`, store the row ID in the URL or transient workspace state, and focus/flash the matching conversation item after render.

- [ ] **Step 5: Run Flow and branch suites**

Run: `npm test -- --runInBand src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.test.tsx src/components/script-system/ScriptSplitView.test.tsx tests/unit/api/script-flow-editing.test.ts tests/unit/database/script-flow-editing.behavior.test.ts tests/unit/database/script-flow-regeneration.behavior.test.ts`

Expected: PASS with the same persisted row and branch assertions.

- [ ] **Step 6: Commit the Flow presentation**

```bash
git add src/components/script-system/ScriptFlowView.tsx src/components/script-system/ScriptFlowView.module.css src/components/script-system/ScriptFlowView.test.tsx src/components/script-system/FlowChartPanel.tsx src/components/script-system/FlowChartPanel.test.tsx src/components/script-system/InlineFlowChart.tsx src/components/script-system/ScriptSplitView.tsx
git commit -m "feat: restyle Script flow as demo canvas"
```

### Task 9: Add the demo Script creation dialog without duplicating branch generation

**Files:**
- Create: `src/components/script-system/ScriptCreateDialog.tsx`
- Create: `src/components/script-system/ScriptCreateDialog.module.css`
- Create: `src/components/script-system/ScriptCreateDialog.test.tsx`
- Create: `src/lib/script-system/scriptCreation.ts`
- Create: `src/lib/script-system/scriptCreation.test.ts`
- Create: `src/lib/server/scriptWorkspaceCreationService.ts`
- Create: `src/lib/server/scriptWorkspaceCreationService.test.ts`
- Create: `src/app/api/script-workspace/[projectId]/create/route.ts`
- Create: `src/app/api/script-workspace/[projectId]/create/route.test.ts`
- Modify: `src/lib/services/scriptImportService.ts`
- Modify: `src/app/api/import-script/route.ts`
- Modify: `src/components/script-system/ScriptSidebar.tsx`
- Modify: `src/components/script-system/ScriptSidebar.module.css`

**Interfaces:**
- Produces: `ScriptCreationMode = 'blank' | 'template' | 'agent' | 'import'`.
- Produces: `createScriptWorkspace(input): Promise<{ documentId: string; libraryId: string }>`.
- Produces: `POST /api/script-workspace/:projectId/create` with one validated request shape.

- [ ] **Step 1: Write dialog tests for the four creation modes**

Cover name validation, template selection, AI description, Library source selection, pasted text, `.txt`/`.md` file reading, content summary, disabled submit, progress, preserved source after failure, and navigation to the returned Dialogue URL.

- [ ] **Step 2: Write service tests proving one production resolver is used**

Mock `resolveStoryForImport` and `importStoryDocument`; assert template, agent, and import modes call them exactly once. Assert blank mode creates a valid derived Script with zero dialogue rows through the explicit empty-script path and does not call `resolveStoryForImport`.

```ts
expect(resolveStoryForImport).toHaveBeenCalledWith(input.sourceText, expect.objectContaining({
  scriptTextSyntax: true,
  enableAiPlotPlanning: false,
}));
expect(importStoryDocument).toHaveBeenCalledWith(client, expect.objectContaining({
  documentSource: { sourceDocumentId: expect.any(String), exportType: 'script' },
  plotPlan: resolved.plotPlan,
}));
```

- [ ] **Step 3: Run creation tests and verify they fail**

Run: `npm test -- --runInBand src/components/script-system/ScriptCreateDialog.test.tsx src/lib/script-system/scriptCreation.test.ts src/lib/server/scriptWorkspaceCreationService.test.ts src/app/api/script-workspace/'[projectId]'/create/route.test.ts`

Expected: FAIL because the dialog, service, and endpoint do not exist.

- [ ] **Step 4: Extract shared resolve-and-persist code from the existing import route**

Move the existing `resolveStoryForImport` plus `importStoryDocument` orchestration into `scriptWorkspaceCreationService`. Keep the same cache variant, semantic-audit setting, usage recorder, progress callback, Story IR validation, plot plan, source synchronization, and cleanup behavior. Make `/api/import-script` call the extracted service so there is still one production conversion path.

- [ ] **Step 5: Add an explicit empty derived-Script operation**

Extend the import service with `createEmptyDerivedScript` that creates the normal Script columns and no asset rows only when `documentSource.exportType === 'script'`. Do not loosen `importStoryDocument`'s existing `No valid content found in script` check for other callers.

```ts
export async function createEmptyDerivedScript(
  supabase: SupabaseClient,
  params: Omit<ImportStoryParams, 'document' | 'plotPlan'>,
): Promise<ImportScriptResult>;
```

- [ ] **Step 6: Implement the authenticated creation endpoint**

Validate with Zod, create the backing Document, add it to `script_workspace_documents`, and then call either `createEmptyDerivedScript` or the extracted production resolver. If later persistence fails, remove the newly created backing Document and workspace membership; never leave an orphaned visible item.

```ts
const createRequest = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('blank'), name, projectId: uuid }),
  z.object({ mode: z.literal('template'), name, projectId: uuid, templateId: z.string(), sourceText: z.string().min(1) }),
  z.object({ mode: z.literal('agent'), name, projectId: uuid, prompt: z.string().trim().min(1).max(4000) }),
  z.object({ mode: z.literal('import'), name, projectId: uuid, sourceText: z.string().min(1).max(10 * 1024 * 1024) }),
]);
```

- [ ] **Step 7: Implement the dialog and sidebar entry**

Use the demo's modal structure and four tabs. The sidebar primary create button opens it. On success invalidate Script workspace and library queries, expand the new backing Document, close the dialog, and route to `/script-system/:projectId/script/:libraryId`.

- [ ] **Step 8: Run creation and existing import tests**

Run: `npm test -- --runInBand src/components/script-system/ScriptCreateDialog.test.tsx src/lib/script-system/scriptCreation.test.ts src/lib/server/scriptWorkspaceCreationService.test.ts src/app/api/script-workspace/'[projectId]'/create/route.test.ts tests/unit/api-import-script-route.test.ts tests/unit/script-conversion-service.test.ts tests/unit/agent/import-script-story-ir.test.ts`

Expected: PASS; existing import tests observe unchanged Story IR and plot-plan output.

- [ ] **Step 9: Commit the creation flow**

```bash
git add src/components/script-system/ScriptCreateDialog.tsx src/components/script-system/ScriptCreateDialog.module.css src/components/script-system/ScriptCreateDialog.test.tsx src/lib/script-system/scriptCreation.ts src/lib/script-system/scriptCreation.test.ts src/lib/server/scriptWorkspaceCreationService.ts src/lib/server/scriptWorkspaceCreationService.test.ts src/app/api/script-workspace/'[projectId]'/create/route.ts src/app/api/script-workspace/'[projectId]'/create/route.test.ts src/lib/services/scriptImportService.ts src/app/api/import-script/route.ts src/components/script-system/ScriptSidebar.tsx src/components/script-system/ScriptSidebar.module.css
git commit -m "feat: add demo Script creation flow"
```

### Task 10: Remove standalone Storyboard navigation and redirect legacy routes

**Files:**
- Modify: `src/components/layout/LeftNav.tsx`
- Modify: `src/components/layout/DashboardLayout.tsx`
- Modify: `src/lib/create-map/productNavigation.ts`
- Modify: `tests/unit/storyboard-system/product-navigation.test.tsx`
- Modify: `src/app/(dashboard)/storyboard-system/[projectId]/[storyboardId]/page.tsx`
- Modify: `src/app/(dashboard)/storyboard-system/[projectId]/page.tsx`
- Modify: `src/app/(dashboard)/storyboard-system/page.tsx`
- Create: `src/lib/storyboard-system/legacyStoryboardDestination.ts`
- Create: `src/lib/storyboard-system/legacyStoryboardDestination.test.ts`

**Interfaces:**
- Consumes: `StoryboardRow.source_script_library_id` and `scriptWorkspaceHref`.
- Produces: `legacyStoryboardDestination(storyboard): string | null`.

- [ ] **Step 1: Rewrite navigation expectations**

Assert the Design rail has no Storyboard button, `/storyboard-system/...` is not treated as an active product workspace, and a Storyboard with a source library resolves to the Script board URL.

```ts
expect(legacyStoryboardDestination(board)).toBe(
  '/script-system/project-id/script/library-id?view=board',
);
expect(legacyStoryboardDestination({ ...board, source_script_library_id: null })).toBeNull();
```

- [ ] **Step 2: Run navigation tests and verify they fail**

Run: `npm test -- --runInBand tests/unit/storyboard-system/product-navigation.test.tsx src/lib/storyboard-system/legacyStoryboardDestination.test.ts`

Expected: FAIL because standalone Storyboard navigation still exists.

- [ ] **Step 3: Remove Storyboard chrome**

Remove the LeftNav button, preference writes, and `StoryboardSidebar` mount. Keep Storyboard API and domain modules. Remove unused imports and update `designActive` so old routes do not show a selected Storyboard product.

- [ ] **Step 4: Implement legacy redirects**

The file route loads the Storyboard, verifies the source library remains accessible, then uses `router.replace` to the canonical Script board URL. The project/landing routes redirect to the project's Script workspace. A board without a readable source shows a recovery screen with its name and a link to Script rather than guessing.

- [ ] **Step 5: Run navigation and layout suites**

Run: `npm test -- --runInBand tests/unit/storyboard-system/product-navigation.test.tsx src/lib/storyboard-system/legacyStoryboardDestination.test.ts tests/unit/script-system/leftnav-script-wiring.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit the navigation migration**

```bash
git add src/components/layout/LeftNav.tsx src/components/layout/DashboardLayout.tsx src/lib/create-map/productNavigation.ts tests/unit/storyboard-system/product-navigation.test.tsx src/app/'(dashboard)'/storyboard-system/'[projectId]'/'[storyboardId]'/page.tsx src/app/'(dashboard)'/storyboard-system/'[projectId]'/page.tsx src/app/'(dashboard)'/storyboard-system/page.tsx src/lib/storyboard-system/legacyStoryboardDestination.ts src/lib/storyboard-system/legacyStoryboardDestination.test.ts
git commit -m "feat: move Storyboard navigation into Script"
```

### Task 11: Verify the unified workspace end to end

**Files:**
- Create: `tests/e2e/specs/script-demo-workspace.spec.ts`
- Modify: `tests/e2e/specs/keco-script-workspace.spec.ts`
- Modify: `tests/e2e/specs/script-flow-editing.spec.ts`
- Modify: `tests/e2e/specs/storyboard-system.spec.ts`
- Modify: `docs/script/acceptance.md`
- Modify: `docs/storyboard/acceptance.md`

**Interfaces:**
- Consumes: the complete unified workspace.
- Produces: automated acceptance evidence for creation, Dialogue, Flow, Storyboard, redirects, accessibility, and responsive behavior.

- [ ] **Step 1: Add the primary end-to-end journey**

Seed a project, create a Script through the dialog, add dialogue/narration/choice/scene rows, change a character portrait, open Flow and verify the saved branch, open Storyboard and verify exactly one board is created, stage/play a shot, reload, and confirm persisted state.

- [ ] **Step 2: Add preservation journeys**

Cover nested branch/merge output, existing duplicate Storyboards selecting the newest without deletion, explicit Update from Script, Script edits not auto-overwriting Storyboard, old URL redirect, creation failure source preservation, autosave conflict, and recovery draft restore.

- [ ] **Step 3: Add accessibility and responsive assertions**

Test keyboard-only tab switching, menu selection, line insertion, node focus, shot selection, visible focus, `prefers-reduced-motion`, a 390 px viewport, the Storyboard property drawer, and horizontal shot-strip scrolling.

- [ ] **Step 4: Run focused unit and API verification**

Run: `npm test -- --runInBand tests/unit/script-system src/components/script-system src/components/storyboard-system tests/unit/api/script-flow-editing.test.ts tests/unit/api/storyboards-route.test.ts tests/unit/api/storyboard-generation-route.test.ts tests/unit/api/storyboard-import-route.test.ts tests/unit/api/storyboard-export-route.test.ts tests/unit/database/script-flow-regeneration.behavior.test.ts tests/unit/database/script-flow-editing.behavior.test.ts tests/unit/database/storyboards.behavior.test.ts`

Expected: PASS.

- [ ] **Step 5: Run type and lint verification**

Run: `npm run typecheck && npm run typecheck:api && npm run lint`

Expected: all commands exit 0.

- [ ] **Step 6: Run the targeted Playwright suite**

Run: `npx playwright test tests/e2e/specs/script-demo-workspace.spec.ts tests/e2e/specs/keco-script-workspace.spec.ts tests/e2e/specs/script-flow-editing.spec.ts tests/e2e/specs/storyboard-system.spec.ts --workers=1`

Expected: PASS against the configured local Supabase environment.

- [ ] **Step 7: Perform visual comparison**

Capture desktop and 390 px screenshots for Dialogue, Flow Chart, Storyboard stage, character picker, and Script creation. Compare their information hierarchy, spacing, control placement, and interaction states with `/home/ltt/project/ryanwei0815.github.io/keco/index.html`. Correct production CSS only; do not copy demo logic.

- [ ] **Step 8: Update acceptance documentation**

Document the canonical Script URL, three views, automatic first Storyboard creation, explicit later updates, creation modes, legacy redirect behavior, and the commands above.

- [ ] **Step 9: Commit acceptance coverage**

```bash
git add tests/e2e/specs/script-demo-workspace.spec.ts tests/e2e/specs/keco-script-workspace.spec.ts tests/e2e/specs/script-flow-editing.spec.ts tests/e2e/specs/storyboard-system.spec.ts docs/script/acceptance.md docs/storyboard/acceptance.md
git commit -m "test: verify unified Script Storyboard workspace"
```

- [ ] **Step 10: Run the final build**

Run: `npm run build`

Expected: production build completes successfully with no route, type, or prerender errors.
