---
branch: core/multi-campaign-rollover
tier: high
reviewed_head: 0000000
rounds: 0
builder: backend-engineer
reviewers:
  code-reviewer: PENDING
  security-reviewer: PENDING
  integrity-reviewer: PENDING
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0, INTEGRITY-P1-OPEN: 0}
dispatches: 0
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
Pre-implementation plan committed.
