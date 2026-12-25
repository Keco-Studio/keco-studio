# Atomic Script Branch Membership Implementation Plan

**Goal:** Preserve saved branch topology when dialogue edits insert or remove physical table rows.

**Architecture:** Extend the existing atomic Document/derived-table RPC, not the initial Script generator. Capture ordered row IDs before each mutation and remap saved plot membership to the actual IDs afterward in the same transaction. Keep plot IDs, titles, and surviving edges intact. Reject ambiguous stale mappings rather than rebuilding topology from potentially inconsistent jump cells.

**Scope:** A guarded SQL migration and PostgreSQL-backed regression tests. Do not modify existing source documents or deployed libraries automatically. Existing incorrect routing cells require separate explicit recovery; this change must not reinterpret intentional graph edits.

## Steps

- [x] Reproduce insertion/deletion desynchronizing the saved plan using the real RPC in a disposable database: six initial failures, two unaffected cases passed.
- [x] Add a membership-only SQL helper and guarded RPC extensions, including legacy insert/delete. Existing source-backed content saves now use the origin transaction instead of a second client row writer.
- [x] Cover dialogue pairs, scene rows, action creation/removal, empty branches, legacy plans, rollback, and sibling Tables.
- [x] Verify persisted graphs after reloading, existing graph regressions, migration repeatability, and permissions.

## Verification Results

- Focused database, source-backed editor, and supplied original/edited text regressions: four suites, 40 tests passed.
- Related renderer, shared graph state, saved plans, source synchronization, history, and conversion regressions: 17 suites, 151 tests passed.
- Independent review found repeated identical lines became ambiguous when origin synchronization was required. Added failing duplicate-dialogue/narration regressions, preferred stable row identity with sibling-table text fallback, and re-reviewed the fix. Final combined verification: 22 suites, 211 tests passed.
- `npm run typecheck`, `npm run typecheck:api`, focused ESLint, and `git diff --check`: passed.
- Temporary PostgreSQL databases were removed after verification. The migration has not been applied to the application's database, and existing source/row/graph data has not been overwritten.
- Existing incorrect stored control targets remain a separate recovery task. They were not inferred to be intentional user edits, and their original cause has not been established by the membership regression.

## Validation

Run `SCRIPT_SYNC_TEST_POSTGRES_CONTAINER=supabase_db_keco-studio npm run test:unit -- --runInBand tests/unit/database/script-plot-plan-membership.test.ts`. The suite creates and drops its own disposable database; it never mutates the application's database. Normal unit runs skip this Docker-backed suite unless the environment variable is supplied.
