# Production CRM audit — July 2026

## Executive finding

The archive was a thoughtful, unusually complete **local prototype**, not a deployable CRM. It had roughly twenty admin views, a client-portal preview, a large reducer, and believable document/payment interactions. All records lived in `localStorage`; the admin/client switch was presentation state, not authorization. Supabase, authentication, Stripe, Resend, durable jobs, file storage, RLS, migrations, and automated tests did not exist.

The production foundation added in this pass deliberately separates the old prototype (`/demo`) from the trusted workspace (`/`). The trusted workspace will not start without Supabase configuration and authenticated organization membership.

## Route inventory

### Production routes

- `/` — authenticated, real-data command center for metrics, contacts, pipeline, projects, invoices, and tasks.
- `/contacts/[id]` — staff lifecycle workspace for proposals, contracts, invoices, projects, scheduling, files, messages, notes, and portal invitations.
- `/settings` — organization, team, services, templates, questionnaires, automations, and integration health.
- `/portal` — authenticated client-only application; middleware moves it to the configured portal hostname.
- `/login` — password, signup, magic-link, and reset initiation.
- `/auth/callback` and `/auth/reset-password` — verified session exchange and password update.
- `/inquiry/[organization]/[form]` — published public inquiry form.
- `/payments/success` and `/payments/cancelled` — neutral Stripe return pages; neither assumes payment success.
- `/api/inquiries` — validated, rate-limited, idempotent lead capture.
- `/api/email/send` — authenticated Resend delivery with durable message status.
- `/api/resend/webhooks` — Svix-signature-verified delivery/open/click/failure events.
- `/api/stripe/checkout` — authenticated invoice balance checkout creation.
- `/api/stripe/webhooks` — raw-body signature verification and trusted payment reconciliation.
- `/api/files/upload-url` and `/api/files/complete` — signed private uploads and completion verification.
- `/api/files/[id]/download` — RLS-gated, short-lived client file download.
- `/api/export/contacts` — staff-authorized CSV export.
- `/api/health` — deployment and provider-configuration health response without secret disclosure.
- `/api/cron/automations` — authenticated, locking job worker with bounded retry.
- `/api/push/subscribe` — durable device subscription storage.
- `/api/link-preview` — authenticated and hardened against private-network access, oversized bodies, redirect loops, and slow upstreams.

### Development-only prototype

- `/demo` — the original reducer/localStorage admin UI and portal reference. Production returns 404 unless `ENABLE_DEMO=true`.

## Existing work preserved

- The brand language, dense navigation patterns, pipeline concepts, quote/contract/invoice UX, portal concepts, and reducer prototype remain intact.
- The original engineering review and Supabase mapping are preserved as historical context.
- Safe-area, mobile navigation, document locking, dependent-record deletion guards, and the existing diagnostic script remain.

## Critical defects found

| Severity | Finding                                                | Resolution                                                                                                                        |
| -------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Critical | No authentication or tenant boundary                   | Supabase SSR auth, protected routes, organization membership, roles, and RLS added                                                |
| Critical | Payment state could only be simulated client-side      | Stripe Checkout and signed webhook reconciliation added; invoice status changes only in trusted database function                 |
| Critical | All client data persisted in browser storage           | Production workspace now queries Supabase; local prototype isolated at `/demo`                                                    |
| High     | Archived Next.js version had published vulnerabilities | Upgraded to patched 15.5.x; dependency audit is clean after nested PostCSS override                                               |
| High     | Link preview could make arbitrary server requests      | Authentication, DNS/private-address checks, manual redirects, timeout, type check, and 512 KB cap added                           |
| High     | Push subscribe endpoint returned fake success          | Replaced with authenticated durable subscription persistence                                                                      |
| High     | No idempotency or worker locking                       | Unique provider/request keys, transactional RPCs, `FOR UPDATE SKIP LOCKED`, retries, and duplicate-safe task/message writes added |
| High     | No database constraints against double booking         | PostgreSQL exclusion constraint added for assigned team appointments                                                              |
| Medium   | No meaningful test suite                               | Domain, payment, RLS/security-contract, idempotency, and scheduling tests added                                                   |

## Current lifecycle map

1. A published inquiry form validates and submits a request.
2. A transaction creates or matches the contact, stores the submission, opens an opportunity, logs activity, notifies the team, and queues applicable automations.
3. Staff can add leads, move pipeline stages, and run the document-to-project lifecycle from a contact workspace.
4. Staff can invite the contact to the separate portal, schedule with database-level conflict protection, upload client-visible files, and keep internal notes hidden from clients.
5. Clients can accept proposals, sign contracts, submit questionnaires, message the studio, download released files, and open Stripe Checkout for an invoice balance.
6. Stripe Checkout uses the server-calculated invoice balance. Only a verified event records the payment and changes invoice/contact revenue.
7. Payment, inquiry, proposal, contract, and form events can queue duplicate-safe automations.

## Remaining launch work

The core staff and client journeys now have production screens and transactional server boundaries. Release is still gated on applying the migrations to staging, exercising the live RLS matrix, configuring production DNS and providers, testing Stripe webhooks in test mode, enabling monitoring/backups, and completing legal/privacy/accessibility review. Refund operations, inbound email, calendar-provider sync, SMS/social messaging, richer reports, and advanced automation conditions remain post-foundation product work.
