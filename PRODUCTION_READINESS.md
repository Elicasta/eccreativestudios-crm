# Production readiness checklist

## Completed in this milestone

- [x] Repository, route, reducer, and historical audit reviewed.
- [x] Vulnerable framework upgraded; production dependency audit reports zero vulnerabilities.
- [x] Password, signup, verification callback, magic link, reset, session refresh, and logout.
- [x] Protected routes and explicit separation of production vs local prototype data.
- [x] Organizations, membership roles, and RLS for tenant-scoped tables.
- [x] Normalized schema, foreign keys, indexes, timestamps, soft deletion, audit logs, migrations, and starter seed.
- [x] Real-data command center with contacts, pipeline movement, projects, invoices, tasks, and activity.
- [x] Public branded lead capture with validation, spam honeypot, durable rate limiting, transactional writes, notifications, and deduplication.
- [x] Stripe Checkout session creation and signature-verified idempotent payment recording.
- [x] Resend transactional send and signature-verified delivery event ingestion.
- [x] Private signed uploads with MIME/size enforcement and organization storage policies.
- [x] Automation queue, locking, retries, duplicate-safe email/task actions, and failure state.
- [x] Database-level double-booking protection.
- [x] Security headers and SSRF hardening for link previews.
- [x] Separate staff CRM and authenticated client portal surfaces, with distinct hosts, navigation, permissions, and RLS policies.
- [x] Staff contact command center for proposal, contract, invoice, project, appointment, portal invitation, internal note, and file workflows.
- [x] Client proposal acceptance, contract signature evidence, Stripe payment handoff, questionnaires, portal messages, private files, and profile preferences.
- [x] Business/team/service/template/questionnaire/automation settings, integration health, and contact CSV export.
- [x] Unit/security-contract tests, reducer diagnostics, responsive browser QA, production build, and deployment documentation.

## Required before a real business launch

- [ ] Apply and validate migrations against a dedicated staging Supabase project.
- [ ] Run live role/RLS tests for owner, admin, manager, staff, contractor, client, and anonymous users.
- [ ] Add Stripe refund and failed-payment event workflows and test them in Stripe test mode.
- [ ] Add inbound email association, unsubscribe/suppression policy, and bounce/complaint operational alerts.
- [ ] Expand automation actions and conditions beyond the launch email/task workflow; add a dry-run preview.
- [ ] Add background cleanup for expired idempotency/rate-limit rows and abandoned uploads.
- [ ] Run the launch smoke suite against deployed staging with real Supabase, Stripe test mode, and Resend test recipients.
- [ ] Add error monitoring (for example Sentry), uptime checks, webhook failure alerts, database backups, and recovery rehearsal.
- [ ] Complete accessibility testing with keyboard, screen reader, 200% zoom, and mobile devices.
- [ ] Have contract language and signature evidence model reviewed by qualified counsel; no legal-compliance claim is made.
- [ ] Perform data protection/privacy review, retention schedule, export/deletion workflows, and vendor agreements.

## Known limitations

- The original `/demo` remains localStorage-based reference material and is disabled in production unless `ENABLE_DEMO=true`; it must never hold real client data.
- Automation actions currently support email and task creation only.
- Email inbound replies, SMS, Instagram, Google Calendar provider sync, subscriptions, and full refund handling are not connected.
- The authenticated signing ceremony stores identity, contract version, timestamp, IP, browser, and typed signature evidence, but still requires counsel review for the business's jurisdiction and contract language.
- Clients are invited into the portal; unauthenticated public proposal/contract/invoice guest links are intentionally not part of the launch path.
- Database migrations have static security tests here but still require execution against staging Supabase before launch.
