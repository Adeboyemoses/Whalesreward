# Historical Spec & Early-Operator Coverage Archive

> Settled WO-spec-* and early operator preamble sections moved verbatim from [coverage-map.md](../engineering/coverage-map.md) during repo hygiene.

## WO-spec-3m audit catalogue reconciliation (WHR-130)

[M3](../engineering/contracts/m3.md#audit-queries-and-safe-event-shapes--g01g05-i-41) and the [writer inventory](../engineering/contracts/m3-audit-inventory.md) reconcile the source at fdcf789 with closed actions/fields, privacy and historical mapping. [Spec PR #127](https://github.com/Adeboyemoses/Whalesreward/pull/127) merged at f7b5d18 with five green checks and code/security/integrity PASS round 2. READY completes on this separate reviewed green records merge. AU-01–AU-10 are downstream obligations for WO-core-11 and its dependencies, not passing implementation tests.

| Invariants / boards | Specification verification | Status |
|---|---|---|
| I-41 / G01–G05 | Every audit insert/caller inventoried; exact action, actor, target and fields; missing writers and safe legacy_event mapping | Specification only; no runtime coverage or UI parity advance |
| I-07/I-21a/I-48 | No phones, verification/card codes, digests, URLs or notes; live audit permission and private evidence boundaries | AU-01/AU-04/AU-08 future verification |
| I-05/I-22/I-26/I-31/I-32/I-35/I-40/I-46 | Assignment end, replay, duplicate flags, guarded decisions, immutable prices/snapshots and operational activation separation | AU-02/AU-03/AU-05/AU-06/AU-09/AU-10 future verification |


## WO-core-9b review-evidence operator READY (WHR-114)

Feature [#119](https://github.com/Adeboyemoses/Whalesreward/pull/119) merged at `ace2f43` with five green checks; T-19 decision [#117](https://github.com/Adeboyemoses/Whalesreward/pull/117) records Earl's WHR-116 Option A. READY is completed by this separate records merge. [Named verification](../qa/verification-2026-11-12-review-evidence-operator.md) reports 11 unit and 11 PostgreSQL operator tests; full EM suites passed 689 unit and 699 integration tests. No deployed activation or new screen parity is claimed.

| Invariants / boundary | Named verification | Status |
|---|---|---|
| I-41 immutable operational history | `review-evidence-operator.test.ts` integration: applies activation atomically and appends higher inactive and reactivation revisions; rolls approval back when the configuration insert fails; includes orphan approval revisions and refuses safe-integer exhaustion | on-staging; operator history only |
| I-26/I-35 preservation through policy changes | integration: serializes concurrent activation and deactivation and refuses the stale authorized revision; does not reserve preview revisions or IDs; dry run previews exact immutable rows and policy without writes | on-staging; policy serialization coverage, not new credit or hold-resolution implementation |
| WHR-116 database identity and secret boundary | integration: refuses absent, malformed and duplicated persisted environment identities; ignores session SET and connection options when checking database identity; ignores role-in-database override and refuses role-only identity; real production CLI preview/apply/deactivate. Unit: runs --help without a database and never echoes malformed arguments or connection secrets | on-staging; disposable local Postgres and CI only |


## WO-spec-3j meter reconciliation PROPOSAL (WHR-112)

[Proposal revision 1](../engineering/proposals/meter-reconciliation.md) merged in [PR #114](https://github.com/Adeboyemoses/Whalesreward/pull/114) at 1875ca0 with all five checks green. READY takes effect on this separate records change’s reviewed green staging merge. It proposes exact independent meter values, uniform historical rates over I, measured display tolerances, unchanged T-10 arithmetic, guarded revisions and protected meter configuration. It changes no normative contract or runtime behaviour. EM verified exact worked arithmetic/boundaries, local links and the 120-word paragraph limit; typecheck, lint, 678 unit tests and build passed. Two inherited image lint warnings remain. Code, security and integrity reviewers all PASS at 5f0c963, round 1, no findings. Independent verdicts are recorded in [.review/spec__wo-3j-meter-proposal.md](../../.review/spec__wo-3j-meter-proposal.md).

| Invariants / board | Proposal verification and future cases | Status |
|---|---|---|
| I-29/I-31/I-32/I-44; T-10 | Exact naira/litre/kilogram arithmetic, display allowance boundaries, historical-rate uniformity and retained original price | proposal only; no new runtime coverage |
| I-07/I-10/I-11/I-25/I-48 | Current sales + priceReview, retained photo, transcription limits, configuration and protected health | proposal only; no permission or activation change |
| I-22/I-26/I-28/I-35/I-39/I-41/I-45a/I-45b/I-46 | Replay, latest guarded candidate, original interval, independent holds and frozen snapshots | future verification cases listed; implementation statuses unchanged |
| S04 | HTML/PNG and decision notes inspected; independent fields preserved, fixture tolerance and unconditional-credit limitations identified | reference inspection only; no build or parity claim |

Register-ready MR-1–MR-5 are WHR-118–WHR-122, all needs:human. WHR-50 remains gated. Q-528/Q-556/Q-557 remain separate. No decision index, invariant, M3 contract or product document is amended.

## WO-spec-3i review-evidence-v1 specification READY (WHR-110)

[Spec PR #111](https://github.com/Adeboyemoses/Whalesreward/pull/111) merged at 418e471 with all five checks green. P-25 makes the [M3 policy](../engineering/contracts/m3.md#duplicate-and-independent-hold-decisions--s02s07) normative and adds protected reviewEvidence health. Independent code/security/integrity PASS at 62c5535, round 1. EM typecheck/lint, 663 unit tests, build, links, paragraph limit and evidence PASS. READY takes effect on this separate records PR's reviewed green merge; no implementation or board status advances.

| Invariants / boards | Specification verification assigned to T1 / WHR-111 | Status |
|---|---|---|
| I-05a/I-07/I-25/I-26/I-48 | RE-01–RE-04, RE-08, RE-12–RE-13: closed sources, retained evidence, original context and live authority | normative specification only; runtime tests pending |
| I-28/I-31/I-33/I-34/I-35/I-45a | RE-04–RE-12, RE-16: exact interval boundaries, per-kind combinations, independent holds and receipt/date semantics | normative specification only; runtime tests pending |
| I-22/I-26/I-41/I-46 | RE-14–RE-19, RE-21: guards, immutable replay/provenance, atomic contribution, policy races and snapshot preservation | normative specification only; runtime tests pending |
| I-07/I-48 | RE-20–RE-21: protected health, redaction, unchanged errors and no side effects | normative specification only; runtime tests pending |
| S03/S04/S06/S07/S09 | Existing review surfaces remain reference context; no new two-person or meter path | no UI or parity claim |

The exact assertions are [RE-01–RE-21](../engineering/contracts/m3.md#t1-implementation-verification--required-before-activation). WHR-113 tracks an intermittent local worker-start failure; unchanged full reruns passed. Client Q-556/Q-528 remain pending, Q-557 undecided, and WHR-50 separate. Rook must mirror P-25 in product docs.

## WO-spec-3h evidence admissibility PROPOSAL (WHR-103)

The [proposal](../engineering/proposals/evidence-policy.md) merged in [PR #109](https://github.com/Adeboyemoses/Whalesreward/pull/109) at 394b654 with all five checks green. It defines reference types, proof limits, minimum combinations, exclusions, versioning and protected health reporting for price/card/date/capture. Historical status: it was non-normative at merge. Earl subsequently approved EP-1–EP-5 Option A; WO-spec-3i/P-25 and M3 now supersede the proposal. Runtime activation remains separate. READY takes effect on this separate records PR's reviewed green merge. Decided EP-1–EP-5 are WHR-109 and WHR-105–108; Q-556/Q-528 and WHR-50 remain separate.

Code/security/integrity PASS at 3257367, round 1, no findings; proposal bytes remained unchanged through base integration. EM typecheck/lint, 663 unit tests, build, paragraph maximum 86 words, local links and evidence checks PASS. These verify the repository and document, not a new evaluator implementation.

| Invariants / boards | Proposal evidence | Status |
|---|---|---|
| I-05a/I-07/I-22/I-25/I-26/I-28/I-31/I-33–I-35/I-41/I-45a/I-46/I-48 | Closed reference set, P-20/P-23 bounds, per-kind sufficiency and independent guards; no invented timestamps, external admission or credit authority | proposal only; no runtime coverage added |
| S03/S04/S06/S07/S09 | Existing review outcomes provide context; price cancellation and meter correction remain unsupported in proposed v1 | reference only; no UI or parity claim |

## WO-spec-3c numeric-only correction policy ACCEPTED (WHR-84)

P-22 configures the [M3 correction-evidence policy](../engineering/contracts/m3.md#own-corrections-and-late-review--a11-s01s09-i-37i-39), resolving WHR-47 for numeric-only corrections in the recorded basis against the retained validated photo. Other fields/evidence remain outside this flow. The amendment merged in [PR #84](https://github.com/Adeboyemoses/Whalesreward/pull/84) with green CI and code/security/integrity PASS at f78f49d. READY records [#85](https://github.com/Adeboyemoses/Whalesreward/pull/85) merged at 6b81b8b with all five checks green. Earl accepted the specification on 9 November 2026 and instructed closure. This docs-only closeout makes closure effective on its reviewed green staging merge; then WHR-84 moves to Done. Verification and full verdicts are posted on WHR-84.

WO-core-8 (WHR-14) implements it separately. EM typecheck/lint, 333 unit tests, production build, evidence/prose/local-link/whitespace checks PASS. No new runtime tests or screen parity are claimed.

| Invariants / boards | Specification evidence | Status |
|---|---|---|
| I-22/I-28/I-29/I-31/I-32/I-37–I-39/I-41 | P-22 policy, same-sale validated evidence, exact captured-basis calculation; immutable originals, receipt/midnight, stale-base, P-19 and audit rules retained | spec accepted; implementation tests pending WO-core-8 |
| A11; S01/S09 | Existing numeric entry and late-review inputs; no board or UI changes | reference only; no parity claim |

Initial READY records CI failed before 42 customer/card tests ran: two fixture clock reads differed by 1 microsecond, violating the exact 24-hour constraint. WHR-86 tracks the separate Core fix. No runtime/test/constraint changed; fresh final-head CI passed before #85 merged. This acceptance closeout adds no runtime coverage.

Required downstream tests: numeric amount/quantity acceptance without an unset policy, mismatched basis/extra fields/foreign or invalid evidence denial, meter-evidence guard, exact midnight and lost-response replay, stale-base conflicts and independent recovered review. Existing invariant and board runtime statuses remain unchanged. Rook should mirror P-22 into the product docs; this session does not edit them.

## WO-spec-2a offboarding specification ACCEPTED (WHR-79)

[PR #71](https://github.com/Adeboyemoses/Whalesreward/pull/71) merged at 8368f48 with all five CI checks green. Code/security/integrity PASS round 2 at d392a716; round 1's missing M3 audit allowlist is fixed. P-21 extends P-10 while retaining P-16. M1/M2/M3 and the model specify ending an assignment, guarded replay, live-session revocation, non-revealing ready/restricted sign-in denial, typed ending audit, retained history/queues and original P-20 bounds. Earl accepted the specification on 9 November 2026 and instructed closure. READY records #72 are merged at e8e231f; WHR-79 moves to Done after this reviewed closeout merges. No implemented offboarding coverage is claimed.

| Invariants / board inputs | Specification evidence | Status |
|---|---|---|
| I-01/I-03/I-04/I-05/I-07/I-09 | M2 assignment/end authority, aggregate+assignment guard, atomic revocation, sign-in/restricted checks and concurrent read/write requirements | spec accepted; runtime follow-up WHR-80 |
| I-05a/I-06/I-22/I-28/I-35/I-36/I-45a | M1/M2 original context/IDs/blobs/receipt preservation; capped [S,U], original-phone scoped recovery and evidence-backed M3 capture review | spec accepted; no new implemented tests |
| I-41 | M2 ending receipt/audit and M3 assignment_ended action, attendant target and five exact typed changes | spec accepted; no new implemented tests |
| A01/A12/A18/A17; D03/F04/F09/F10 | Existing sign-in/handover/assignment inputs; P-16 placeholders remain excluded; no new offboarding board or UI built | specification reference only; no parity claim |

Delivery verification remains: typecheck/lint, 248 unit tests, production build and evidence validation PASS; added prose <=120 words, local link targets and diff whitespace PASS. CI integration/browser/storage also passed, without new test cases. Existing runtime coverage/status rows remain unchanged. Required downstream race, replay, history and P-20 boundary cases are listed in M2; WHR-80 and WO-app-5 remain separate implementation work. Rook's product-doc mirroring waits on Earl's go under Q-527; possible later attendant disable remains outside scope. This closeout adds no code, test cases, policy or board parity. Stop after closure.

## WO-spec-1 documentation status (WHR-32)

Data-model PR #4 is merged on staging with independent security and integrity PASS verdicts. M1 contracts PR #5 is merged with independent security and integrity PASS verdicts; lane setup and closeout complete when PR #1 merges. These are specification changes only: no invariant implementation or built-screen parity is claimed; test and board statuses remain unchanged.

## WO-spec-3 documentation status (WHR-46)

[M3 contracts](../engineering/contracts/m3.md) and model additions specify corrections/midnight, independent holds and duplicate decisions, customer identity changes, scoped queue recovery and audit. Invariants addressed: I-03/I-05a/I-06–I-11, I-15–I-17/I-19/I-21/I-21a, I-22–I-41, I-42/I-44/I-45a/I-46/I-48–I-51. Board inputs: A09–A11/A14/A19–A22, B03/B04, C02–C05, G01–G05, S01–S04/S06/S07/S09. Specification merged in PR #16 with green CI and independent code/security/integrity PASS. Earl accepted it on 4 November 2026. Documentation status: accepted; closeout PR #21. WHR-39 and WHR-48–50 remain explicit implementation policy gates; P-22/WO-spec-3c resolves WHR-47 for numeric-only retained-photo corrections. WHR-38 has the P-18 build default, pending Q-528 client confirmation. No implemented invariant, test result or screen parity is claimed; the rows below keep their current statuses.

## WO-spec-3a documentation status (WHR-52)

M1/M3 and model amendments specify P-18 bounded capture and P-19 independent recovered-correction review. PR #23 merged at 6663001 with green CI and independent code/security/integrity PASS. Earl accepted WO-spec-3a on 4 November 2026. Documentation status: accepted; this closeout takes effect on green staging merge. No implementation or board parity is claimed. WHR-51 follows this closeout.

## WO-spec-4 documentation status (WHR-51)

[M4 contracts](../engineering/contracts/m4.md) define 26 endpoint interfaces and model additions for overall/category ranking, frozen giveaway review/results/revisions, daily/product/attendant/pump reports and PDF/Excel exports, overview KPIs/attention, and reviewed timing/retention intent. Specification status: ACCEPTED by Earl on 5 November 2026. PR #27 merged at 71f3e68 with code/security/integrity PASS and all five CI checks green; WHR-51 moves to Done after this reviewed documentation closeout merges. WHR-52 is accepted and closed through PR #26. No implementation test or board parity is claimed.

WHR-54/55/56 track reconciliation/upload proof, launch/start/timing changes and photo removal. Null client values, blocked unsupported finalization and disabled deletion preserve data. P-18/Q-528 and M3 gates remain in force. Required downstream tests are listed in M4; actual test names and parity reports belong to implementation work orders.

## WO-spec-3b documentation status (WHR-61)

P-20 refines P-18 in M1/M3, the data model and I-45a: capture interval [S, min(R, original offlineExpiresAt)] and evidence-backed capture review with sales AND dateReview. Documentation status: ACCEPTED by Earl on 5 November 2026. [PR #38](https://github.com/Adeboyemoses/Whalesreward/pull/38) merged at 5304f34 with green CI and independent code/security/integrity PASS. WHR-61 moves to Done after this reviewed documentation closeout merges. Q-528 remains pending. Acceptance covers the specification; implementation coverage and board-parity statuses remain unchanged.

WO-core-4a must verify late receipt, changes after versus at/before U, exact expiry, immutable bounds on retry/recovery, and receipt-based upload deadlines. WO-core-9 must verify capture confirm/cancel, insufficient evidence, permission conjunction/revocation, Domain replay, stale/concurrent guards, independent holds and retained resolutions. WO-core-4a adds the capped-policy implementation tests below; capture review remains WO-core-9. S03/S06/S07 remain visual inputs only; no capture-review board is invented.

