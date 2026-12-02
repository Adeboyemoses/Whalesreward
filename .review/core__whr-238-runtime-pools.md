---
branch: core/whr-238-runtime-pools
linear: WHR-238
tier: high
reviewed_head: 3b91638ccc7c0dfa1d7fec50c0babc6cc93c4b84
rounds: 2
builder: em
reviewers:
  code-reviewer: PASS (round 2)
  security-reviewer: PASS (round 2)
  integrity-reviewer: PASS (round 2)
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0, INTEGRITY-P1-OPEN: 0}
dispatches: 6
plan:
  goal: consolidate the 4 non-mail background pg.Pools into one ref-counted pool and unify SIGTERM/SIGINT graceful shutdown across all 5 runtime loops
  files: src/server/lib/background-runtime.ts, src/server/lib/background-runtime.test.ts, src/server/modules/cards/runtime.ts, src/server/modules/cards/runtime.test.ts, src/server/modules/reports/runtime.ts, src/server/modules/corrections/runtime.ts, src/server/modules/duplicates/runtime.ts, src/server/modules/admin-access/mail-runtime.ts
  approach: introduce src/server/lib/background-runtime.ts with a lazy ref-counted shared pg.Pool (max 3, bounded timeouts, redacted background.pool_failed log) for cards/reports/corrections/duplicates and a single idempotent SIGTERM/SIGINT coordinator that drains all registered loops in parallel before forwarding the signal once to prior Next.js/process listeners; keep admin-access/mail-runtime.ts on its own isolated max-2 pool (T-16) while registering its drain and email.loop_shutdown logging with the unified coordinator
  tests: unit tests in src/server/lib/background-runtime.test.ts (shared max-3 pool ref-counting and close-on-last-release, parallel SIGTERM/SIGINT draining before prior listener, idempotent repeated signals, listener restoration on unregister, redacted pool error logging), updated cards/runtime.test.ts assertions for shared pool max-3, plus unchanged mail-runtime.test.ts and correction-runtime.test.ts
  risks: shared background pool (max 3) and mail pool (max 2) must stay isolated from request/health pools; test harnesses that clear process signal listeners between cases require coordinator re-attachment checks; loop.stop() must release pool/task handles cleanly without skipping prior Next.js shutdown handlers
invariants: [I-52]
p1: ["fixed in round 2: added background.pool_failed to logger.ts allowlist and expanded background-runtime unit tests"]
tickets: []
---

Consolidates the 4 non-mail background `pg.Pool`s (`cards`, `reports`, `corrections`, `duplicates`) into a single lazy ref-counted pool (`max: 3`, reducing max DB connections per web instance from 22 to 17) and unifies `SIGTERM`/`SIGINT` graceful shutdown across all 5 runtime loops via `src/server/lib/background-runtime.ts`. `admin-access/mail-runtime.ts` keeps its isolated `max: 2` pool (`T-16`) while registering its drain and `email.loop_shutdown` telemetry with the shared coordinator.

Round 1: `security-reviewer` (`LOW`) and `integrity-reviewer` (`PASS` with 1 `P1` + 2 `P2`s) and `code-reviewer` (`FAIL` with 2 `P1`s + 2 `P2`s) flagged that `"background.pool_failed"` was missing from the closed `events` allowlist in `src/server/lib/logger.ts`, that `deadline` fired `onTimeout` on already-settled tasks, that late-added signal listeners between registrations weren't captured, and that `background-runtime.test.ts` needed tests for `SIGINT`, listener-wipe re-attachment, timeout/rejection exits, and real `createLogger` projection.

Round 2 (`3b91638`) resolved all findings: added `"background.pool_failed"` to `src/server/lib/logger.ts` (outside the original `plan.files`, left immutable per the `WHR-231` precedent), tracked unsettled tasks in `pending` for `onTimeout`, invoked `entry.stop()` synchronously, captured late-added listeners, and expanded `background-runtime.test.ts`. All three reviewers re-reviewed fresh at `3b91638` and returned `PASS` with zero findings.

EM verification on `3b91638`: `pnpm check:identifiers` (26/26 across 880 files), `pnpm typecheck`, `pnpm lint` (0 errors, 4 pre-existing `<img>` warnings), `pnpm test` (119 files / 1,095 unit+timing tests), and `pnpm build` all PASS. Local Docker daemon was unavailable during this session; Postgres integration and E2E run in PR CI.
