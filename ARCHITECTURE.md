# Architecture

## Trust boundaries

```text
Public browser
  └─ inquiry API ── validation + honeypot + durable rate limit
                       └─ transactional database RPC

Authenticated staff browser
  └─ Next.js server actions / route handlers
       └─ Supabase user client ── RLS + organization membership

External providers
  ├─ Stripe webhook ── raw signature verification
  └─ Resend webhook ── Svix signature verification
       └─ service-role client ── idempotent trusted reconciliation

Scheduled worker
  └─ CRON_SECRET ── SKIP LOCKED claim ── duplicate-safe actions + retry
```

The service-role key is imported only by `src/lib/supabase/admin.js`, which is marked `server-only`. Browser code uses the publishable/anonymous key and depends on RLS.

## Separate application surfaces

- `NEXT_PUBLIC_APP_URL` is the private staff CRM host, normally `https://app.yourdomain.com`.
- `NEXT_PUBLIC_PORTAL_URL` is the client-facing host, normally `https://portal.yourdomain.com`.

Middleware rewrites the portal host root to the isolated `/portal` application and rejects CRM paths on that host. Requests for `/portal` on the staff host redirect to the portal host. The surfaces share authentication infrastructure and tenant data, but not navigation, authorization policies, or server actions.

## Data model

Every business table has `organization_id`, including normalized child tables. This deliberate denormalization makes RLS simple, indexable, and reviewable. Major domains are:

- Identity: `profiles`, `organizations`, `organization_members`, `client_portal_memberships`.
- CRM: `companies`, `contacts`, `lead_sources`, `tags`, `pipelines`, `pipeline_stages`, `opportunities`.
- Catalog: `services`, `packages`.
- Sales: `proposals`, `proposal_items`, `contracts`, `signatures`.
- Finance: `invoices`, `invoice_items`, `payments`, `refunds`, `webhook_events`.
- Delivery: `projects`, `project_members`, `appointments`, `availability_rules`.
- Operations: `tasks`, `task_templates`, `task_dependencies`.
- Forms and communication: `forms`, `form_fields`, `form_submissions`, `messages`, `email_templates`, `email_events`.
- Workflow: `automations`, `automation_steps`, `automation_runs`.
- Platform: `files`, `notifications`, `push_subscriptions`, `activity_logs`, `custom_fields`, `custom_field_values`, `idempotency_keys`, `api_rate_limits`.
- Session prep: `session_prep_states`, `session_prep_inspo`, `photoshoot_briefs`, `photoshoot_brief_sections`, `portfolio_items`, `concierge_messages`, `ai_jobs`, `ai_worker_credentials`, `ai_worker_heartbeats`.

## Reliability decisions

- Stripe events are unique by provider/event ID. Payment intents and charges are also unique.
- Payment reconciliation locks the invoice row and rejects wrong currency, non-positive payments, duplicates, and overpayments.
- Public submissions are unique per organization/idempotency key and run in one PostgreSQL transaction.
- Automation claims use `FOR UPDATE SKIP LOCKED`; task and email actions have action-level idempotency keys.
- Email status events use the provider event ID and never regress from a later state to an earlier state.
- Private storage paths start with the organization UUID; storage RLS validates membership from that path.
- Appointments for an assigned user use a database exclusion constraint, not a frontend availability check.

## Application layout

- `app/` — Next.js pages, server actions, and route handlers.
- `src/features/platform/` — production Supabase-backed workspace.
- `src/features/eccs/` — archived local prototype.
- `src/lib/` — server environment, auth, providers, API helpers, and Supabase clients.
- `src/domain/` — provider-independent validation and money helpers.
- `supabase/migrations/` — schema, RLS, storage, and transactional functions.
- `tests/` — fast domain and security-contract tests.
