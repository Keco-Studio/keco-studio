# Dialogue edits and branch membership

The initial Script converter and the dialogue editor are separate paths. Editing narration or dialogue must update the saved plot-to-row membership without generating a new branch graph from table routing cells.

## Database upgrade

Apply `supabase/migrations/20261225150000_atomic_script_plot_membership.sql` through the normal migration workflow, after the existing Script dialogue/scene migrations. Deploy it before the updated dialogue editor. No existing documents, dialogue rows, or routing values are rewritten by applying this migration.

The migration extends these existing transactions:

- `replace_document_with_markdown_and_sync_tables`, including calls through `replace_document_with_markdown_and_sync_origin_script`.
- `insert_script_dialogue_block` and `delete_script_dialogue_block`, used for empty dialogue drafts and existing row-based deletion.

Before mutating rows, each transaction locks the library and captures its saved plan and ordered physical row IDs. After mutation, it remaps membership against the actual resulting IDs, including IDs generated inside PostgreSQL. Node IDs, titles, and edges between surviving nodes remain unchanged. New action rows inherit their speech row's branch; inserted dialogue inherits its insertion anchor's branch. Deleting all rows of a plot removes that plot and its incident edges, without merging other endings.

Existing source-backed dialogue saves use origin synchronization, rather than saving the source first and then creating action rows in a separate client request. Their undo/redo commands use that same transaction. Edit mapping prefers stable row identity, so repeated identical dialogue or narration does not make the origin Script ambiguous; sibling Tables with different row IDs retain unique-text matching.

## Existing inconsistent data

Plans whose story IDs encode physical row UUIDs can recover membership from surviving IDs even when a previous edit left the row count stale. A legacy positional plan with a mismatched count, or a row-encoded plan with no surviving row anchors, cannot be safely remapped. The transaction must reject that operation and roll back source and row changes instead of inventing topology.

This migration deliberately does not repair incorrect pre-existing `Jump` / `Option_Next` targets or incorrect saved plot edges. Recover those separately from a confirmed source version; do not overwrite intentional structure edits automatically.

## Regression tests

Run the real SQL RPCs in a disposable database on an existing local PostgreSQL container:

```sh
SCRIPT_SYNC_TEST_POSTGRES_CONTAINER=supabase_db_keco-studio npm run test:unit -- --runInBand tests/unit/database/script-plot-plan-membership.test.ts
```

The suite creates and drops its own database; it does not write to the application's database. Minimal authorization/document-replacement dependencies are supplied by the fixture; row mutations, SQL migrations, membership remapping, and the reloaded graph builder are real. Without the environment variable, this Docker-backed suite is skipped.

The supplied original and edited bus-stop scripts are also covered by `src/lib/services/scriptTextConversion.rainyBranches.test.ts`: both must compile deterministically to five plots, four choice edges, and three independent endings without calling an LLM.
