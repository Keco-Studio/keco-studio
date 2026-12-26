# Storyboard acceptance inside Script

Storyboard is one of the three exclusive views in the saved Script workspace:

```text
/script-system/:projectId/script/:libraryId?view=board
```

It retains the production Storyboard schema, revision checks, API routes,
private media paths, browser recovery drafts, preview, and export. Script remains
a source snapshot: after the first automatic board creation, later Script changes
are imported only through **Update from Script** and its confirmation dialog.

## Creation, reuse, and updates

On first entry, the workspace lists boards linked to the Script and creates one
only when the list has none. Creation is server-idempotent. If historical
duplicates exist, the newest `updated_at` board opens and older boards remain
untouched. Stage, shot, character, branch, media, and revision state persist on
the selected Storyboard.

Previously generated Script character portraits are reused by reference. The
Character position list shows the saved portrait; selecting a character displays
the same image on stage without generating another one. Links survive saving
and reload, and full preview / HTML export embed the linked portrait. Templates
exclude these source-specific portrait links along with other generated media.

Script edits do not silently alter dialogue or shots already on the board. An
explicit update previews added, removed, and changed source rows; cancellation
preserves the board, while confirmation synchronizes Script-owned content and
keeps compatible Storyboard-owned staging/media.

## Legacy URLs and recovery

- `/storyboard-system` redirects to `/script-system`.
- `/storyboard-system/:projectId` redirects to that project's Script workspace.
- `/storyboard-system/:projectId/:storyboardId` verifies the board, its linked
  Script, and Script-workspace membership before redirecting to the canonical
  `?view=board` URL.
- If the Storyboard is unlinked or its source Script is definitively unavailable,
  the legacy URL shows recovery guidance and a link to the project Script
  workspace. Transient verification failures remain retryable and are not
  misreported as missing data.

Acceptance also covers revision-conflict messaging, restoration of a namespaced
browser draft after reload, keyboard focus, `prefers-reduced-motion`, the 390 px
property drawer, and horizontal shot-strip scrolling. See
[`docs/script/acceptance.md`](../script/acceptance.md) for the complete focused
unit/API, type, lint, Playwright, and build commands and their environment
requirements.
