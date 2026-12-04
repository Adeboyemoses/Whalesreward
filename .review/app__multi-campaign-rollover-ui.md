---
branch: app/multi-campaign-rollover-ui
tier: medium
reviewed_head: 94167eb5928242e00b0b2fc955d8dacb12bb52ed
rounds: 2
builder: frontend-engineer
reviewers:
  code-reviewer: PASS
  integrity-reviewer: PASS
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0, INTEGRITY-P1-OPEN: 0}
dispatches: 4
plan:
  goal: add Admin Portal UI for multi-campaign rollover, Past campaigns list, campaign switchers, and read-only archived results & audit inspection
  files: src/client/admin-giveaway-api.ts, src/client/admin-giveaway-api.test.ts, src/ui/admin/{settings,settings-giveaway,leaderboards,giveaway,giveaway-audit}.tsx, tests/e2e/multi-campaign-rollover.spec.ts
  approach: expose api.campaigns() and campaign_archived messaging, add Start new campaign CTA and Past campaigns ArchivedCampaignsTable on Settings plus ?mode=new rollover form with Campaign name field, add Campaign selectors and read-only archived guards across Leaderboards, Finalize, Confirm, and Immutable Audit Trail, and scope giveaway:draft state by campaignId
  tests: unit test for api.campaigns() and campaign_archived mapping plus real-DB Playwright end-to-end rollover suite across desktop and mobile viewports
  risks: stale giveaway:draft or snapshot state leaking across campaigns after rollover, accidental mutations on archived campaigns, regressions in existing P-28 timing or P-29/P-30 finalization flows
invariants: [I-22, I-44, I-45, I-46]
p1: []
tickets: []
---
Implemented P-31 Admin Portal multi-campaign rollover UI across Settings, Leaderboards, Finalize Leaderboard, and Immutable Audit Trail (`api.campaigns()`, `campaign_archived` copy, `?mode=new` rollover form with custom campaign name, shared `ArchivedCampaignsTable`, campaign switchers, and read-only archived enforcement).
Round 1 independent reviews at `4094492`: `integrity-reviewer` PASS (3 `[P2]`); `code-reviewer` CHANGES-REQUESTED (1 `[P1]` cross-campaign `giveaway:draft` leakage, 2 `[P2]` switcher reset and `Past campaigns` extraction).
Fixed all Round 1 findings in `94167eb` (`draftCampaignId` scoping on `GiveawayPage`/`GiveawayAuditPage`, clearing `giveaway:draft` on rollover confirm, shared `ArchivedCampaignsTable`, and same-session E2E check); Round 2 `code-reviewer` and `integrity-reviewer` both PASS at `94167eb` with 0 blocking findings (residual `[P2]` notes on `<Link>`-based cross-campaign navigation edge cases noted, non-blocking).
Verified on `94167eb`: `check:identifiers` (886 tracked files), `typecheck`, `lint` (0 errors, 4 existing `<img>` warnings), `test` (120/120 files, 1100 tests), `build`, and real-DB Playwright E2E (`multi-campaign-rollover.spec.ts`, `leaderboards-real.spec.ts`, `campaign-timing-real.spec.ts`: 25/25 desktop, 1/1 mobile `attendant`).
