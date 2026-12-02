---
branch: core/WHR-238-dockerfile-prod-deps
linear: WHR-238
tier: medium
reviewed_head: 018e6726d6a02d9efcc1c915246911aff61126e2
rounds: 1
builder: em
reviewers:
  code-reviewer: PASS
  security-reviewer: PASS
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0}
dispatches: 2
invariants: []
p1: []
tickets: []
---

Fixes WHR-238 item 1 (devDependencies shipping in the runtime container image):

- Moves `pg` (`8.23.1`) and `prisma` (`7.10.1`) from `devDependencies` to `dependencies` in `package.json` and updates `pnpm-lock.yaml` (`importers."."` only; zero package version or snapshot changes).
- Adds `FROM base AS prod-dependencies` in `Dockerfile` running `pnpm install --prod --frozen-lockfile && pnpm exec prisma --version`, and switches the `runtime` stage to copy `/app/node_modules`, `package.json`, and `pnpm-lock.yaml` from `prod-dependencies` rather than `dependencies`.
- Preserves the `dependencies` and `build` stages (`esbuild`, `tailwindcss`, `typescript`, report font copies asserted by `renderer.test.ts`).
- Adds `tests/unit/dockerfile-prod-deps.test.ts` verifying dependency placement and runtime stage wiring.

Both `code-reviewer` and `security-reviewer` independently verified all four changed files at `018e672` and returned `PASS` with zero findings.

EM verification on `018e672`: `pnpm check:identifiers` (26/26 across 879 files), `pnpm typecheck`, `pnpm lint` (0 errors, 4 pre-existing `<img>` warnings), `pnpm test` (118 files / 1,082+ unit+timing tests), and `pnpm build` all PASS. Local Docker daemon was unavailable during this session, so `docker build` is unrun locally.
