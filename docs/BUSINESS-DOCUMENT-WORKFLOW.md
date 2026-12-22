# Business document workflows

EC Creative Studios: quote selection → immutable invoice draft → owner/admin approval → Grok receives a minimal Pixieset draft transfer packet → agent reports external reference → human verifies reference, currency and total → verified payment evidence updates balance. Grok cannot approve, verify a transfer or mark an invoice paid. Payment links and client details are not included in the synthetic packet.

The Story Room: internal quote draft → owner/admin approves and opens internal invoice → native payment reconciliation. No Pixieset queue, transfer or client-facing quote requirement.

The demo is accessed from the CRM admin top bar or /demo/client-documents. It uses separate synthetic state per business and no network mutation. Roles are simulated. Copying the packet does not run Grok. The sample deposit is not an approved business policy.

Existing checkout API and client portal source now block new direct Stripe checkouts for the EC workspace slug; Story Room retains existing native Stripe checkout. Unknown/legacy organization slugs retain prior behavior. The signed Stripe webhook is unchanged to avoid losing reconciliation for already-issued checkout sessions. No provider credentials or production settings have been changed.

## Release gate

The transition model is deterministic and uses integer cents, immutable accepted line items, role checks, per-document command replay protection and receipt deduplication. Before rollout, persist command and receipt uniqueness transactionally (organization_id, document_id, version, command_id and provider, receipt_id), source actor roles from verified Supabase auth, bind the snapshot to existing proposal/invoice IDs and enforce server-side version/price checks. Never trust browser roles, totals or payment evidence. Implement separate verified payment adapters; Grok must receive only approved scoped payloads through a gateway and human-approved handoff. Do not enable real checkout or provider operations until this work and RLS, concurrency, webhook and end-to-end tests pass. Existing production stays untouched.
