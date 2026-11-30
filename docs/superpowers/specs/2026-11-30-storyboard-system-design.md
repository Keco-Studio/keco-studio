# Storyboard System Design

**Date:** 2026-11-30
**Status:** Approved for implementation
**Source:** `C:\Users\Administrator\Desktop\Storyboard功能PRD.docx`

## Objective

Move the existing shot-staging feature out of Script and make Storyboard an
independent Design tool. Storyboard owns its files, persistence, editing,
generation, preview, and export. Script remains unaware of Storyboard.

The source relationship is one-way:

`Script snapshot -> explicit Storyboard import/update -> independent editing`

## Product boundaries

- Add Storyboard to the left navigation Design group beside Simulator, Script,
  and Map.
- Use `/storyboard-system` as the product route.
- Remove Characters, Shot Script, and Preview from the Script workspace.
- Do not add Storyboard summaries, links, or write paths to Script.
- Allow multiple Storyboard files in each project and folder.
- A Storyboard may remember one source Script. Multiple Storyboards may use the
  same Script.
- Folders organize files only. Branch targets are always shots in the same
  Storyboard.

## Navigation and workspace

The Storyboard product has a collapsible product sidebar that presents:

1. Project selection.
2. The selected project's folder hierarchy.
3. Storyboard files within those folders.
4. Create, rename, move, and delete actions for Storyboard files.

Opening a Storyboard navigates to
`/storyboard-system/:projectId/:storyboardId`. The product landing page opens
the most recently used accessible Storyboard, or shows a creation empty state.

The editor has three tabs:

- **Dialogue**: read-only dialogue imported from the source snapshot.
- **Characters**: character profiles and reference artwork.
- **Shot Script**: shot editing, branches, generation, and preview actions.

Full preview opens in a fullscreen overlay rather than a fourth tab. Closing it
returns to the previous editing position.

## Persistence model

Create `public.storyboards` with:

- `id uuid primary key`
- `project_id uuid not null`
- `folder_id uuid null`
- `name text not null`
- `source_script_library_id uuid null`
- `source_version text null`
- `source_fingerprint text null`
- `content jsonb not null`
- `revision bigint not null default 1`
- `created_by uuid not null`
- `created_at timestamptz not null`
- `updated_at timestamptz not null`

Foreign keys keep project, folder, source Script, and creator identities valid.
RLS follows project collaborator access. Viewers can select; project editors,
admins, and owners can mutate. Folder/project consistency is enforced in the
database.

`content` is a versioned atomic document. Version 1 contains:

- `version`
- `directorNotes`
- `dialogue[]` with stable source row identity, speaker, text, and emotion
- `characters[]` with stable ID, name, appearance, and optional reference asset
- `shots[]` with stable ID, source row identity, scene, speaker, dialogue,
  duration, camera movement, ordered effects, artwork references, and exits
- `templates` metadata only where needed by the active file
- source snapshot metadata for Dialogue and Flow Chart

Server validation rejects duplicate shot IDs, invalid branch targets, invalid
durations, oversized files, and cross-project asset or source references.

## Media storage

Generated and uploaded media is stored in the project's existing storage
accounting boundary. Object paths are scoped to:

- `<projectId>/storyboards/<storyboardId>/characters/<characterId>.*`
- `<projectId>/storyboards/<storyboardId>/shots/<shotId>.*`

The Storyboard JSON stores typed asset references, not Base64 data. Replacing an
image writes the new object first, atomically updates the Storyboard, and only
then schedules the old unreferenced object for cleanup. A failed generation or
upload leaves the previous reference intact.

## Drafts, saves, and concurrency

The browser keeps a per-user, per-Storyboard recovery draft. Editor changes are
debounced and saved to the server with the last known `revision`. The server
performs a compare-and-swap update and increments the revision. A stale client
must reload or explicitly restore its local draft; it cannot silently overwrite
newer server data.

Manual Save flushes pending autosave work. Tab switches flush the draft before
changing content. Generation and update operations build and validate a full
candidate document before one atomic write, so partial files are never saved.

## Script import and update

Creating a Storyboard may start empty or select an accessible Script. Import
reads both Script dialogue and Flow Chart data server-side and returns a
validated candidate snapshot.

Import reads only a successfully persisted Script snapshot. It does not invoke
document-to-Script AI conversion and cannot mutate the source document or
source Script. A source whose conversion was not saved because validation
failed is reported as unavailable or incomplete.

- Flow Chart nodes define stable shots and branch edges.
- Dialogue provides speaker, text, and emotion by stable row identity.
- If either required source is unavailable, import reports exactly what is
  missing and does not write a partial Storyboard.

For an existing Storyboard, update first returns a dry-run diff containing
added, removed, and invalidated shot counts. The confirmation dialog explains
that dialogue and branches will sync while artwork, character references,
camera movement, duration, effects, and other visual configuration are
preserved for stable matching shots. Only explicit confirmation applies the
candidate atomically.

Source version and fingerprint are recorded after import. Storyboard may poll
or refresh source metadata and display a source-changed banner, but it never
updates automatically.

## Templates

Built-in templates are code-owned and immutable. User templates are stored in
`public.storyboard_templates`, scoped to a project, with a validated content
snapshot that excludes source identity and generated project media unless the
asset is explicitly copied into the destination Storyboard.

Template names are unique per project using case-insensitive comparison. Saving
a duplicate asks the user to rename or explicitly overwrite. Loading a template
over dirty work requires confirmation.

## Editing and history

The Shot Script editor supports:

- current-shot selection and shot creation;
- scene, speaker, dialogue, movement, positive integer duration, and ordered
  animation effects;
- zero or more branches with choice text and a target shot;
- an empty single choice for automatic progression;
- local undo and redo history for content mutations;
- character readiness and direct navigation to Characters;
- AI direction generation from non-empty director notes;
- per-shot PixelLab artwork generation;
- quick preview and full interactive preview.

Undo history is session-local. Saved document state remains recoverable through
the draft and revision protections rather than persisting the entire undo
stack.

## Preview and export

Quick preview renders the current shot with placeholders for missing media.
Full preview starts at the first shot, applies ordered effects and timing, and
follows automatic or user-selected branches. Cycles are permitted during
interactive playback, while validation prevents missing targets.

Export produces one self-contained `.html` file containing only the current
Storyboard data and the media it references. Project URLs are resolved and
embedded during export; unrelated project assets are never included. The
in-app player and exported player share one renderer to prevent behavior drift.

## API surface

Provide authenticated, project-scoped endpoints for:

- listing and creating Storyboards;
- reading, renaming, moving, saving, and deleting one Storyboard;
- import/update dry run and confirmed apply;
- listing, saving, overwriting, and deleting templates;
- character profile/reference generation;
- shot direction and scene artwork generation;
- self-contained HTML export.

Every endpoint resolves project membership independently. Generation endpoints
accept a Storyboard ID and expected revision rather than trusting a complete
client-supplied board as the authority.

## Migration of current branch behavior

The existing reusable domain logic moves from `script-system` namespaces into
`storyboard-system` namespaces where it is Storyboard-owned. Script may retain
generic flow-reading utilities, but Storyboard-specific schemas, generation,
cast continuity, playback, components, API routes, local-storage keys, and
styles leave Script.

Existing browser-only shot drafts cannot be migrated reliably because they are
not enumerable across users and devices. On first launch, the new system may
offer a one-time import only when the active browser contains a recognizable
legacy key for the selected source Script. This compatibility path is optional
and must not remain a second persistence system.

## Error handling

- Read failures show a retryable file-level error without discarding drafts.
- Validation errors identify the field or branch that blocks save/preview.
- Generation failures retain old images and content.
- Source deletion leaves the Storyboard editable and marks the source as
  unavailable.
- Deleting a Storyboard confirms the exact filename and uses existing storage
  cleanup mechanisms.
- Export failure leaves the editor unchanged and can be retried.

## Testing

Automated coverage includes:

- schema validation, source reconciliation, preservation rules, and export;
- RLS and project/folder consistency database behavior;
- API authentication, authorization, CAS conflicts, atomic failures, and
  generation preservation;
- navigation state and Storyboard routing;
- editor tabs, undo/redo, templates, branches, drafts, preview, and error states;
- regression tests proving Script no longer imports or renders Storyboard
  editing components;
- end-to-end create, import, edit, reload, preview, update confirmation, and
  export flows.

## Explicit exclusions

- Character expressions and expression asset management.
- Dynamic weather and lighting.
- Cross-file or cross-folder branch links.
- Storyboard editing, summaries, or links in Script.
- Automatic background synchronization from Script.
