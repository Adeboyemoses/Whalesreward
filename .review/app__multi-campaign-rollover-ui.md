---
branch: app/multi-campaign-rollover-ui
tier: high
reviewed_head: 9748be25abc556798fae9101afe75d3624ff7dc5
rounds: 3
builder: frontend-engineer
reviewers:
  code-reviewer: PASS
  security-reviewer: PASS
  integrity-reviewer: PASS
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0, INTEGRITY-P1-OPEN: 0}
dispatches: 7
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
Fixed all Round 1 findings in `94167eb` (`draftCampaignId` scoping, clearing `giveaway:draft` on rollover confirm, shared `ArchivedCampaignsTable`, same-session E2E); Round 2 `code-reviewer` and `integrity-reviewer` both PASS at `94167eb` (0 blocking).
Round 3 (`high` tier after fixing `urlCampaignId` scoping in `9748be2` for `giveaway-checklist-real.spec.ts:753` and gating `draftOwnerId` in `giveaway-audit.tsx`): `code-reviewer`, `security-reviewer`, and `integrity-reviewer` all PASS at `9748be2` (`0` blocking; 1 non-blocking `[INTEGRITY-P2]` on cross-session `prepare()` spreading `savedCampaignId`).
Verified on `9748be2`: `check:identifiers` (886 tracked files), `typecheck`, `lint` (0 errors, 4 existing `<img>` warnings), `test` (120/120 files, 1100 tests), `build`, and real-DB Playwright E2E (`giveaway-checklist-real.spec.ts`, `multi-campaign-rollover.spec.ts`, `leaderboards-real.spec.ts`: 27/27 `desktop`, 15/15 `attendant`).
