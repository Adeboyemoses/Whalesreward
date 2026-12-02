---
branch: app/finalize-leaderboard-tabs
linear: none
tier: medium
reviewed_head: 6d5471701d791fed9b90f84a17357e64144e7525
rounds: 2
builder: em
reviewers:
  code-reviewer: PASS
  integrity-reviewer: PASS
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0, INTEGRITY-P1-OPEN: 0}
dispatches: 4
invariants: [I-09, I-11, I-45, I-46, I-47]
p1: []
tickets: []
---

Restructures `/admin/leaderboards/finalize` (and `/admin/leaderboards/finalize/confirm`) into a 2-space + 4-step tabbed Finalize Leaderboard flow while elevating review tier from `low` (file-path floor from `scripts/review/required-reviewers.sh`) to `medium` (`code-reviewer` + `integrity-reviewer`) because the screen surfaces live finalization and confirmation controls:

- **Top-Level 2-Space Switcher & Auto-Transitions (`src/ui/admin/giveaway.tsx`):** Split the page into **Finalize campaign** and **Certified winners & audit trail** top-level views (`<div role="tablist" aria-label="Finalize leaderboard views">`), auto-switching to `Certified winners & audit trail` when a snapshot/revision saves or an unchanged reconciliation receipt is recorded while forcing Step 4 active in `confirmView` (`/finalize/confirm`). Added shared WAI-ARIA `ArrowLeft`/`ArrowRight`/`Home`/`End` roving keyboard focus across all `role="tablist"` bars.
- **Focused 4-Step Tabbed Wizard (`src/ui/admin/giveaway.tsx`, `src/ui/admin/checklist-outcomes.tsx`):** Extended `LiveChecks` with `stage?: "all" | "reviews" | "phones"` so Step 1 displays only campaign timing, readiness counts/blockers, and the 8 non-phone checks (`Timing & server reviews`); Step 2 displays only `phone_census` plus manager/census controls; Step 3 shows readiness jump blockers, the preparation form, and a collapsible provisional live ranking; and Step 4 highlights snapshot confirmation, frozen ranking, and **Preparation audit details** (`Live checks vs. prepared` with all 9 live vs. stored checks side-by-side, `Exclusions & ranking changes`, and `Frozen timing & evidence`).
- **Certified Winners & Lazy Immutable Audit Trail (`src/ui/admin/giveaway.tsx`, `src/styles/app.css`):** Kept **Certified winners** (`Final snapshot ranking`, summary, category filter) primary and tucked read-only compliance evidence (`Reconciliation & checklist`, `Exclusions & ranking changes`, `Source purchases`) inside `<section aria-label="Immutable audit trail">` sub-tabs that mount lazily per active tab. Styled cleanly under `.wr-admin-shell` using existing design tokens (`tokens.css`) and `>= 48px` mobile controls.
- **Playwright E2E Navigation Updates (`tests/leaderboards/helpers.ts`, `tests/e2e/leaderboards-real.spec.ts`, `tests/e2e/giveaway-checklist-real.spec.ts`):** Added required tab clicks across `prepare()`, Step 1/Step 2/Step 3 checks, history pagination, and post-reload unchanged reconciliation assertions with zero relaxed or skipped assertions.

Round 1 `code-reviewer` (`7019fe2`) flagged 1 P1 (missing `key={activeSnapshotId}` on paged audit children in `CertifiedResultsWorkspace`) and 1 P2 (disabled Step 1–3 tabs during `confirmView`); Round 1 `integrity-reviewer` returned `PASS` with the same `key={activeSnapshotId}` P2 suggestion. Both items were fixed at `6d5471701d791fed9b90f84a17357e64144e7525`; Round 2 `integrity-reviewer` (`PASS`, `findings: []`) and Round 2 `code-reviewer` (`PASS`, `blocking: {P0: 0, SEC-HIGH: 0, INTEGRITY-P1: 0}`, 1 non-blocking P2 copy edge case for non-`sales` empty reconciliation before snapshot save) signed off.

EM verification on `6d54717`: `pnpm check:identifiers` (26/26 across 881 files), `pnpm typecheck`, `pnpm lint` (0 errors, 4 pre-existing `<img>` warnings), `pnpm test` (120 files / 1,098 tests), and `pnpm build` all PASS. On `7019fe2`, visual captures (`1440px`/`390px`/`360px`) verified clean, and local Docker `whr_e2e` Playwright specs passed `62/62` (`leaderboards-real`, `giveaway-checklist-real`, `giveaway-checklist-lease`) plus `1/1` (`playwright.campaign-proof.config.ts`) before the 2-file cursor-key & disabled-button fix (`6d54717`), with the full CI `ci/e2e` suite verifying final head.
