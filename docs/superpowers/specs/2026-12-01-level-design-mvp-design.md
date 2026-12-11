# Level Design MVP Design

Status: Approved for direct execution

## Objective

Add a standalone `Level Design` tool under the existing Design navigation group. The tool lets project members create persistent multi-page level drafts, block out terrain, place gameplay markers, annotate intent, and export one or all pages as images.

The existing `Map` tool, its routes, database records, generation workflows, and navigation entry remain unchanged.

## Scope

The MVP includes:

- a standalone `/level-design` workspace and Design navigation entry;
- project-scoped draft creation, opening, renaming, and deletion;
- multiple ordered pages per draft, including create, duplicate, rename, delete, and reorder;
- an editable grid canvas with pan, zoom, selection, multi-selection, and keyboard deletion;
- rectangular terrain blocks with resize, move, duplicate, notes, and neutral, passable, blocked, or conditional traversal state;
- separate terrain and marker layers with visibility and locking;
- spawn, player, NPC, door, and portal markers with editable names and notes;
- free-positioned text labels with size, color, anchor, and leader line;
- undo and redo for scene edits;
- debounced server autosave, explicit save, and local recovery after save failure;
- PNG export for the current page and ZIP export containing PNG files for all pages;
- project-role authorization and a read-only viewer experience.

The MVP excludes AI reference-image generation, Map record creation, engine-grade physics, automatic walkability validation, cross-page links, real-time co-editing, materials, lighting, and effects.

## Product Entry And Workspace

`Level Design` is a sibling of `Simulator`, `Script`, `Map`, and `System` inside the Design group. It has its own icon, active navigation state, project preference, and route. Switching products preserves the active project when possible.

The workspace has five regions:

1. The product rail remains unchanged except for the new entry.
2. A left project/draft panel selects the active project and lists that project's level drafts. It contains create, rename, and delete actions.
3. A page strip lists the current draft's pages and supports create, duplicate, rename, delete with confirmation, and drag reordering.
4. The central editor contains a top toolbar, a narrow tools-and-layers rail, and the SVG canvas.
5. A right inspector edits the current selection or shows page statistics when nothing is selected.

The toolbar contains selection, rectangle, eraser, label, undo, redo, grid visibility, zoom, save, and export controls. Marker types live in the vertical rail. Read-only users can navigate and export but cannot mutate content.

## Data Model

### `level_design_drafts`

- `id uuid primary key`
- `project_id uuid not null references projects(id) on delete cascade`
- `name text not null`
- `created_by uuid not null references auth.users(id)`
- `created_at timestamptz not null`
- `updated_at timestamptz not null`

Draft names are trimmed, limited to 160 characters, and unique per project using normalized case-insensitive comparison.

### `level_design_pages`

- `id uuid primary key`
- `draft_id uuid not null references level_design_drafts(id) on delete cascade`
- `name text not null`
- `position integer not null`
- `scene jsonb not null`
- `revision integer not null default 1`
- `created_at timestamptz not null`
- `updated_at timestamptz not null`

Page names are trimmed and limited to 160 characters. Position is unique within a draft. A new draft is created atomically with one page named `Level 1`.

Row-level security derives access from the parent project's membership. Owners, admins, and editors can create and mutate. Viewers can select only. Draft deletion and page deletion use database cascades; deleting the final page is rejected.

RPCs provide atomic operations for draft creation, page duplication, page reordering, and compare-and-swap scene saves. A scene save requires the caller's expected revision and returns the incremented revision. Stale revisions fail with a stable conflict code and never overwrite newer data.

## Scene Contract

Each page stores a strict, versioned scene:

```ts
type LevelDesignSceneV1 = {
  schemaVersion: 1;
  size: { width: number; height: number };
  grid: { visible: boolean; size: number };
  viewport: { zoom: number; panX: number; panY: number };
  layers: {
    terrain: { visible: boolean; locked: boolean };
    markers: { visible: boolean; locked: boolean };
  };
  elements: Array<TerrainBlock | Marker | TextLabel>;
};
```

Every element has a stable UUID, layer, position, and z-order. Terrain blocks add dimensions, traversal state, and notes. Markers add one of `spawn`, `player`, `npc`, `door`, or `portal`, plus name and notes. Text labels add text, font size, color, and an optional anchor point for the leader line.

The shared Zod schema validates data at every browser and server boundary. Unknown schema versions are read-only and show an upgrade-required message instead of being rewritten.

## Editor Architecture

The editor uses SVG rather than an HTML canvas or a new scene-graph dependency. SVG keeps rectangle handles, marker icons, text, leader lines, hit targets, and export rendering deterministic while remaining testable through the DOM.

A pure reducer owns scene changes. User actions become typed commands such as add, move, resize, update properties, delete selection, reorder, or change a layer. Each accepted command records an inverse snapshot in a bounded per-page history. Selection, hover state, open menus, and transient drag previews are UI state and are not persisted.

Pointer coordinates are converted through one viewport transform. Blocks and markers snap to the grid. Labels move independently and preserve their anchor. Locked layers reject selection and mutation; hidden layers are omitted from rendering and hit testing.

The first implementation targets hundreds of elements per page. Expensive updates are limited to the active drag selection, and committed reducer changes occur at pointer release. The editor warns when a page exceeds a conservative element threshold but does not delete or merge data automatically.

## Persistence And Recovery

The workspace loads draft metadata separately from the active page scene. Page switching flushes pending autosave before navigation. Scene changes mark the page dirty and start a two-second debounced save. The Save button flushes immediately.

Before a network save, the current validated scene and base revision are written to local storage under the user, project, draft, and page IDs. Successful server save removes that recovery entry. A failed save leaves it intact and shows a non-blocking status message. When reopening, the user may restore or discard a newer local recovery scene.

A revision conflict preserves the local scene, stops autosave, and offers reload-server or keep-local-and-save-as-a-new-page. The client never silently retries a stale compare-and-swap save.

## Export

Export first flushes pending edits. The current-page flow serializes a clean SVG clone that includes the visible grid, terrain, markers, labels, and leader lines but excludes selection handles and editor chrome. The SVG is rasterized to a PNG in the browser.

Export-all renders every page from its stored scene in page order and packages the PNG files in a ZIP. File names use a sanitized ordinal and page name. Hidden layers remain hidden in the export. Export does not upload images or create project Asset records in the MVP.

## Errors And Empty States

- No project selected: show a project chooser and disable draft creation.
- No drafts: show a focused empty state with `Create level draft`.
- Autosave failure: retain local recovery and show `Autosave failed. Save manually.`
- Stale revision: preserve local content and present the explicit conflict choices.
- Invalid or unsupported scene: open read-only, report the validation issue, and allow raw JSON download for recovery.
- Delete draft/page: require confirmation; the last page cannot be deleted.
- Export failure: keep editor state unchanged and provide a retry action.

## Testing

Unit tests cover:

- scene schema validation and defaults;
- reducer commands, snapping, inverse history, and locked/hidden layers;
- navigation state and product/project preference preservation;
- local recovery and revision-conflict behavior;
- export serialization without editor chrome;
- service request and error mapping.

Migration tests assert tables, indexes, RLS policies, grants, atomic RPCs, compare-and-swap behavior, and last-page protection. Component tests cover the workspace's empty, editable, dirty, saving, failed, conflict, and read-only states. A Playwright flow creates a draft, adds and edits elements across two pages, reloads to verify persistence, and exports the current page.

Existing Map navigation, unit tests, and Create Map end-to-end coverage remain unchanged and serve as regression gates.

## Acceptance Criteria

- Design contains distinct `Level Design` and `Map` entries; both routes remain usable.
- A writable project member can create multiple drafts, each with multiple ordered pages.
- Terrain blocks, supported markers, and text labels survive save and reload.
- Layer visibility and locking, multi-selection, delete, undo, and redo behave consistently.
- Autosave does not interrupt editing; failed saves retain recoverable local content.
- Viewers cannot mutate drafts but can browse and export.
- Current-page PNG and all-page ZIP exports contain the visible scene and annotations.
- No Level Design action creates or mutates Map records.
