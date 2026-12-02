---
branch: app/admin-ui-polish
linear: none
tier: low
reviewed_head: 3c100a681f398f89be2d453a4ef2edc7e2fb66be
rounds: 2
builder: em
reviewers:
  code-reviewer: PASS
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0}
dispatches: 2
invariants: []
p1: []
tickets: []
---

Polishes the entire Admin Portal UI beyond the initial hi-fi admin boards without altering vendored design tokens (`src/styles/design-system/*`), server APIs, or the Attendant PWA:

- **Dropdown chevrons & form markup (`src/ui/admin/station-common.tsx`, `src/ui/admin/portal.tsx`):** Restored Lucide `ChevronDown` indicators (`aria-hidden="true"`, `strokeWidth={1.75}`) inside `SelectField` (`.wr-select-wrap`) across Station management and refactored raw `Management` role, status, and reason fields in `portal.tsx` to explicit `<div className="wr-field"><label className="wr-label" htmlFor="admin-manage-...">` bindings with `.wr-select-wrap` chevrons.
- **Station spacing & Admin Portal CSS polish (`src/styles/station.css`, `src/styles/app.css`):** Scoped comprehensive Admin Portal layout, typography, spacing, border contrast, focus outline, textarea, toolbar, KPI, table, key-value list, and mobile (`<= 900px`, `>= 48px` tap targets / `16px` inputs) refinements strictly under `.wr-admin-shell`; removed the desktop `-48px` negative-margin overlap on `.wr-report-export`; fixed `.wr-overview-customer .wr-sub` multi-line stacking; aligned `Sales breakdown` heading and segmented controls.

Round 1 `code-reviewer` (`88cfec4`) flagged 1 P0 (`--space-7` undefined token on `.wr-main`), 2 P1s (`#cbd5e1` / `outline: none` contrast and focus-ring regression; `width: 100%` overriding `align-self: flex-start` on standalone `.wr-btn`), and 1 P2 (`.wr-report-grouping` alignment). All four findings were fixed at `3c100a681f398f89be2d453a4ef2edc7e2fb66be`; Round 2 `code-reviewer` verified all fixes and returned `PASS` with `blocking: {P0: 0, SEC-HIGH: 0, INTEGRITY-P1: 0}` (two non-blocking CSS P2 follow-ups noted for the next PR).

EM verification on `3c100a6`: `pnpm check:identifiers` (26/26 across 881 files), `pnpm typecheck`, `pnpm lint` (0 errors, 4 pre-existing `<img>` warnings), `pnpm test` (120 files / 1,098 tests), and `pnpm build` all PASS; desktop (`1440px`) and mobile (`390px`) Playwright visual captures verified on `3c100a6` (on top of `172/172` and `46/46` serial local Docker `whr_e2e` admin E2E runs on `88cfec4`).
