---
branch: app/admin-sidebar-shell
linear: WHR-180
tier: low
reviewed_head: d0c9f793b00784c894f8cecf95c6eb66dd5ee827
rounds: 2
builder: em
reviewers:
  code-reviewer: PASS
blocking: {P0-OPEN: 0, SEC-HIGH-OPEN: 0}
dispatches: 2
invariants: []
p1: []
tickets: []
---

Reorders and modernizes the Admin Portal sidebar navigation shell:

- Reorders the 13 admin navigation items in `src/ui/admin/portal.tsx` into Earl's 5 groups (`Overview` | `Sales`, `Customers`, `Attendants` | `Station pumps`, `Product prices`, `Loyalty cards` | `Reports`, `Leaderboards`, `Audit history` | `Settings`, `Admin users`, `Roles & permissions`), preserving `pumps` OR-grant visibility for `attendants`/`prices` and `/dev/gallery` standalone `Sidebar` behavior.
- Replaces positional `sidebarIcons[index]` lookup in `src/ui/navigation.tsx` with deterministic `href` and `label` mapping so subset permission menus always display matching icons, adds conditional `<hr className="wr-nav-divider" aria-hidden="true" />` dividers between distinct visible groups, makes the desktop sidebar full-height sticky (`position: sticky; top: 0; height: 100dvh`), and adds a compact `<= 900px` top bar plus native modal `<dialog>` navigation drawer (`WHR-180`, enabled via `drawerOnMobile` in `src/ui/shells.tsx`).
- Extends `src/ui/components.test.ts` for divider placement and href-based icon mapping, and updates mobile Playwright specs (`admin-navigation`, `admin-navigation-mutations`, `campaign-timing-real`, `station-management`, `giveaway-checklist-lease`, `tests/design-parity/admin-navigation/navigation.spec.ts`) to open the mobile drawer menu when visible.

Round 1 `code-reviewer` returned `PASS` (`P0: None`, `P1: None`, 1 `P2` noting the mobile drawer `Sign out` footer link needed a 48px tap target). Added `.wr-mobile-drawer .wr-sidebar-foot a` (`min-height: var(--control-h)`) in `src/styles/app.css` at `d0c9f79`; Round 2 `code-reviewer` confirmed `PASS` with zero findings.

EM verification on `d0c9f79`: `pnpm check:identifiers` (26/26 across 881 files), `pnpm typecheck`, `pnpm lint` (0 errors, 4 pre-existing `<img>` warnings), `pnpm test` (120 files / 1,098 tests), and `pnpm build` all PASS. Targeted Playwright E2E on `681e99c` (`admin-navigation`, `admin-navigation-mutations`, `station-management`, `giveaway-checklist-lease`, `campaign-timing-real`) passed `86/86` across desktop and mobile Pixel 7 against local Docker `whr_e2e` Postgres + MinIO prior to the 5-line CSS-only footer height addition.
