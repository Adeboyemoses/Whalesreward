---
branch: core/whr-238-runtime-pools
linear: WHR-238
tier: high
reviewed_head: PENDING
rounds: 1
builder: em
reviewers:
  code-reviewer: PASS
  security-reviewer: PASS
  integrity-reviewer: PASS
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0, INTEGRITY-P1-OPEN: 0}
dispatches: 0
plan:
  goal: consolidate the 4 non-mail background pg.Pools into one ref-counted pool and unify SIGTERM/SIGINT graceful shutdown across all 5 runtime loops
  files: src/server/lib/background-runtime.ts, src/server/lib/background-runtime.test.ts, src/server/modules/cards/runtime.ts, src/server/modules/cards/runtime.test.ts, src/server/modules/reports/runtime.ts, src/server/modules/corrections/runtime.ts, src/server/modules/duplicates/runtime.ts, src/server/modules/admin-access/mail-runtime.ts
  approach: introduce src/server/lib/background-runtime.ts with a lazy ref-counted shared pg.Pool (max 3, bounded timeouts, redacted background.pool_failed log) for cards/reports/corrections/duplicates and a single idempotent SIGTERM/SIGINT coordinator that drains all registered loops in parallel before forwarding the signal once to prior Next.js/process listeners; keep admin-access/mail-runtime.ts on its own isolated max-2 pool (T-16) while registering its drain and email.loop_shutdown logging with the unified coordinator
  tests: unit tests in src/server/lib/background-runtime.test.ts (shared max-3 pool ref-counting and close-on-last-release, parallel SIGTERM/SIGINT draining before prior listener, idempotent repeated signals, listener restoration on unregister, redacted pool error logging), updated cards/runtime.test.ts assertions for shared pool max-3, plus unchanged mail-runtime.test.ts and correction-runtime.test.ts
  risks: shared background pool (max 3) and mail pool (max 2) must stay isolated from request/health pools; test harnesses that clear process signal listeners between cases require coordinator re-attachment checks; loop.stop() must release pool/task handles cleanly without skipping prior Next.js shutdown handlers
invariants: [I-52]
p1: []
tickets: []
---

Plan committed before implementation (high tier).
