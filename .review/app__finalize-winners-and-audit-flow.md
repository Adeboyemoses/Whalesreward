---
branch: app/finalize-winners-and-audit-flow
linear: none
tier: medium
reviewed_head: 7350327bd26d98b85ed2e36dd66ade4f881c9fc4
rounds: 2
builder: em
reviewers:
  code-reviewer: PASS
  integrity-reviewer: PASS
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0, INTEGRITY-P1-OPEN: 0}
dispatches: 4
invariants: [I-09, I-11, I-42, I-43, I-44, I-45, I-46, I-47]
p1: []
tickets: []
---

Redesigns the Finalize Leaderboard workflow (`Finalize campaign` Step 3→4 transition & two-stage acceptance, reordered `Certified winners & audit trail` cards, and a dedicated `/admin/leaderboards/finalize/audit` page), elevating review tier from `low` (file-path floor via `scripts/review/required-reviewers.sh`) to `medium` (`code-reviewer` + `integrity-reviewer`) because the flow surfaces live finalization preparation, confirmation locking, and certified winner/audit presentation:

- **Step 3 Prepared Ranking & Step 4 Accept/Publish Gate (`src/ui/admin/giveaway.tsx`):** Preparing a snapshot (`Prepare snapshot preview` / `Prepare detailed revision`) now stays on Step 3 and reveals `Prepared preview summary` (`SnapshotKpis`) plus `Provisional live ranking` (`FrozenRanking` with category filtering) and an explicit `Accept ranking` button to advance to Step 4 (`/admin/leaderboards/finalize/confirm`). Step 4 presents `Review & confirm summary` with a 3-step workflow summary strip, `SnapshotKpis`, preview metadata, and a two-stage confirmation gate requiring `Accept data` (`aria-pressed`) before unlocking `Publish data`, which saves the immutable snapshot/revision and lands on `Certified winners & audit trail` (`?tab=results`). Unchanged reconciliation receipts route to `/admin/leaderboards/finalize/audit` with `snapshotId` and `reconciliationId`.
- **Reordered Certified Winners Space & Visual Polish (`src/ui/admin/giveaway.tsx`, `src/ui/admin/giveaway-common.tsx`, `src/ui/admin/giveaway-results.tsx`, `src/styles/app.css`):** `CertifiedResultsWorkspace` renders cards in Earl's requested order: (1) `Rankings snapshot` (`SnapshotKpis` summary metrics only, with revision reason and lineage moved off to the audit page), (2) `Certified winners` (`Final snapshot ranking` with category filter toolbar and rank badges while preserving `Shared rank` tie honesty), (3) `Snapshot and revision history` (upgraded `.wr-history-card` items + selector + cursor pager), and (4) `Immutable audit trail` callout card linking to `/admin/leaderboards/finalize/audit`.
- **Dedicated Immutable Audit Trail Page (`src/ui/admin/giveaway-audit.tsx`):** Added `/admin/leaderboards/finalize/audit` (`GiveawayAuditPage`) featuring `Snapshot evidence & lineage` (snapshot selector, prominent revision/reconciliation reason callout box, two-column `Saved campaign timing` + `Saved evidence and lineage`), a redesigned single-row scrollable 3-tab compliance workspace (`Reconciliation & checklist`, `Exclusions & ranking changes`, `Source purchases`) preserving `reconciliationHistorySelection`, `sales`/`audit` permission gates, and `activeSnapshotId`-keyed child cursors, plus the `Refresh current readiness` utility bar.
- **Playwright E2E Coverage (`tests/leaderboards/helpers.ts`, `tests/e2e/leaderboards-real.spec.ts`, `tests/e2e/giveaway-checklist-real.spec.ts`):** Updated helpers and assertions to verify Step 3 ranking disclosure -> `Accept ranking` -> Step 4 `Accept data` -> `Publish data`, `Reason:` omission on `Rankings snapshot`, immutable revision history + dedicated `/audit` page navigation, unchanged reconciliation across reload, lost-response retry, stale confirmation rejection, and `Accept data` + `Publish data` disablement when live readiness becomes blocked.

Round 1 `code-reviewer` (`cb7b775`) returned `PASS` with 3 `[P2]` findings (CSS `.wr-audit-trail-panel` overriding `.wr-two-col` on `#panel-confirm-checks`, `snapshotsResult` errors not surfaced in `GiveawayAuditPage`, and `Discard & re-prepare`/`Keep reviewing` leaving `draft.message` set); Round 1 `integrity-reviewer` (`cb7b775`) returned `PASS` (`findings: []`). All 3 `[P2]` items were fixed in `7350327bd26d98b85ed2e36dd66ade4f881c9fc4`; Round 2 `code-reviewer` (`PASS`, `findings: []`) and Round 2 `integrity-reviewer` (`PASS`, `findings: []`) signed off cleanly.

EM verification on final code head `7350327bd26d98b85ed2e36dd66ade4f881c9fc4`: `pnpm check:identifiers` (26/26 across 882 tracked files), `pnpm typecheck`, `pnpm lint` (0 errors, 4 pre-existing `<img>` warnings), `pnpm test` (full unit/timing suite), `pnpm build`, real-DB Docker `whr_e2e` Playwright specs (`62/62` across `leaderboards-real.spec.ts`, `giveaway-checklist-real.spec.ts`, and `giveaway-checklist-lease.spec.ts`), and `playwright.campaign-proof.config.ts` (`1/1`) all PASS. Visual captures (`1440px`/`390px`/`360px` of `E03` and `E04`) inspected clean with zero overflow and `>= 48px` mobile controls.
