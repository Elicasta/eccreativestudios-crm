# Agent log

Development log for the EC Creative Studios CRM (`Elicasta/eccreativestudios-crm`). Future passes should append a dated section here instead of starting a new file.

## Current state (2026-12-21)

The repo has two surfaces:

- **Production workspace** (`/`, `src/features/platform/`) — Supabase-backed staff CRM. Stays closed until env is configured. Not the screen where the demo issues below were observed.
- **Local prototype** (`/demo`, `src/features/eccs/`) — the high-fidelity admin CRM and client portal. Records live in a reducer and `localStorage` (`eccs-crm-v8`). This is the surface changed in this pass.

There is **no multi-business switcher** in this checkout. Admin vs client portal is `TopSwitcher`. Studio identity (name, Miami location, address, phone) now lives on `studioSettings` so a later EC Creative Studios / The Story Room / All Businesses switcher can swap that object without hardcoding a city into contracts. Do not collapse the quote → contract → deposit → project → portal → gallery gates. Forward pipeline moves go through `force_stage`, which creates the missing records in order.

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

- `npm test` — 25 tests, including `tests/domain/demo-pass.test.js` (labels, Miami fixtures, relative dates, delete guards, inquiry partition, demo routes, mutation guard).
- `npm run diagnostics` — passed.
- `npm run build` — Next.js 15 production build passed, including its lint and type check. `/demo` and `/demo/[...slug]` both emit.

Not covered by an automated browser pass in this run: drag-and-drop hit targets, the confirm dialogs, and the phone bottom bar. The logic those screens call is covered by the reducer and route tests.

## Backlog

1. **Business switcher.** Add EC Creative Studios / The Story Room / All Businesses on top of `studioSettings` without forking the reducer. This checkout does not have that UI yet.
2. **Production URL sync.** The Supabase workspace (`ProductionWorkspace`) still keeps its view in component state. Mirror the demo path scheme only if that shell should deep-link the same way.
3. **Backward pipeline moves.** Drag is forward-only so the gates stay intact. A reverse move needs an explicit unwind (void signature, refund, unschedule) rather than deleting history.
4. **Follow-up fixture.** Add one real `follow_up` inquiry if the empty Follow-up chip should be visible in the demo story.
5. **Server push.** When Supabase auth exists, send `/api/push/subscribe` only from the production workspace, with `organizationId` in the body. The demo guard should stay.
6. **Calendar beyond 30 days.** Weddings dated `studioDate(60)` show in the list, not in the month grid. A month pager can extend the window.
7. **Template archive dates.** Seed “created” labels are still fixed historical dates. Move them onto `studioDate` if the Templates page should always look current.
