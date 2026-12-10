# System Designer Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an isolated, locally persisted System Designer demo that covers the PRD's subsystem, dependency, template, and creation flows without changing the existing Game Design System product.

**Architecture:** Add a dedicated `/system-designer` product route and feature folder. A pure domain module owns state transitions and selectors, a versioned storage adapter owns browser persistence, and focused React components render the library, detail tabs, creation wizard, and dialogs.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, CSS Modules, Jest, Testing Library, browser localStorage.

**Spec:** `docs/superpowers/specs/2026-12-10-system-designer-demo-design.md`

## Global Constraints

- Keep the existing `/game-design-systems` route, `System` navigation entry, components, services, and storage unchanged.
- Store demo data only under `keco.system-designer.demo.v1`.
- Do not add database migrations, API endpoints, third-party graph libraries, or Agent backend integration.
- System Designer must have a distinct route, navigation state, domain types, and component tree.
- Use seeded English demo copy consistent with the existing product UI and the requested `System Designer` label.

---

### Task 1: Domain State and Local Persistence

**Files:**
- Create: `src/features/system-designer/model.ts`
- Create: `src/features/system-designer/demoData.ts`
- Create: `src/features/system-designer/storage.ts`
- Test: `tests/unit/system-designer/model.test.ts`
- Test: `tests/unit/system-designer/storage.test.ts`

**Interfaces:**
- Produces: `SystemDesignerState`, `SystemRecord`, `SystemTemplate`, `SystemDraft`, `createSystem`, `updateSystem`, `deleteSystem`, `finalizeSystem`, `createTemplate`, `importTemplate`, `applyBaseSystem`, `selectInboundReferences`, `filterSystems`, `readSystemDesignerState`, and `writeSystemDesignerState`.
- Consumes: browser `Storage` only through the storage adapter.

- [ ] **Step 1: Write failing model tests** for filtering by name/type, inbound-reference derivation, finalized-base inheritance, delete cleanup, template snapshot/import, and duplicate-name validation.
- [ ] **Step 2: Run model tests and verify they fail** with missing module errors using `npm test -- --runInBand tests/unit/system-designer/model.test.ts`.
- [ ] **Step 3: Implement domain types, deterministic seeded data, selectors, and immutable state transitions** with no React or browser imports in `model.ts`.
- [ ] **Step 4: Run model tests and verify they pass**.
- [ ] **Step 5: Write failing storage tests** for empty storage, valid round trip, malformed JSON, wrong schema version, and write failures.
- [ ] **Step 6: Implement the versioned localStorage envelope** using key `keco.system-designer.demo.v1`, returning seeded state on invalid reads and a typed result on writes.
- [ ] **Step 7: Run both domain suites and verify they pass**.

### Task 2: Product Navigation and Dedicated Route

**Files:**
- Create: `src/lib/system-designer/isSystemDesignerPath.ts`
- Create: `src/app/(dashboard)/system-designer/page.tsx`
- Modify: `src/lib/create-map/productNavigation.ts`
- Modify: `src/lib/utils/routeParams.ts`
- Modify: `src/components/layout/LeftNav.tsx`
- Modify: `src/components/layout/DashboardLayout.tsx`
- Modify: navigation expectations under `tests/unit/layout`, `tests/unit/keco-101`, `tests/unit/script-system`, and `tests/unit/keco-admin`
- Test: `tests/unit/system-designer/navigation.test.tsx`

**Interfaces:**
- Consumes: `SystemDesignerPage` from Task 5.
- Produces: `systemDesigner` product navigation state and `/system-designer` destination.

- [ ] **Step 1: Write the failing navigation test** asserting route parsing, independent active state, both `System` and `System Designer` controls, and dedicated Dashboard chrome.
- [ ] **Step 2: Run focused navigation tests and verify the new assertions fail**.
- [ ] **Step 3: Add the route matcher and product-navigation item**, excluding `/system-designer` from Studio and mapping the new destination.
- [ ] **Step 4: Add a distinct relationship-node icon and `System Designer` button after the existing `System` button** without renaming or removing the existing entry.
- [ ] **Step 5: Update Dashboard chrome and route parsing**, then update existing exact navigation-state and control-order expectations.
- [ ] **Step 6: Run all focused navigation suites and verify they pass**.

### Task 3: Library, Filtering, and Empty States

**Files:**
- Create: `src/features/system-designer/SystemLibrary.tsx`
- Create: `src/features/system-designer/SystemDesigner.module.css`
- Test: `tests/unit/system-designer/SystemLibrary.test.tsx`

**Interfaces:**
- Consumes: state selectors from Task 1 and callbacks supplied by `SystemDesignerPage`.
- Produces: scope/search/category selection, system selection, manual-create, Agent-import, template-import, reset-demo, and mobile drawer events.

- [ ] **Step 1: Write failing component tests** for the three scopes, live name/type search, category filter, reference-count badge, selected-row state, top and bottom create buttons, and empty search result.
- [ ] **Step 2: Run the library test and verify it fails**.
- [ ] **Step 3: Implement the accessible library panel** with scope tabs, filters, cards, action menu, and responsive drawer styles.
- [ ] **Step 4: Run the library tests and verify they pass**.

### Task 4: Creation Wizard and Template Import

**Files:**
- Create: `src/features/system-designer/SystemWizard.tsx`
- Create: `src/features/system-designer/TemplateImportDialog.tsx`
- Test: `tests/unit/system-designer/SystemWizard.test.tsx`

**Interfaces:**
- Consumes: `SystemDraft`, system categories, finalized base candidates, dependency candidates, and templates from Task 1.
- Produces: completed `SystemDraft` through `onCreate`, or cancellation through `onCancel`.

- [ ] **Step 1: Write failing wizard tests** covering name gating, four steps, four rule sections, dependency purposes, finalized-only base selection, review summary, Agent entry at Rules, and template entry at Relationships.
- [ ] **Step 2: Run the wizard suite and verify it fails**.
- [ ] **Step 3: Implement the four-step modal wizard** with mode-specific starting steps, editable prefills, duplicate-name feedback, and review cards.
- [ ] **Step 4: Implement template selection and preview**, passing the chosen snapshot into the same wizard.
- [ ] **Step 5: Run the wizard tests and verify they pass**.

### Task 5: Details, Rules, Relationships, and Template Actions

**Files:**
- Create: `src/features/system-designer/SystemDetail.tsx`
- Create: `src/features/system-designer/DependencyView.tsx`
- Create: `src/features/system-designer/SystemDialogs.tsx`
- Create: `src/features/system-designer/SystemDesignerPage.tsx`
- Test: `tests/unit/system-designer/SystemDesignerPage.test.tsx`

**Interfaces:**
- Consumes: all domain transitions and storage functions from Task 1 plus library/wizard components from Tasks 3–4.
- Produces: the complete page mounted by `/system-designer`.

- [ ] **Step 1: Write failing integration tests** for seeded selection, direct overview/rule editing, save/cancel, dirty navigation guard, finalize, list/graph relationships, save-as-template, share/copy, referenced-delete warning, storage persistence, reset, and write-error banner.
- [ ] **Step 2: Run the page suite and verify it fails**.
- [ ] **Step 3: Implement the detail header and four tabs**, including draft/final badges, project/type/modified metadata, edit/save/cancel, and action availability.
- [ ] **Step 4: Implement dependency list and simplified graph views** with derived inbound links and accessible node labels.
- [ ] **Step 5: Implement template/share/delete dialogs**, including referenced-system names and dependency cleanup confirmation.
- [ ] **Step 6: Compose the page state machine**, initialize from storage, persist successful transitions, retain in-memory state on write failure, and guard dirty navigation.
- [ ] **Step 7: Run the page suite and verify it passes**.

### Task 6: Visual Polish, Accessibility, and Regression Verification

**Files:**
- Modify: `src/features/system-designer/SystemDesigner.module.css`
- Modify: tests created in Tasks 2–5 where accessibility regressions are found

**Interfaces:**
- Consumes: completed page components.
- Produces: responsive, keyboard-usable demo and final verification evidence.

- [ ] **Step 1: Verify keyboard labels, tab roles, modal focus targets, disabled-action descriptions, and visible focus styles** in the component tests.
- [ ] **Step 2: Finish responsive CSS** for the library drawer, stacked detail cards, wizard columns, dependency graph, and 1280px/768px layouts.
- [ ] **Step 3: Run focused tests** with `npm test -- --runInBand tests/unit/system-designer tests/unit/layout/leftnav-wiring.test.ts tests/unit/layout/leftnav-design-group.test.tsx tests/unit/keco-101/keco-101-wiring.test.ts tests/unit/script-system/leftnav-script-wiring.test.ts tests/unit/level-design/navigation.test.tsx tests/unit/keco-admin/keco-admin-navigation.test.ts tests/unit/game-design-system-navigation.test.ts`.
- [ ] **Step 4: Run type checking** with `npm run typecheck` and fix only failures caused by this branch.
- [ ] **Step 5: Run lint on touched source and test files** with `npx eslint src/features/system-designer src/lib/system-designer src/lib/create-map/productNavigation.ts src/lib/utils/routeParams.ts src/components/layout/LeftNav.tsx src/components/layout/DashboardLayout.tsx 'src/app/(dashboard)/system-designer/page.tsx' tests/unit/system-designer`.
- [ ] **Step 6: Run `npm run build`** and record any unrelated baseline failure separately.
- [ ] **Step 7: Inspect `git diff --check`, `git status`, and the final diff** to confirm the existing GDS and the user's pre-existing modified files were not changed.
