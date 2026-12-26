# EC Creative Studios CRM

A multi-tenant Next.js and Supabase CRM foundation for the full service-business client lifecycle. The production workspace uses Supabase Auth, PostgreSQL RLS, Stripe, Resend, private Storage, signed webhooks, and a durable automation queue.

## What is live

- Secure password, signup/verification, magic-link, reset, persistent session, and logout flows.
- Organization membership and roles with RLS on every tenant-scoped business table.
- Live command center for contacts, pipeline, projects, invoices, tasks, activity, revenue, and outstanding balances.
- Staff lifecycle workspace for proposals, contracts, invoices, projects, scheduling, internal notes, portal invitations, and files.
- A separate authenticated client portal for proposals, signatures, payments, forms, messages, files, and profile preferences.
- Host-level CRM/portal isolation using `app.` and `portal.` domains backed by separate RLS capabilities.
- Lead creation and pipeline movement against real Supabase records.
- Published public inquiry flow that transactionally creates contacts, opportunities, submissions, notifications, activity, and automations.
- Stripe Checkout with webhook-verified invoice/payment reconciliation and idempotency.
- Resend sending and signature-verified delivery/open/click/failure events.
- Private signed file uploads and completion verification.
- Locking/retrying automation worker with email and task actions.
- Business/team/service/template/questionnaire/automation settings, provider health, and contact export.
- Client session prep with inspiration upload, EC Concierge, staff-reviewed photoshoot briefs, and a pull-based local AI worker.

The original high-fidelity local prototype is preserved at `/demo` for development reference and returns 404 in production unless explicitly enabled. It must not be used for real client data.

## Start

```bash
cp .env.example .env.local
npm install
npm run dev
```

Apply all migrations in `supabase/migrations` before creating the first organization. Full provider and deployment instructions are in [PRODUCTION_SETUP.md](./PRODUCTION_SETUP.md).

## Verify

```bash
npm run check
npm audit --omit=dev
```

## Documentation

- [Production audit](./PROJECT_AUDIT_2026.md)
- [Architecture and schema](./ARCHITECTURE.md)
- [Setup and deployment](./PRODUCTION_SETUP.md)
- [Readiness checklist and limitations](./PRODUCTION_READINESS.md)
- [Historical pre-backend audit](./SUPABASE_READINESS_AUDIT.md)
