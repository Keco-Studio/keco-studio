# System Designer Demo Design

## Purpose

Add a new, isolated **System Designer** product workspace that demonstrates the system-architecture workflow described in the System Architecture GDS Module product requirements document. The existing **System** / Game Design System product remains unchanged. The new workspace may reuse its visual language, but it must not reuse its storage, routes, domain types, or backend APIs.

## Scope

The demo is an interactive front-end prototype. It persists its own state in browser `localStorage` and does not add database tables, API routes, compilation, conflict detection, version branching, asset editing, or Script integration.

The demo includes:

- A distinct **System Designer** entry in the left Design navigation group, next to the existing **System** entry.
- A system library with Current Project, My Templates, and Shared with Me scopes.
- Name/type search and category filtering.
- System cards showing name, category, description, status, and inbound-reference count.
- A four-step creation wizard: Basic Information, Rules, Relationships, and Review.
- Manual creation, a simulated Agent import that starts at Rules with prefilled content, and template import that starts at Relationships.
- Draft/final status, finalize action, direct overview/rules editing, dirty-state prompts, and a lightweight change log for finalized systems.
- Base-system inheritance restricted to finalized systems.
- Dependencies with optional purpose notes, inbound-reference information, list and simplified graph views.
- Save as template, template preview/import, share, copy-to-project, and guarded deletion.
- Seeded demo content so the flow is immediately demonstrable.

## Architecture and Isolation

The route is `/system-designer`. All feature code lives under `src/features/system-designer/`. Its domain types use `SystemDesigner` naming and its local-storage key is `keco.system-designer.demo.v1`. It does not import from `src/components/game-design-system`, `src/lib/game-design-system`, or `/api/game-design-systems`.

The product-navigation layer gains a separate `systemDesigner` item and route matcher. `DashboardLayout` treats the route as a dedicated workspace: it shows the product rail, hides the Studio resource sidebar, and does not change the existing GDS conditions.

## Data Model

`SystemDesignerState` contains:

- `systems`: project-owned subsystem records.
- `templates`: personal and shared template records.
- `activity`: lightweight local change records.
- `selectedSystemId`: the last selected current-project system.

A subsystem stores identity, category, applicable scope, description, four rule sections, status, base-system ID, dependency edges, timestamps, and project/template metadata. A dependency edge stores a target system ID and purpose. Templates store a snapshot of rule sections and dependency blueprints without project asset references.

Storage reads validate the persisted envelope version and fall back to fresh seeded state when JSON is invalid or structurally unusable. All writes are local and synchronous. A Reset Demo action restores the seed state.

## Page Structure

The page uses a three-part composition:

1. The existing 60px product rail.
2. A fixed-width system library panel with title, actions, scopes, search, category filter, cards, and bottom New System action.
3. A flexible workspace with the selected subsystem header and Overview, Rules, Relationships, and Templates & Projects tabs.

The visual direction follows the existing GDS workspace's restrained light surfaces and blue selection state while making System Designer recognizable through a relationship-node motif, denser system metadata, and dependency chips. The layout remains usable on narrower screens by turning the library into an overlay drawer and stacking detail columns.

## Interaction Rules

### Creation

- Manual creation opens at Basic Information.
- Agent import opens at Rules with a generated name and four editable rule sections; dependencies remain empty and an explicit note asks the user to complete them.
- Template import previews the template and opens at Relationships with the template's basic data and rules already populated.
- A non-empty name is required to leave the first step and create the record.
- Creation always produces a draft, selects it, and returns to Current Project.

### Editing and Dirty State

Overview fields and rule sections are directly editable. Changing a field marks the workspace dirty. Saving updates `localStorage`; editing a finalized system also appends a change record. Switching system, scope, or tab while dirty requires confirmation. Cancel restores the last saved record.

### Relationships

Only finalized systems can be selected as a base. Selecting a base copies its rule framework and dependencies into the draft while preserving the new system's identity fields. Any project system may be selected as a dependency. Purpose notes are recommended but optional. The Relationship tab derives inbound references from current state rather than persisting duplicate counts.

### Finalization, Templates, Sharing, and Deletion

Drafts can be finalized from the detail header. Only finalized systems can be a base, be saved as a template, or be attached to projects. Save as Template asks for a name, category, and description. Shared templates and personal templates are read-only and must be imported into Current Project before editing. Share marks a template copy as shared in this local demo.

Deleting a referenced system shows the names of referencing systems and warns that their links will become invalid. Confirming deletion removes the system and prunes its ID from bases and dependencies.

## Error and Empty States

- Invalid local data falls back to seeded demo state without crashing.
- Empty searches and scopes show an action-oriented empty state.
- Disabled actions explain draft/final requirements.
- Inline validation identifies missing names and duplicate project system names.
- Storage write failure shows a non-blocking banner while leaving the in-memory edit intact.

## Testing

- Pure model tests cover seed validity, filtering, inbound references, base inheritance, creation, deletion cleanup, template creation/import, and malformed-storage recovery.
- Component tests cover the four-step wizard, save gating, direct edits, finalize/template flow, dependency views, deletion warning, search/filtering, and local-storage persistence.
- Navigation tests verify a distinct route and left-nav control, while existing `System` remains present and active only on `/game-design-systems`.
- Type checking, linting of touched files, focused Jest suites, and a production build provide completion evidence.

## Explicit Non-Goals

- No Supabase schema or API changes.
- No reuse or migration of existing Game Design System records.
- No real Agent-chat message integration; the demo exposes a representative Agent-import entry and prefilled draft.
- No automatic rule conflict detection.
- No executable game export.
- No full graph-layout engine; the graph is a simplified accessible dependency diagram.
