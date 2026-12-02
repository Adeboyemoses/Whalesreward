---
branch: app/finalize-leaderboard-wizard
linear: none
tier: medium
reviewed_head: 235aec079c063af478bd95815044e239fbdff42c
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

Redesigns `/admin/leaderboards/finalize` (and `/admin/leaderboards/finalize/confirm`) into a guided 4-stage finalization wizard while intentionally elevating review tier from `low` (file-path floor from `scripts/review/required-reviewers.sh`) to `medium` (`code-reviewer` + `integrity-reviewer`) because the screen surfaces live readiness and confirmation workflows:

- **Guided 4-Stage Stepper & Workspace Layout (`src/ui/admin/giveaway.tsx`):** Added `WizardStepper` (`<nav aria-label="Finalization progress">`) reflecting server-computed state across Stage 1 (Timing & server reviews), Stage 2 (Phone census & checks), Stage 3 (Prepare preview / revision), and Stage 4 (Confirm & save snapshot). Promoted Stage 3's preparation form and preview resumption card (`#step-prepare`) above `History` in the right rail (`<aside className="wr-wizard-rail">`) on `/finalize`, separated historical receipts, saved revisions, and provisional rankings below `.wr-wizard-archive`, and highlighted Stage 4 on `/confirm`.
- **Stage-Grouped Live Checklist (`src/ui/admin/checklist-outcomes.tsx`):** Organized `<LiveChecks>` (`<section aria-label="Finalization checklist">`) into Stage 1 (8 server/timing checks under `#step-reviews`) and Stage 2 (`phone_census` under `#step-phones`), keeping all 9 `<h4>` check rows as direct parents of `StatusPill`, values, reasons, and action links.
- **Scoped Wizard & Checklist Styles (`src/styles/app.css`):** Added token-only `.wr-admin-shell` wizard stepper, workspace grid, outcome left-border indicators, container-query responsive card stacking (`container-type: inline-size` / `@container (max-width: 480px)`), multi-line `.wr-pill` expansion (`height: auto; min-height: 28px`), mobile anchor `scroll-margin-top`, plus the two non-blocking P2 CSS fixes carried forward from PR #206 (`.wr-input.wr-invalid` border preservation and mobile submit width specificity).

Round 1 `code-reviewer` (`fbc0626`) flagged 1 P1 (narrow workspace/mobile `<StatusPill>` squeezing `<h4>` and fixed `28px` pill clipping) and 1 P2 (mobile anchor clearance below `.wr-mobile-topbar`); Round 1 `integrity-reviewer` returned `PASS` with 2 P2 suggestions (`stage2Done` strictness and `justSaved` Step 3 detail copy). All four items were resolved at `235aec079c063af478bd95815044e239fbdff42c`; Round 2 `code-reviewer` (`PASS`, `findings: []`) and Round 2 `integrity-reviewer` (`PASS`, `blocking: {P0: 0, SEC-HIGH: 0, INTEGRITY-P1: 0}`) signed off.

EM verification on `235aec0`: `pnpm check:identifiers` (26/26 across 881 files), `pnpm typecheck`, `pnpm lint` (0 errors, 4 pre-existing `<img>` warnings), `pnpm test` (120 files / 1,098 tests), and `pnpm build` all PASS; visual captures at `1440px`/`360px` verified clean; local `playwright.campaign-proof.config.ts` (`1/1`) and isolated `I-09` (`2/2`) passed on `fbc0626` (plus 91/94 across `leaderboards-{real,protocol}` and `giveaway-checklist-{real,r1,lease,protocol}`; local rapid-loop `I-46` rate-limit `429` verified unchanged and left to full CI `ci/e2e` gate).
