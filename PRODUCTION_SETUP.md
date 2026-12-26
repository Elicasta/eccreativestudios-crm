# Setup, deployment, and operations

## Local setup

1. Use Node.js 20.9 or newer.
2. Copy `.env.example` to `.env.local` and fill in real values. Never expose the service-role, Stripe, Resend, webhook, or cron secrets with a `NEXT_PUBLIC_` prefix.
3. Create a Supabase project. Apply every migration in `supabase/migrations` in filename order through the Supabase CLI or dashboard SQL editor.
4. In Supabase Auth, set the site URL to `http://localhost:3000` and add `http://localhost:3000/auth/callback` to redirect URLs.
5. Run `npm install`, then `npm run dev`.
6. Create an account at `/login`, verify the email, and create the first organization.
7. Run `supabase/seed.sql` after the organization exists to create the first published inquiry form and email template.

The live public form will be at `/inquiry/ec-creative-studios/general-inquiry` for the seed values.

## CRM and portal domains

Configure two hostnames for the same deployment:

- `NEXT_PUBLIC_APP_URL=https://app.yourdomain.com` for staff.
- `NEXT_PUBLIC_PORTAL_URL=https://portal.yourdomain.com` for clients.

Add both origins and their `/auth/callback` URLs to the Supabase Auth redirect allowlist. Clients visiting the portal hostname are routed only to the client application; CRM routes redirect away from that host.

Recommended DNS layout:

- `app.yourdomain.com` → the staff CRM deployment.
- `portal.yourdomain.com` → the same deployment, routed by host middleware to the client application.

Keep `ENABLE_DEMO=false` in every deployed environment.

## Resend

1. Verify the sending domain in Resend.
2. Set `RESEND_API_KEY` and a `RESEND_FROM_EMAIL` using that verified domain.
3. Create a webhook pointing to `https://YOUR_APP/api/resend/webhooks`.
4. Subscribe to sent, delivered, delivery delayed, bounced, complained, opened, clicked, failed, and suppressed events.
5. Copy its signing secret to `RESEND_WEBHOOK_SECRET`.

The handler verifies the raw body and Svix headers. Do not place a JSON parser or proxy body rewrite in front of it.

## Stripe

1. Set `STRIPE_SECRET_KEY` for the intended Stripe mode.
2. Create a webhook pointing to `https://YOUR_APP/api/stripe/webhooks`.
3. Subscribe to `checkout.session.completed` for the launch payment path. Refund and failed-payment operations must remain an explicit pre-launch limitation until their webhook workflows are enabled and tested.
4. Copy the endpoint secret to `STRIPE_WEBHOOK_SECRET`.
5. For local testing, use `stripe listen --forward-to localhost:3000/api/stripe/webhooks` and its temporary signing secret.

Do not mark invoices paid from the success return page. The implementation deliberately waits for the verified webhook.

## Session prep and local AI

Apply `20261226190000_session_prep_local_ai.sql` and `20261226193000_ai_overnight_batch.sql` with the other migrations.

The default AI path is the EC AI Server on Eli's Legion Go. It pulls jobs over outbound HTTPS. Do not put the Supabase service-role key on that machine.

1. In CRM Settings, rotate an EC AI Server token and copy it once.
2. Follow `local-worker/README.md` on the Legion: Node, Ollama models, `config.json`, and the logon scheduled task.
3. Optional cloud fallback stays off unless an owner enables it and these env vars are set: `AI_GATEWAY_API_KEY`, `AI_GATEWAY_MODEL`, `AI_GATEWAY_VISION_MODEL`, `AI_GATEWAY_EMBEDDING_MODEL`, and optional `AI_GATEWAY_IMAGE_MODEL`.
4. Daytime jobs are concierge replies and quick inspo tagging. Briefs, regenerations, embeddings, and concept images wait for the night window, default 11:00 PM-7:00 AM America/New_York, unless staff press Run now.
5. The cron worker sends unlock and publish emails, and a morning summary of briefs ready, failures, and remaining queue.
6. Invite Emily or a studio assistant from Settings with the Brief Reviewer role. That role can open `/reviews`, edit and publish briefs, and cannot open invoices, payments, settings, or worker tokens. Two-step approval is off by default.

## Scheduled automations

Call `POST /api/cron/automations` every minute with `Authorization: Bearer $CRON_SECRET`. The worker claims up to 20 jobs, uses row locks, retries with exponential backoff, and permanently fails after five attempts. Currently supported production actions are `send_email` and `create_task`.

## File storage

The migration creates a private `crm-private` bucket with a 50 MB limit and an explicit MIME allowlist. Upload flow:

1. Request `/api/files/upload-url` as an authenticated staff member.
2. Upload directly to the returned signed URL/token.
3. Call `/api/files/complete`; only then does the file become `ready`.

## Verification

Run `npm run check`. It executes the legacy reducer diagnostics, Vitest tests, and a production Next.js build. Also run migrations against a disposable Supabase project and exercise the RLS matrix with owner, admin, manager, staff, contractor, client, and anonymous accounts before launch. Verify both configured hostnames at desktop, 200% zoom, and narrow mobile widths.

## Deployment

- Deploy from this project directory, not the parent workspace containing unrelated lockfiles.
- Set every variable in `.env.example` in the hosting provider.
- Use separate Supabase, Stripe, and Resend projects/keys for preview and production.
- Configure HTTPS before registering provider webhooks.
- Apply database migrations before promoting the web build.
- Point the scheduler at `/api/cron/automations` only after `CRON_SECRET` is set.
- Enable platform error monitoring and alerts for 5xx responses, failed webhooks, and automation runs in `failed` state.

## Troubleshooting

- Login loop: confirm the Supabase URL/key and callback allowlist, and ensure proxies preserve `Set-Cookie` and no-store headers.
- Inquiry 404: publish the matching form and confirm organization/form slugs.
- Email 403: the `from` domain is not verified or does not match the Resend account.
- Stripe webhook 400: use the endpoint-specific secret and preserve the raw request body.
- File completion 409: the direct upload did not finish or used the wrong signed path.
- Automation retries: inspect `automation_runs.last_error` and the associated message/template/contact.
