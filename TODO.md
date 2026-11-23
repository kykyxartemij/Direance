# TODO / Backlog

Working notes — not shipped docs. Move items into `docs/*Guide.md` once a pattern is settled.

---

# Roadmap (2026-11-02)

Priority order. Older sections below stay as detail for their own topics.

Each item is tagged: `ASAP` (now, like the Odoo work), `Important` (next, planned), `Ok` (when there's time), `Not important` (someday), `Customer` (fix is on the customer's side, not in our code).

## Sprint: Environments and secrets

`Important`. One block of work, done together so keys change once. Order matters: steps marked "you" are dashboard work.

1. **AES-256-GCM instead of pgcrypto** (`src/lib/crypto.ts`). Node built-in `crypto`, no dependency, no DB round trip, key never leaves the app. Stored as `version | iv(12) | authTag(16) | ciphertext` in the same `bytea` column. Fresh random IV per encryption. For one release the code reads both formats (by version byte), so the deploy and the DB migration can happen in either order. Then drop `crypto.sql`.
2. **Key versioning:** the version byte maps to a key, so a key can be rotated without downtime.
3. **Separate prod database: a new Neon project** (Frankfurt, next to Vercel `fra1`). The old one becomes dev. A branch would share quota, access and role passwords. More projects can each get their own Neon project the same way.
   - You: create the project, generate new `CONNECTION_SECRET_KEY` (32 random bytes, base64), `AUTH_SECRET`, `CRON_SECRET`.
   - Me: `scripts/copy-to-new-db.ts` with `--dry-run`, reading `OLD_DATABASE_URL`/`NEW_DATABASE_URL`/`OLD_KEY`/`NEW_KEY`/`KEEP_EMAILS` from the shell. Copies kept users, their logos, export settings, mappings, global mappings and connections, re-encrypting secrets into the new format.
   - You: `prisma db push` + `functions.sql`/`fts.sql` on the new DB, dry run, real run, set `IS_ADMIN`.
4. **Env per Vercel environment.** Production = new DB + new keys, marked **Sensitive**. Preview and Development = dev DB + different keys. Local: `vercel env pull .env.local` (Development only). This also fixes failing preview deploys.
5. **Production env lives only in Vercel.** No prod values on any machine. 2FA or passkey on Vercel and GitHub.
6. **Dev emails:** dev Gmail credentials or a test inbox, so dev invites never mail real people.
7. **Check:** prod `DATABASE_URL` uses Neon's pooled connection. Neon Frankfurt and Vercel `fra1` in the same region.
8. **Hash invite tokens** in the DB (store a SHA-256, compare hashes), so a DB leak can't accept invites.
9. **Make the repo private, and rotate anything that was ever committed.** `COLLECTION_OF_MEMORY.md` stays readable in git history while the repo is public. Scan history for secrets before deciding.
10. **Docs:** reword the "No dev/prod separation" rule, and document environments, keys and rotation in `docs/BackendGuide.md`.

## Legal: privacy policy and terms

- [ ] `Important` **Privacy policy** (GDPR: EU customer, EU hosting). Plain English, linked from sign-in and the footer. What we store and for how long:
  - Account: email, name, bcrypt password hash, permissions, who invited whom.
  - Connections: name, report type, URL/database (Odoo), encrypted API keys and Odoo login email.
  - Mappings, export settings, logos (image bytes).
  - Rate limiting: IP address, user id and login email as counter keys, window 1–5 min. **Rows are never deleted today** (see the item below), so the policy can't say "temporary" until that's fixed.
  - Invites: email + token, deleted on accept or after 14 days.
  - Not stored: report numbers fetched from Merit/Odoo (server cache up to 3 min, browser cache 1 min); uploaded Excel files (parsed in the browser only).
  - Cookies: Auth.js session cookie only, no tracking or analytics.
  - Processors: Vercel (hosting, fra1), Neon (database, Frankfurt), Gmail (invite emails), Merit/Odoo (called on the user's behalf).
  - Rights: access, export, delete (ties to "Delete own account").
- [ ] `Important` **Terms of use**: beta status, no warranty on figures (data comes from the user's accounting system), the customer keeps ownership of their data, acceptable use.
- [ ] `Important` **Delete stale `RateLimit` rows** (window long expired) in the daily cron, so IPs and emails are kept minutes, not forever. Also fix the wrong window comments in `rateLimiter.ts` ("5 min per user" on a 60s window).

## 1. Fix now

- [ ] `Important` **Merged report table (see report with one connection + one upload).** Uploaded file shows its header as a data row (`Description | Period 1`), its column is labelled `Column 3`, and its subtotals show `0`. Cause not checked yet: start with the mapping's `headerRow` and formula cells without saved values.
- [ ] `Ok` **Snackbar grouping.** `enqueue` matches any active snackbar, so `n1, n2, n1` becomes `n1 x2, n2`. Compare only with the newest one: `n1, n1, n2` gives `n1 x2, n2`, and `n1, n2, n1` stays three.
- [ ] `Ok` **Connection missing from Connections list until reload.** Seen after: Edit → change name without saving → back → navigate around. Suspect the edit form's optimistic/cached data overwrote the list entry. Not reproduced yet.
- [ ] `Customer` **Merit error `PA-645 10/1/2026 1562`.** Problem in the customer's Merit data (document PA-645, 1 Oct 2026, account 1562); they fix it in Merit. Ours, `Ok`: show the error in friendlier words.
- [ ] `Ok` **Spinner on cached pages.** Opening a page cached by Next and TanStack still shows the loader. Find which boundary fires, and use one spinner path through `ArtPage`.

## 2. Remove unused code (first big task)

- [ ] `Ok` Find unused props and boolean flags with large branches that do nothing. React Doctor misses these: it tracks unused files and exports, not unused props or dead branches.
- [ ] `Ok` Go through Art components first (`ArtPagination` already has a TODO about unused features).
- [ ] `Ok` Review AI-written code flagged by TODO comments: `applyMapping.ts`, `SaveMappingDialog.tsx`, `ExcelViewer.tsx` ("isn't working right").

## 3. Account and invites

- [ ] `Important` Change password: current + new + confirm. `confirmPassword` is FE-only, never in models.
- [ ] `Ok` Change name and other basic info. `PATCH /api/user/me` is soft-removed, `patchMe`/`useUpdateUser` are kept.
- [ ] `Ok` Change email: require current password, confirm by email.
- [ ] `Ok` Remember me on sign-in: session cookie without it, 30-day JWT with it.
- [ ] `Not important` Delete own account (danger zone on Profile).
- [ ] `Ok` Delete users. Decide what happens to their connections and mappings (Prisma cascades today).
- [ ] `Important` Password reset by email.
- [ ] `Ok` Show who each invite was sent to.
- [ ] `Ok` New permission to see emails. Invite list and user list both depend on it.
- [ ] `Important` Revoking permissions takes effect at once (JWT keeps them until next sign-in).
- [ ] `Not important` Google/GitHub login. Adapter and `Account` table are kept, sign-up must stay invite-only.
- [ ] `Not important` Avatar system, reusable across projects: `{ bg, body, hat, ... }` as numbers in DB, SVG layers composed on FE, or the auth provider's picture.

## Security and state

- [ ] `Important` Stale sessions: permissions live in the JWT, so a revoked or deleted user stays valid until it expires. Add `sessionVersion` on `User`, check it through `cached()` in `requireAuth`, and clear that key on permission change or delete. Credentials login needs JWT, so database sessions aren't a drop-in.
- [ ] `Ok` Shorter session `maxAge` (Auth.js default is 30 days). Pair with Remember me.
- [ ] `Ok` Odoo per-account detail: optional switch on the connection plus a company (non-global) mapping. Ask the customer first: categories vs accounts, account numbers, names of Dutch-translated accounts.
- [ ] `ASAP` Odoo P&L global mapping "Odoo (Generic) Profit and Loss -> Merit.ee English": needs an Odoo P&L connection to run the skill against.
- [ ] `Important` AI help, customer is interested (revisit after the user guide; the near-term need is helping a customer set up in minutes, not 30): an MCP server or `/api/ai/*` endpoints over existing services, with read-only tools first (list connections, fetch a report, read mappings). Then "draft a mapping" (what the skill does) with user approval before any write. Per-user scoped tokens and rate limits; secrets never exposed.
- [ ] `Not important` Odoo password sign-in (today API key only). Not needed for the one customer.
- [ ] `Ok` Odoo 19 marks `/jsonrpc` deprecated in favour of `/json/2`. Move once the removal version is known.
- [ ] `Not important` Odoo report: multi-company users get all companies' lines; filter by `company_id` if a customer has more than one.
- [ ] `Important` Odoo URL is user input the server calls. Allow `https` only and block private/internal addresses.
- [ ] `Not important` Improve cache invalidation for global mappings. Today a global mapping write selects its linked connection ids and calls `revalidateTag` per id (`CACHE_KEYS.connection.invalidateByIds`). Not urgent, since stale cache only lives up to the TTL. Two problems: the list can get long, and a connection linked after the select is missed. Options: a `mapping:<id>` tag on each connection fetch entry, or one version counter per mapping in the cache key.
- [ ] `Ok` Replace manual loading `useState` with TanStack state, e.g. `exporting` in `ExportDialog` becomes `useMutation` + `isPending`.

## 4. Data table and filters

- [ ] `Ok` Rebuild `ArtDataTable` from scratch. Problems: sticky columns, loading, sizing, developer experience, poor layout on the report page.
- [ ] `Ok` Link it with `useUrlFilters`, BE pagination helpers and TanStack hooks, so a paged list needs little wiring.
- [ ] `Ok` Decide whether to adopt an existing table helper such as TanStack Table before writing our own.
- [ ] `Not important` More BE filters (see "Advanced filters for paged endpoints" below).

## 5. Report data model

- [ ] `Ok` One report shape in the provider:
  - `OriginalExcelFile`
  - `ExtractedExcelFile`
  - `Mapping` (full copy, so manual overrides work)
  - `Connection` (if any)
  - `FinalView` (what the UI shows)
- [ ] `Ok` "Include original sheets" uses `OriginalExcelFile`.
- [ ] `Ok` Uploaded reports keep a mapping snapshot: edits show only after re-applying. Fix with this model.
- [ ] `Not important` Old mappings in DB still carry `sheetsConfig[*].totalColumnMode` and `sourceLayout.totalColumns` (feature removed, fields ignored). Strip them with a one-off script or on next save.
- [ ] `Ok` Decide on `/api/report/upload`. Files are already parsed in the browser, and no client code calls this route.
- [ ] `Ok` Find other expensive BE logic that can move to FE (export, mapping, connection).
- [ ] `Important` Test export end to end. Older note: if it can't be made reliable, hide it in FE.
- [ ] `Ok` Global mappings for Merit Poland and Odoo, made with `create-mapping-from-connection`. Needs a real connection for each.
- [ ] `Ok` Delete orphaned "Merit.ee — P&L" and "Merit.ee — Financial Position" rows from `FieldMapping`, if still in DB.
- [ ] `Ok` Check `ConnectionFormPage` reportType field (Controller + ArtSelect) shows validation the same way as `ArtFormSelect`.

## 6. Design

- [ ] `Not important` Themes: Dark (current), Light, Contrast, Pink (for fun). `theme-light`/`theme-contrast` CSS and switching code already exist; docs say dark-only.
- [ ] `Not important` Languages: FE-only i18n with Next.js built-in routing/i18n; BE messages stay English.
- [ ] `Ok` `helperText` and description styling for inputs.
- [ ] `Ok` One loading pattern: when to use `ArtSkeleton`, spinner, blur. Apply everywhere, then write it in `docs/InstantNavigationAndLoadingState.md`.
- [ ] `Ok` Remove Tailwind from the Art library only; pages keep it for layout. Left: about 30 utilities inside Art components, 54 `@apply` rules, and `tailwind-merge` in `cn` (use plain `clsx`). Art needs its own CSS reset so it works without Tailwind.
- [ ] `Not important` Replace remaining `style={{ }}` in feature code that isn't a runtime value.

## Component folders (current thoughts, not final)

Rename `components/ui` to `components/art`. One folder = one `/ui` showcase group. Keep code next to what uses it.

```
components/
  art/
    art.style.css  art.types.ts  art.utils.ts   only truly shared, no core/ folder
    stupid/     Text, Row, Stack, Grid, Card, Divider, Title, Badge, art.layout
    icons/      Icon, IconButton, IconToggle, IconCycle, CopyButton, svg/
    controls/   Button, ButtonRow, Tabs, Switch, Checkbox, Radio, Slider, Collapse
    form/       Input + useArtDebounced, Textarea, DatePicker, Upload, Label, HelperText, Form, ArtForm* wrappers
    select/     ComboBox, Select, Listbox
    portal/     Tooltip, Popover, Menu, useAnchoredPanel, tooltip singleton
    providers/  Dialog, Snackbar + useLazyValue
    data/       Data, DataTable, DataFilters, Pagination, EmptyState, Cut
    image/      Image, later Avatar
    loading/    Skeleton, Progress, LoadingBar
    page/       ArtPage, ArtErrorBoundary
  permission/   PermissionPage, PermissionGuard, PermissionBadge, permissionMeta
  FSLink.tsx  GlobalMutationSnackbar.tsx
```

- [ ] `Not important` Decide where non-Art loaders go (`PageLoader`, `PageLoaderBlur`, `GlobalLoader`, `GlobalLoaderBlur`, `LoaderRingDots`, `useDebouncedActive`). Loading code belongs together, but Art and non-Art components must stay separate.
- [ ] `Not important` Remove `art.hooks.ts`: each hook moves next to its only user.
- [ ] `Not important` Merge or rename the two `ArtForm` files. `MappingStep` uses `ui/ArtForm.tsx`, the rest use `form/ArtForm.tsx`.
- [ ] `Not important` Delete `computeAnchoredPos`, it has no callers.
- [ ] `Not important` Move `ApiError` out of `ArtSnackbar`, so `art/` imports nothing from outside itself.
- [ ] `Not important` Split `art.style.css` per folder during Tailwind removal.
- [ ] `Not important` Do the move as one commit with no logic changes, then update `/ui` groups and the guide.

## Art component rules (current thoughts, not final)

- **Field** (takes a value): `label`, `helperText`, `errorText`, `required`, `disabled`, `readOnly`, `size`, `color`, and `ref` to its focusable element. Without `ref`, react-hook-form can't focus and scroll to the first invalid field. `ArtFormListbox` still has none.
- **Action** (clicked): `variant`, `color`, `size`, `disabled`, `loading`.
- **Display** (read only): `color`, plus `size` or `variant` where they change the look.
- **Layout**: spacing props only.
- `size` is `sm | md | lg`, `color` is `ArtColor`, `variant` is `default | outlined | ghost`.
- `disabled`: dimmed, skipped by Tab. `readOnly`: normal look, can focus and copy, can't change.
- [ ] `Ok` Decide whether `errorText` replaces helper text while an error shows.
- [ ] `Ok` Props required by a type stay with no caller; any other prop needs a real caller.
- [ ] `Ok` Fill gaps: `ArtDatePicker`, `ArtRadio`, `ArtSlider`, `ArtTextarea` `size`, `ArtUpload` (`color`, and restore `readOnly` and `errorText`).

## 7. Hooks and performance

- [ ] `Ok` Every mutation hook tells the user what happened (`meta` success/error messages).
- [ ] `Ok` Measure re-renders with React DevTools Profiler, fix the worst first. Start with the data table and report page.

## 8. Pages

- [ ] `ASAP` User guide in markdown (`docs/UserGuide.md`), for financial directors in plain English: connect Merit/Odoo (where to get API keys), pick or create a mapping, view P&L and Financial Position, combine companies, export with Export Settings. Becomes the Welcome page content later.
- [ ] `Ok` Welcome page: greeting plus how to use the app (connect, map, view, export).
- [ ] `Important` Remove the Upload file page. Instead, a file dropped anywhere in the app loads automatically. Show a snackbar for invalid file types.
- [ ] `Ok` Report pages (P&L, Financial Position): option to show the report as an Excel sheet instead of the data table. The Excel tab is commented out in `ReportView.tsx` because it rendered wrong; restore it once `ExcelViewer` is fixed and the UI is friendlier.
- [ ] `Not important` Dashboard summary cards (revenue, profit) with a company selector.
- [ ] `Important` Add `error.tsx`/`global-error.tsx`. `ArtPage` only catches page content: a crash in Navbar, ReportSidebar or sign-in shows Next's default error screen.
- [ ] `Not important` Stats: Vercel bandwidth and other service health. Check first whether Vercel's API exposes usage on our plan.

## 9. Before real launch

- [ ] `Ok` Custom domain, blocked on EU.org approval. Steps: `DOMAIN_SETUP.md`.
- [ ] `Important` Check Vercel plan: Hobby doesn't allow commercial use.
- [ ] `Ok` Content Security Policy headers in `next.config.ts`.
- [ ] `Ok` Full `npm run build` and `npx react-doctor` after recent work: only per-file `tsc` and `eslint` ran.
- [ ] `Ok` Final docs: enough to rebuild the stack from `docs/` alone.
- [ ] `ASAP` Odoo connection end to end: auth, fetch, field mapping.

---

## `parseFiltersFromUrl` — needs human review

**AI-written, not yet reviewed by a human.** Added in `src/models/index.ts` to replace unchecked `searchParams.get(x) as T` casts in services (first use: `MappingFilterValidator` in `getPagedMappings`). Mirrors `parsePaginationFromUrl`'s parse-at-the-boundary pattern — yup-validates arbitrary list filters instead of trusting raw query params.

- [ ] `Not important` Author has further improvements in mind for this helper, not detailed yet — revisit before adopting it for more filters beyond `MappingFilterModel`
- [ ] `Not important` Confirm the generic signature (`<S extends yup.ObjectSchema<yup.AnyObject>>`) is the right shape long-term, not just what satisfied the type-checker today

---

## API error handling — auto FE error reader

Already exists: `enqueueError(err: ApiError | Error | string, title?)` in `ArtSnackbar.tsx` reads `.message` off the caught error. BE already writes a real user-facing string into `ApiError.message` (see `handleApiError`), so most call sites don't need a custom title at all — `enqueueError(err)` alone is usually enough.

- [x] Reader/parser exists (`ApiError` class + `enqueueError`) — no new central parser needed
- [ ] `Not important` Sweep call sites currently doing `onError: (err) => enqueueError(err, 'Failed to X')` — drop the redundant custom title where BE's own message already reads fine standalone

## TanStack mutation snackbar meta — DONE

Implemented via `src/components/GlobalMutationSnackbar.tsx`, mounted in `layout.tsx` next to `GlobalLoadingOverlay`. Subscribes to `queryClient.getMutationCache()`, fires `ArtSnackbar` off `mutation.meta`:

```ts
useSaveThing({ meta: { successMessage: 'Saved', errorMessage: true } })
```

- `errorMessage`: `boolean | string`, default `false`. `true` → auto-uses the caught `ApiError`'s own message. `string` → custom title.
- `successMessage`: `string` only, default unset (no toast). No inherent BE text for success, so always explicit.
- Set at the **call site**, never inside the hook body — the same hook gets reused across pages with different messaging needs.
- **Migration done**: every hook that used to call `useArtSnackbar()` internally (`connection.hooks.ts`, `invite.hooks.ts`) and every component doing manual `onSuccess`/`onError` → `enqueueSuccess`/`enqueueError` with a *static* message (`ProfilePage`, `ConnectionFormPage`, `ExportSettingsFormPage`, `ReportSidebar`'s `ConnectionRow`) now uses `meta` instead. Chosen over the old embedded pattern because it's one `mutationCache.subscribe()` app-wide vs. N `useArtSnackbar()` context reads (one per hook) — strictly cheaper, and unblocks call-site-specific messaging.
- Call sites with genuinely **dynamic** message content (needs runtime data the hook can't see, e.g. `` `Invite sent to ${data.email}` ``, or `` `Failed to ${load ? 'load' : 'remove'} connection` `` in `ReportSidebar`) correctly keep manual `enqueueSuccess`/`enqueueError` — `meta` only fits messages known at hook-call time.
- `docs/TanStackMutationGuide.md` updated to describe this pattern (old "Hook owns error reporting" section replaced).

## Hook option typing + `enabled` consistency

Every query/mutation hook should fully type its `options` param so TS can help, and so callers can pass `enabled` (a stock react-query option) without any custom contract:

```ts
options?: Omit<UseQueryOptions<Model, ApiError>, 'queryKey' | 'queryFn'>
options?: Omit<UseMutationOptions<TOutput, ApiError, TInput>, 'mutationFn'>
```

`enabled: !!x` inline at the call site is correct react-query usage, not a smell — no special "when to fetch" contract needed on top. The actual bug class (e.g. `MappingEditForm` fetching export settings before a mapping is confirmed) comes from hooks either not accepting `options` at all, or call sites not passing `enabled` when they should — same root cause as the typing gap below.

- [ ] `Ok` Audit all hooks in `src/hooks/*.hooks.ts` for the full generic `options` shape — some are missing it entirely or partially
- [ ] `Ok` Fix `useCurrentUser` and similar first (referenced as example)
- [ ] `Ok` Audit call sites for premature fetches (start with `MappingEditForm` → export settings) and add `enabled` gating where missing

## Query vs Mutation convention

Currently inconsistent — causing real bugs (e.g. `react-doctor/query-mutation-missing-invalidation` on `useTestFinancialPositionConnection`, a call with no cache effect, doesn't even need mutation semantics maybe).

- [ ] `Ok` Write down convention: when a hook should be `useQuery` vs `useMutation`
- [ ] `Ok` Audit existing hooks against it, fix mismatches + missing invalidations

## FE must not import BE-only lib types directly — DONE

The `models/*.models.ts` folder is the shared BE↔FE contract: BE responses are shaped to
match a model, FE relies only on that model — not on Prisma-generated types or
server-only lib internals. Swept the whole codebase (`src/hooks`, `src/page`, `src/app`)
for FE code importing types from `@/lib/*` or `generated/prisma` directly. Found exactly
one offender: `src/hooks/user.hooks.ts` imported `DbConsumption` from `@/lib/userLimits.ts`
(an `import 'server-only'` file) and re-exported it — everything else already went
through `models/`.

- [x] Grepped `@/lib/` imports across `src/hooks`, `src/page`, `src/app` for server-only leaks — only `DbConsumption` qualified (`@/lib/permissions`, `@/lib/hrefUrl` etc. are legitimately shared isomorphic utils, not BE response models)
- [x] Moved `DbConsumption` into `src/models/user.models.ts` (alongside `UserModel` — same file already mixes response shape + request validators, matching existing convention)
- [x] `src/lib/userLimits.ts` now imports the type from `models/` instead of defining it
- [x] `src/hooks/user.hooks.ts` imports directly from `models/`, dropped the re-export

## `useUrlFilters.ts` — DONE (kept + wired up)

Was fully built but orphaned — zero call sites, only referenced in `ArtData`/`ArtDataFilters` doc-comments as an example. All 4 paged-list pages (`ConnectionsListPage`, `ExportSettingsListPage`, `MappingsPage`, `UsersSection`) were duplicating the same `useState(page)` + `useState(freeText)` + `handleSearch` reset-to-page-1 boilerplate the hook exists to replace.

- [x] Kept — not dead code, just unwired. Purpose confirmed: URL is the source of truth for page/search, survives refresh, shareable/bookmarkable, drives back/forward.
- [x] **Not moved** into a new `ArtData/` folder — checked `src/components/ui/`, it's entirely flat (no subfolders anywhere, not even for the existing 4-file `ArtData`/`ArtDataFilters`/`ArtDataTable`/`artData.utils` cluster). Also `useUrlFilters` renders nothing — it's page-orchestration state, same category as everything already in `src/hooks/`, not an Art-library primitive. Left in place.
- [x] Wired into all 4 list pages via `dataProps` (the hook already exposed this — `{ page, onPageChange, onSearch, activeFilterCount }` spreads straight into `<ArtData {...dataProps} />`, no per-page glue needed beyond `const { page, search, dataProps } = useUrlFilters([])`)
- [x] `UsersSection` also has a `pageSize` selector `useUrlFilters` doesn't manage — left as local `useState`, reset to page 1 via the hook's own `setPage(1)` on size change. (Possible future extension: add `pageSize` as a managed URL key too — not done here, scope was the existing page/search duplication.)

## Blur-while-loading pattern

General pattern needed: show blurred screen on first fetch, swap in real UI once loaded (not a full loader swap).

Scope it with `<Suspense>` — blur only the part of the page waiting on BE data, not the whole
page/service. Boundary goes around the fetching sub-tree, not the page root, so unrelated
parts of the page stay interactive while one section loads.

- [ ] `Ok` Define general helper/pattern for this (where should it live — Art lib? per-feature?) — likely a small wrapper component pairing `<Suspense fallback={...}>` with a blur overlay, not a full-page loader
- [ ] `Ok` Apply to `ReportProvider`: blur while first-time fetching `Connection`, unblur once loaded — should only blur the `Connection`-dependent section, not the whole report page

## Use `ArtDivider` more

- [ ] `Not important` Sweep forms for manual "or"-style dividers / hand-rolled `<hr>` pairs, replace with `ArtDivider`

## Advanced filters for paged endpoints

- [ ] `Not important` User: search/filter by permissions
- [ ] `Not important` Mapping: filter by type
- [ ] `Not important` Export settings: filter by "contains logo", etc.

## Minor: raw SQL CRUD extension naming

Low priority.

- [ ] `Not important` Switch single-record update endpoints from `updateManyAndReturn` to a new `updateAndReturn` (more logical for single-row updates)
- [ ] `Not important` Add analogous `deleteAndReturn` custom extension (currently only `deleteManyAndReturn` exists)
