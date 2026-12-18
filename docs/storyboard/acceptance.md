# Storyboard acceptance

Storyboard is an independent Design tool. It owns its files, templates, generated
media, draft recovery, preview, and export. Script is a read-only source only when
the user explicitly imports or updates a saved Script snapshot.

Automated acceptance covers the following path:

1. Create a Storyboard inside a project folder from `Design → Storyboard`.
2. Select an accessible saved Script; raw documents and ordinary tables are not
   offered as sources.
3. Preview the import diff and confirm before any Storyboard file is changed.
4. Edit a shot, wait for the revision-aware save, reload, and recover the saved
   configuration.
5. Run the full overlay preview and follow a dialogue branch to its target shot.
6. Change the saved Script, preview an update, cancel without modifying the file,
   then confirm the update while preserving visual configuration.
7. Export a self-contained interactive `.html` file.

Run the browser acceptance against local Supabase and port 3001 with:

```bash
PLAYWRIGHT_PORT=3001 npx playwright test tests/e2e/specs/storyboard-system.spec.ts --workers=1
```

The database behavior suite separately verifies project/folder/source consistency,
revision conflicts, RLS, atomic import, and Storyboard-owned media paths.
