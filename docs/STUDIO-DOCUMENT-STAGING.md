# Persistent document staging

Open /documents after signing into the dedicated staging preview. Owner/admin membership is required. Use contact records to create real drafts through the existing CRM workflow; the invoice page enrolls those drafts, freezes amounts, and records the approval and transfer history. EC client portal users can view sent quotes and open invoices as editorial pages, and save optional quote items. Story Room is internal. Existing signed-contract gate is preserved.

All payment and AI services are disabled in staging. Only a trusted service can call the Pixieset receipt reconciliation function; this is a future verified adapter, not a payment scraper. No service credentials were added. Native Stripe checkout/webhooks already exist but are blocked on this staging host. No live payment link is generated or collected. Packages as mutually exclusive option groups still need a catalog schema; persisted quote options are optional line items. Existing quote discounts/taxes cannot be recalculated by changing selections without staff revision.

Run tests/database/studio_invoice_workflow.sql and tests/database/studio_quote_acceptance.sql in isolated staging using the SQL editor. Both run in transactions and roll back. Never execute test fixtures on production.

Grok QA instructions: [GROK-TEST-HANDOFF.md](./GROK-TEST-HANDOFF.md). The production checkout/portal behavior stays at the pre-staging baseline until explicitly enabled. Staging email sends and real client invitations are disabled; test logins must be provisioned deliberately. Source-only preview functions are restricted to the isolated project and require digest configuration on any future function redeploy.
