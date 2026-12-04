---
branch: core/multi-campaign-rollover
tier: high
reviewed_head: fd2ae414d3961df87bd892da715ce9222fe9d1e3
rounds: 1
builder: backend-engineer
reviewers:
  code-reviewer: PASS
  security-reviewer: PASS
  integrity-reviewer: PASS
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0, INTEGRITY-P1-OPEN: 0}
dispatches: 3
plan:
  goal: enable multi-campaign rollover after finalization while keeping archived campaigns immutable and browsable
  files: docs/engineering/**, prisma/**, src/shared/contracts/**, src/server/modules/{settings,giveaway}/**, src/app/api/admin/giveaway/campaigns/**, src/client/admin-settings-api.ts, scripts/ops/person.mjs, tests/**
  approach: replace uq_campaign_station with partial unique index WHERE archived_at IS NULL, enforce archive-on-finalized-only and immutable-once-archived DB triggers, add launch/start > prior cutoff guard, archive prior campaign atomically on rollover create, scope generation bumps and person invalidations to active campaign, guard archived writes with 409 campaign_archived, add GET /api/admin/giveaway/campaigns
  tests: real-Postgres multi-campaign rollover tests covering unfinalized create block, window-overlap 422, atomic archival + DB immutability triggers, custom name audit, archived write blocks vs intact read paths, and campaign 2 settlement isolation
  risks: DB trigger and audit-schema regressions, overlap between sequential campaign purchase windows, breaking existing P-28 settings or campaign_created audit invariants
invariants: [I-22, I-41, I-45, I-46]
p1: []
tickets: []
---
Implemented P-31 multi-campaign rollover after finalization (`uq_campaign_station_active`, `archived_at` immutability triggers, `campaign_window_overlap` 422, atomic archival on successor create, `409 campaign_archived` write guards, `GET /api/admin/giveaway/campaigns`, `AdminSettingsApi` rollover support, specs/decisions, and PostgreSQL integration coverage).
Round 1 independent reviews (code, security, integrity) at `fd2ae41`: all PASS with 0 blocking findings.
Note: `code-reviewer` logged 1 [P2] noting 3 client unit-test fixture files updated for `archivedAt`/`archivedCampaigns` beyond `plan.files` (`plan:` left immutable per `.review/README.md`).
Verified on `fd2ae41`: `prisma validate`, `check:identifiers`, `typecheck`, `lint` (0 errors, 4 existing `<img>` warnings), `test` (120/120 files, 1099 tests), `build`, `test:integration` (90/90 files, 1630 tests on `whr_test`), and `test:time` (3/3 x 2 timezones).
