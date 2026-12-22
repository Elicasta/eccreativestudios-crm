# Agent log

Development log for the EC Creative Studios CRM (`Elicasta/eccreativestudios-crm`). Future passes should append a dated section here instead of starting a new file.

## Current state (2026-12-22)

**Latest development branch:** `cursor/payment-reservations-accounting-e21a`, targeting `feat/ec-studio-os-backend` from `5aff2a05f`. Studio OS remains the invoice and payment ledger. Invoice-level payment reservations, refund/dispute accounting, staging synthetic portal authorization, and client payment UX are in source. Production main is unchanged.

## 2026-12-22 — staging retest of 9e375f00

Retested https://eccreativestudios-qw4287izy-elicastas-projects.vercel.app (commit `9e375f00`).

- Deposit and balance: PASS. Luxe $895.00 / $268.50 / $626.50; with Fine art print $1,020.00 / $306.00 / $714.00, including after acceptance.
- Duplicate approval: PASS. One owner approval event; amounts unchanged.
- Quote locking and form refresh: PASS. Accepted choices stayed locked across reload.
- Story Room branding: PASS on `/demo/client-documents?workspace=story` and `/demo?workspace=story`. No Pixieset client path.
- Mobile 390px: PASS, with a low-contrast “Save choices” control on the proposal panel. That contrast is corrected in this payment pass.
- Authenticated `/`, `/documents`, `/settings` and `/portal` QA: BLOCKED. Those routes redirect to login and no owner credentials were used.
- `/api/health` still returned 503 because provider operations were disabled on that commit.

## 2026-12-22 — unified payment ledger

Studio OS invoices and `payments` remain authoritative. Stripe, Zelle and Pixieset can collect only the remaining Studio OS balance.

### Stripe
- Reused `/api/stripe/checkout` and the signed `/api/stripe/webhooks` path.
- Checkout now accepts `deposit`, `remaining` or `full`. Amounts are computed on the server from invoice cents and the stored deposit snapshot. Client totals are ignored.
- Checkout offers card and Link; Apple Pay and Google Pay appear when Stripe Checkout considers the wallet eligible.
- Staging checkout and webhooks require `sk_test_` plus `STRIPE_WEBHOOK_SECRET`. Live keys are rejected on staging.
- Webhooks reconcile `checkout.session.completed`, failed payments, `charge.refunded` and dispute events. Duplicate Stripe event IDs and payment intents do not create a second receipt.
- Owner/admin refunds call Stripe with an idempotency key. The webhook writes the refund and reopens the invoice balance.

### Zelle
- Each workspace can store a verified recipient in Settings. Only owner/admin can save it.
- Clients see recipient, amount and invoice reference, then report a payment with an optional note.
- Reports enter `studio_zelle_reports` as `pending`. A screenshot or client claim never changes `amount_paid`.
- Owner/admin verification requires a `DEMO-` bank reference in this staging branch, matches the reported cents, rejects overpayment, and writes one `zelle_verified` receipt.

### Pixieset
- EC Creative Studios keeps the Grok transfer workflow and human transfer verification.
- `studio_record_pixieset_payment` now refuses Story Room and refuses any amount above the current Studio OS balance after Stripe or Zelle receipts.
- The documents packet shows the current outstanding remainder so a later Pixieset collection cannot ignore earlier ledger payments.

### Schema
- New migration: `supabase/migrations/20261222042850_studio_unified_payments.sql`.
- Adds payment settings, Zelle reports, checkout session tracking, receipt numbers, dispute status, and ledger RPCs.
- AI/agent roles cannot verify Zelle, refund, or mark invoices paid. Those RPCs require owner/admin or the signed Stripe service role.

### Verification
- `npm test` — 62 tests passed.
- `npm run test:grok` — 18 offline checks passed.
- `npm run diagnostics` — passed.
- `npm run build` — Next.js 15 production build passed.
- SQL suite `tests/database/studio_unified_payments.sql` is written as a rollback-only staging test. It was not executed in this environment: no database client or staging SQL credentials were available, and the migration has not been applied.

### Remaining blockers
1. Apply `20261222042850_studio_unified_payments.sql` to isolated `ec-studio-os` staging only. Do not apply it to production.
2. Run `tests/database/studio_unified_payments.sql` and the earlier rollback suites on that isolated project.
3. Install Stripe **test** keys on the `feat/ec-studio-os-backend` preview: `STRIPE_SECRET_KEY=sk_test_...` and `STRIPE_WEBHOOK_SECRET`. Point a test webhook at `/api/stripe/webhooks`.
4. Authenticated browser QA still needs the owner login. Confirm deposit Checkout, Zelle pending queue, Story Room isolation, and that a paid Studio OS invoice cannot be collected again through Pixieset.
5. Staging Zelle verification currently accepts only `DEMO-` bank references, matching the existing Pixieset test-reference guard.

### Earlier workspace baseline

The repo has two surfaces:

- **Production workspace** (`/`, `src/features/platform/`) — Supabase-backed staff CRM. Stays closed until env is configured. Not the screen where the demo issues below were observed.
- **Local prototype** (`/demo`, `src/features/eccs/`) — the high-fidelity admin CRM and client portal. Records live in a reducer and `localStorage` (`eccs-crm-v8`). This is the surface changed in this pass.

Business switching lives in two places, both from `origin/feat/frost-workspace-foundation` (`b5a27e68`) and kept on this branch:

- **Production CRM** (`src/lib/workspaces.js`, `WorkspacePicker`): staff memberships choose EC Creative Studios, The Story Room, or the owner-only All Businesses overview. `?workspace=` is checked on the server. All Businesses is navigation, not a write scope. Settings and contact links keep the workspace id.
- **Demo** (`src/features/eccs/lib/demo-workspaces.js`): the same three choices, each with its own `localStorage` key (`eccs-crm-v8:eccs` and `eccs-crm-v8:story`). The Story Room demo is a separate synthetic wedding-story record set. It does not share clients with EC Creative Studios.

Studio identity (name, Miami location, address, phone) lives on `studioSettings` and is set per workspace. Do not collapse the quote → contract → deposit → project → portal → gallery gates. Forward pipeline moves go through `force_stage`, which creates the missing records in order.

Booking gates that must keep working:

1. Quote accepted before a contract is meaningful.
2. Contract signed before the project is created (`maybeCreateProjectForClient`).
3. Deposit/invoice paid before the client is booked.
4. Portal editor stays locked until the project exists.
5. Gallery delivered is a session flag, not a shortcut around payment.

## This pass

### Demo writes stay on the device

`/demo` was issuing `POST /api/push/subscribe` when notifications were enabled. That route expects an organization membership and a deployed preview answered `405 Preview is read-only on the server`.

- `isDemoMutation()` treats same-origin POST/PUT/PATCH/DELETE on `/demo` as local-only.
- `ECCSPrototype` installs a fetch guard so those calls resolve locally and never hit the server.
- Push registration on `/demo` skips the subscribe request and keeps the device in reducer state / `localStorage`.
- GET requests (link previews) still go to the network.
- Top bar copy: “Demo · saved on this device”.

Storage key bumped from `eccs-crm-v7` to `eccs-crm-v8` so Miami fixtures and relative dates replace an older Dallas snapshot. Reset demo still clears the key.

### URL sync

`/demo` still opens the dashboard. Sections are real paths, so refresh and Back/Forward keep the screen:

- `/demo/pipeline`, `/demo/calendar`, `/demo/clientMessages`, …
- `/demo/portal` and `/demo/portal/messages` for the client portal
- `?client=<id>` for the selected record

`app/demo/page.jsx` is unchanged so the production-disable check still sees it. `app/demo/[...slug]/page.jsx` re-exports that page. Unknown slugs fall back to the dashboard. Routes outside `/demo` are not rewritten.

### Status labels

`src/features/eccs/lib/status.js` is the single map for codes such as `awaiting_schedule`, `planning`, `contract_pending`, `portal_access`, `converted`, and `partially_paid`. `StatusBadge` renders the label and tone. Admin sessions, emails, inquiries, quotes, contracts, invoices, and the client portal use it. Select values and reducer comparisons still store the raw code.

### Miami studio and relative dates

Contracts read photographer name and address from Branding (`studioSettings`), defaulting to EC Creative Studios, Miami, FL. The client portal uses that place when a session has no custom location.

Demo phones use 305 / 786 / 954. Daniel Andersson is in Coral Gables, FL. Session venues point at Mint Room Studios and Vizcaya.

`studioDate(offsetDays)` and `calendarWindow()` replace the fixed June/July 2026 stamps and the calendar “today” that was hard-coded to 22 July 2026. The calendar is a rolling 30-day window starting today. Template “created” stamps that are archive metadata (January 2026, June 2025) were left as document history.

### Dashboard

The hero is the studio, not a second “Selected Client” heading. With no uploaded photo it shows a cream panel plus a forest monogram and the studio place, with a link to Branding. The client card below remains the only “Selected Client” block.

### Safe delete

Delete on quotes, contracts, and invoices sits in an overflow menu and confirms before it runs. The reducer refuses the delete when:

- the quote is accepted or signed
- the contract is signed
- the invoice is paid or has any amount paid

Portal Editor “Remove” on a Plan & Prep step confirms before the step disappears.

### Pipeline

The board includes the full working lifecycle through **Completed** and **Gallery Delivered**, plus compact Lost and Archived columns. Cards drag forward only. A forward drop calls `forceStage`, so quote, contract, deposit, scheduling, completion, and gallery delivery are still created in order. Dragging backward does nothing and explains that Manual Override is the way back. Empty columns stay short until expanded or used as a drop target.

### Templates and inquiries

Contract names are one list: `CONTRACT_TEMPLATE_NAMES`. New contracts pick Maternity, Wedding, Branding, Event, or the standard agreement from the session type. The contract dropdown reads that list. The Wedding Photography Contract template now has coverage, payment, cancellation, usage, and signature modules (it was empty). Quote template label “Wedding Template” is now “Wedding Coverage Quote”, matching the package.

Inquiry counts: All is the whole inbox. New, In Progress (`approved`), Follow-up (`follow_up` or `sent`), Converted, and Lost do not overlap. Follow-up used to include `approved`, so it double-counted In Progress. The current fixtures have no follow-up or sent inquiries, so that chip is 0 on purpose.

### Client portal unread badge and mobile nav

Portal Messages shows an unread count (studio messages without `readAt`) on the sidebar item and the bottom tab. Opening Messages marks those studio messages read.

Admin mobile bottom bar is Dashboard, Pipeline, Calendar, Messages, More. More opens the existing full nav drawer. Messages carries the unread client-message count.

## Verification

- `npm test` — 35 tests after the FROST merge, including demo routes, workspace isolation, Miami studio identity for both businesses, delete guards, and the mutation guard.
- `npm run diagnostics` — passed.
- `npm run build` — Next.js 15 production build passed, including its lint and type check. `/demo` and `/demo/[...slug]` both emit.

Not covered by an automated browser pass in this run: drag-and-drop hit targets, the confirm dialogs, and the phone bottom bar. The logic those screens call is covered by the reducer and route tests.

## FROST integration (2026-12-21)

Merged `origin/feat/frost-workspace-foundation` into `cursor/demo-ux-pass-eb7e` so pull request #1 carries both the workspace foundation and the demo UX pass.

- The demo bar has a Business select: EC Creative Studios, The Story Room, and All Businesses. The choice is in the URL (`?workspace=story` or `?workspace=all`) along with the section and selected client, so refresh and Back/Forward keep the business.
- Preview deployments still answer non-GET requests with `405 Preview is read-only on the server`. The browser guard from the earlier pass stops `/demo` from sending those requests. Deep links under `/demo/` are allowed through the preview middleware; other app routes stay closed there.
- EC Creative Studios keeps the Miami photography fixtures. The Story Room uses its own catalog, venue, and headline (“Every guest has a story.”) with `businessName: "The Story Room"` and Miami as the city and address. A scrub removes Dallas, Plano, and 214-area leftovers from either workspace copy.
- All Businesses is an overview of the two demo workspaces. It does not mix their records.
- Production workspace selection, settings redirects, and the contact-profile back link from the FROST commit are unchanged.

## Backlog

1. **Production view URLs.** The Supabase workspace keeps its section in component state. `?workspace=` already selects the business. Section deep links are still demo-only.
2. **Story Room copy approval.** The Story Room catalog and “Jordan & Avery (Demo)” record are illustrative, as noted in `docs/FROST-WORKSPACES.md`. Replace them when the real offering is approved.
3. **Backward pipeline moves.** Drag is forward-only so the gates stay intact. A reverse move needs an explicit unwind (void signature, refund, unschedule) rather than deleting history.
4. **Follow-up fixture.** Add one real `follow_up` inquiry if the empty Follow-up chip should be visible in the demo story.
5. **Server push.** When Supabase auth exists, send `/api/push/subscribe` only from the production workspace, with `organizationId` in the body. The demo guard should stay.
6. **Calendar beyond 30 days.** Weddings dated `studioDate(60)` show in the list, not in the month grid. A month pager can extend the window.
7. **Template archive dates.** Seed “created” labels are still fixed historical dates. Move them onto `studioDate` if the Templates page should always look current.

## EC Studio OS backend staging (2026-12-21)

- Created a separate EC Studio OS Supabase project and applied the six existing CRM migrations plus RPC grants hardening. No original database or production deployment was changed.
- Verified 48/48 public tables have RLS enabled, private CRM storage is not public, and anonymous access to SECURITY DEFINER functions is denied. Server-side public intake is reserved for the rate-limited API service role.
- Initialized EC Creative Studios and The Story Room with their separate default lifecycle pipelines and lead sources. No real clients imported. Owner membership must be bound to the verified owner account after Auth user creation; All Businesses requires owner membership in both.
- Branch `feat/ec-studio-os-backend` is based on merged main (`35dd73dc`). Live staging requires Vercel Preview, `EC_STUDIO_OS_STAGING=true`, and the exact isolated database URL. All other previews retain the synthetic read-only guard. Staging provider routes are disabled; server key, Stripe, email, webhook and scheduler integrations remain pending. Do not reuse production credentials.
- The CRM prototype and booking gates are unchanged. The staging backend is not a migration of localStorage demo records and is not production-ready. Auth provisioning, RLS role-matrix testing, portal interaction tests and production readiness remain outstanding.

### Owner onboarding verification

- Prepared an expiring one-time enrollment for the requested owner identity in a private staging-only schema. The enrollment assigns active owner memberships in both businesses only after the Auth user is verified. It cannot be called through the Data API. No password or email is committed to this public repository.
- Transactional test passed: an unconfirmed synthetic identity received zero memberships; email confirmation granted exactly two owner memberships, consumed the enrollment, and the test transaction rolled back. An unassigned signed-in identity sees zero organizations.
- Verified a protected staging preview served the configured login page, redirected unauthenticated access to login, and blocked provider routes (503). Real owner login and client portal workflows still require an Auth account and new server-only credentials. Keep the demo's synthetic workspace isolation unchanged.


## 2026-12-21 — client document recovery

- Recovered the warm editorial styling and package/optional-extra selection patterns from ECCS prototype ClientApp/AdminApp and the ECCS-OS proposal design. Added an isolated `/demo/client-documents` route, guarded to Vercel Preview or local development, with two independent brand experiences.
- Quote choices, integer-cent totals, illustrative 30% deposit and immutable acceptance snapshots are synthetic and in-memory only. Invoice displays pending Pixieset handoff, never a fake paid state. No DB writes, client data, checkout or provider execution. Sample prices and deposit are not approved catalog terms.
- Added pricing tests. Production and the existing staging branch are untouched. Next: approve the visual design, then wire real document versions, client access, approval/audit records and a verified Pixieset handoff.


## 2026-12-21 — isolated business document workflow

- Added a shared deterministic command engine and a staff workflow panel in the recovered design. EC approves an immutable packet for Pixieset, reviews the transfer, then reconciles verified receipt amounts; Story Room approves its internal invoice with no Pixieset step. The CRM demo admin bar links to the correct business.
- Source-only guard prevents a new EC Stripe checkout; existing Story Room native checkout remains. No payment provider has been activated. Existing signed webhook path remains for already-issued checkout sessions.
- Roles, receipts and transfer are simulated in the preview; audit history is in memory. Persisting commands, authoritative roles and document versions in Supabase, Grok execution and actual payment adapter verification remain release gates. No production changes. Seven workflow scenarios passed locally using Node assertions.


## 2026-12-21 — persistent document workflows (private staging only)

- Applied four tracked migrations to isolated `ec-studio-os` only. Existing CRM proposals, invoices, invoice items and payments are authoritative. No new production data, provider keys or deployment changes. EC invoices require signed contract and exact frozen amounts, owner approval, external reference and human transfer verification; Story Room skips Pixieset. The DB blocks direct CRUD or legacy send bypass for managed drafts. Native Stripe remains the existing service-verified path; Pixieset reconciliation is service-only, with receipt uniqueness, amount/currency matching and overpayment rejection. No external adapter is active.
- Added authenticated owner/admin `/documents` workspace and EC authenticated editorial client proposal/invoice pages. Proposal optional items save and recalculate via versioned RPC, not browser amounts. Tax/discount quotes require studio revision to change options. Existing signed-contract invoice creation remains; no hardcoded prices or deposit assumption in persisted workflow.
- Ran rollback-only SQL suites before and after migration for actor/tenant denial, immutable pricing, idempotency, approval transitions, payment evidence and client quote ownership/version/options. No synthetic rows retained. Public RPC wrappers are security invoker; privileged functions live in a private schema and authenticate membership explicitly. Provider operations remain disabled; UI login and actual agent/payment handoff still need end-to-end verification.


## 2026-12-21 — main release / Grok test readiness

- Before main release, restricted the new client payment routing to private staging so production checkout and portal behavior remain unchanged. Staging portal links remain on the staging host; staging email delivery and real client invitations are blocked at server actions. The two preview intake edge-function source files are now restricted to the isolated project and expect their digests in environment variables for future redeployment. Existing deployed edge functions were not changed.
- Added `docs/GROK-TEST-HANDOFF.md` and a credential-free `npm run test:grok` runner with packet generation and strict simulated-response verification. Fourteen offline cases passed. Vercel builds now run the Vitest suite and Grok smoke harness before Next build. No Grok provider call, live Pixieset draft, real payment, production database migration or edge-function deployment is authorized by this code release.


## 2026-12-21 — Grok QA remediation branch

- Isolated branch fix/grok-qa-document-ledger from b3f92465. No production deployment, database changes, payments, provider calls or email.
- New staging-only invoice RPC copies the accepted quote, including selected optional lines, tax/discount, quantities and explicit deposit. Enrolls the draft atomically; duplicate requests return the same invoice, conflicting terms fail. Legacy quote-linked drafts cannot enroll/open without binding. New database migration must be applied to isolated staging before authenticated preview testing; do not apply in production.
- Shared packet schema v1 and DEMO-only references, demo persistence, audit timestamps and references, pre-acceptance invoice tab locked, Story Room sidebar/portal editor fixes and staging Pay hidden. Remaining: staff package/add-on authoring, live gateway, authenticated browser QA, full build/CI, wider Story Room template branding audit.
- 16 offline Grok checks passed. Existing workflow and new snapshot invoice SQL regression tests passed using rollback-only transactions on isolated staging. No synthetic rows retained.


## 2026-12-21 — staff quote builder QA

- Staging-only composer reads the workspace catalog, supports reusable packages/add-ons and custom lines, exactly one default package, selected optional extras, explicit deposit percentage and idempotent creation. Client can save or accept one package; Story Room accepts internally. Quote-selected deposit is enforced when generating the invoice. Builder acceptance does not enqueue live automations.
- SQL rollback checks passed for Story Room and EC client ownership/selection and actual invoice creation from accepted terms; pricing smoke passed. No production changes. Authenticated hosted browser QA remains pending.

- Applied and verified both migrations only in dedicated ec-studio-os staging; tracked migration versions 20261222031810 and 20261222031816. Both new database suites passed after application. No synthetic rows retained from SQL tests.


## 2026-12-21 — browser QA P0 remediation

- Diagnosed contact 404 via Supabase edge logs: contact embed returned HTTP 300 while contact list returned 200. Replaced contact/organization embeds with separately RLS-scoped reads and meaningful error paths. Did the same for portal memberships and client documents.
- Owner/admin-only staging simulation enables explicit synthetic-contact acceptance, then atomic test contract acceptance and quote-derived invoice enrollment. No client signature record, live automation, email or payment. Actual signed contracts still require owner review via create invoice. Added internal package selection, catalog panel, role-gated invoice creation, and QA reference/choice controls.
- Story Room reload URL, portal sidebar, dashboard monogram and newly generated demo contract clauses corrected. Packet identifiers intentionally remain document-specific: demo human-readable fixture ID and persisted UUID avoid collisions; same schema/version. Existing production stays unchanged.
- QA rollback suite verifies invoice amounts, deposit, retry, approval gate and no fabricated signature.

- Installed QA-only migration 20261222033150 on isolated staging and reran EC and Story Room rollback suites successfully. No client signatures or data retained by tests.


## 2026-12-21 — QA cleanup after 71085291

- Staging migration `20261222035110_studio_qa_versioned_choices` applied; stale quote saves now reject and duplicate owner approval returns existing state.
- Invoice deposit and remainder are shown using stored snapshot cents; pending UI buttons prevent repeat submit. Workspace-specific contract title, demo loading/title and gallery copy, form refresh and row wrapping improved.
- Separate workspace membership and organization queries remove the remaining selected embeds. Synthetic QA records retained. No production migration, payment, email or Pixieset transfer.
- Regression tests: revised quote builder, EC quote builder, and invoice workflow rollback suites passed before applying the migration. Retest hosted UI before promoting anything.


## 2026-12-21 — payment staging preflight
- Corrected Zelle request ambiguity and scoped replay to the authorized invoice/workspace; fixed verified Stripe refund/dispute state updates and cents test. Unified payments, quote builder, EC quote builder and invoice workflow passed rollback runs against isolated staging.
- Payment mode remains test only. The existing checkout creates an external session before persisting it and swallows insert failures; concurrent checkout attempts or different payment channels may charge before a ledger overpayment rejection. Do not enable live payments until an invoice-level reservation/expiration and reconciliation flow is implemented and tested. PIXIESET balances are ledger caps, not external invoice cancellation.
- Stripe account credentials are not available for the intended studio; do not use the unrelated Send Toolkit account.

- Staging migration applied with recorded history version `20261222042850`. The repository migration filename is aligned to that version. No production changes.

## 2026-12-22 — payment reservations, accounting and staging QA

Follow-up against `feat/ec-studio-os-backend` at `5aff2a05f`. No production merge, live keys, real payments, invitation emails or bank credentials.

### Reservations
- New migration `supabase/migrations/20261222053615_studio_payment_reservations.sql`.
- `studio_reserve_invoice_payment` locks one active reservation per invoice before Stripe Checkout or Zelle instructions.
- Deposit, remaining and full purposes are mutually exclusive. Stripe, Zelle and an unverified Pixieset invoice cannot collect at the same time.
- Stripe idempotency keys are `reserve:<reservation id>`. Checkout fails closed if session persistence fails.
- Stripe reservations release only after `checkout.session.expired` or verified settlement. A cancel URL visit does not release the lock.
- Zelle is reserved before recipient instructions are shown. A client report still cannot mark an invoice paid.
- `verify_zelle` / `reject_zelle` now require matching invoice and workspace IDs, and the reported purpose must still match the payable amount.

### Accounting
- `studio_document_private.test_reference_guard()` is `CREATE OR REPLACE` in `20261222031810` and again in the new migration so a clean replay succeeds.
- Refunds are applied by individual Stripe refund ID. Pending refunds do not change `amount_paid`. A later succeeded event applies once. Multiple partial refunds subtract only their own amounts.
- Lost disputes reopen only the unrefunded remainder, once. A later win restores that amount. Duplicate lost events do not subtract twice.
- Payment evidence stays immutable except verified status and dispute fields.

### Staging QA
- Owners can authorize synthetic `@example.invalid` portal accounts without sending invitations.
- Staging-only owner controls can simulate payment failure, refund, lost dispute and won dispute.
- Optional Zelle confirmation uploads use private `crm-private` storage scoped to the contact and workspace.
- Draft builder quotes can be edited. Proposal rows show line items. Sending or accepting a proposal advances the opportunity past New inquiry.
- Staging send actions explain that email is disabled instead of offering a generic retry.

### Verification
- Clean local migration replay from `202607200001` through `20261222053000` succeeded, including `test_reference_guard()`.
- SQL rollback suites passed locally: invoice workflow, quote acceptance, quote builder, EC quote builder, snapshot invoice, QA sign/invoice, Story invoice, unified payments, and payment reservations.
- `npm test` — 68 tests passed.
- `npm run test:grok` — 18 offline checks passed.
- `npm run diagnostics` — passed.
- `npm run build` — Next.js 15 production build passed.

### Remaining blockers
1. Apply `20261222053615_studio_payment_reservations.sql` to isolated `ec-studio-os` staging only.
2. Add Stripe **test** keys on the preview: `STRIPE_SECRET_KEY=sk_test_...` and `STRIPE_WEBHOOK_SECRET`. The current `feat/ec-studio-os-backend` preview env has the isolated Supabase URL and staging flag, but no Stripe keys.
3. Point a Stripe test webhook at `/api/stripe/webhooks`, including `checkout.session.expired`, refund and dispute events.
4. Create the synthetic portal Auth users from the contact page after the migration is applied. Do not enable invitation email.
5. Authenticated browser QA still needs owner and synthetic client logins.


## 2026-12-22 staging preflight
- The reservation and unified-payment rollback suites passed against the actual isolated Supabase project. Tightened positive Pixieset-balance blocking and aligned portal controls, added regression coverage; allowed exactly two authenticated staging-only upload routes through middleware; added reserved example.test fixture emails to synthetic portal authorization.
- Stripe sandbox credentials remain absent; live payment providers remain disabled. No production changes.

- Applied corrected reservation migration to isolated staging as `20261222053615`; all five rollback suites passed after application. Main and production remain unchanged.


## 2026-12-22 — staging portal auth and synthetic accounting QA
- Supabase edge logs confirmed 401 from staging admin contact lookups; Vercel branch service-role variable is present but write-only. Replace with a valid staging project credential, never production. Portal auth uses membership-scoped contact lookup and surfaces admin API rejection instead of email mismatch; unique synthetic contacts enforced.
- Aligned synthetic example.test/QA recognition in SQL and UI. Added staged synthetic payment seed (pi_demo_, one per invoice, only synthetic owner/admin, no competing collection), duplicate replay, refund, lost/won dispute rollback test. Applied isolated migration 20261222061135; rollback regression passed after application.
- Added success feedback and payment activity audit display, disabled staging retry email and no provider send on staging. Production remains untouched. Stripe sandbox and portal login still need credential setup and authenticated retest.
