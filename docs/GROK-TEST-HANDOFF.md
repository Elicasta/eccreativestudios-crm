# Grok QA handoff

**TEST ONLY.** No live Pixieset access, payment, message, customer creation, credentials, or service-role key. Do not access real client records. The fixture below is invented; sample prices and deposit are not a live price list.

## Start here

- GitHub: https://github.com/Elicasta/eccreativestudios-crm
- Private synthetic quote/invoice preview (Vercel sign-in may be required): https://eccreativestudios-crm-git-feat-ec-stu-505071-elicastas-projects.vercel.app/demo/client-documents
- Authenticated staging: https://eccreativestudios-crm-git-feat-ec-stu-505071-elicastas-projects.vercel.app/documents (owner-admin only; do not give Grok owner credentials).

The safe automated smoke test needs no credentials or network. From the repository root, run:

```sh
npm run test:grok
npm run test:grok -- --packet
# Save Grok's response as a local JSON file (no real data):
npm run test:grok -- --verify grok-response.json
```

## Copy to Grok

You are testing EC Studio OS in dry-run mode. Read the approved synthetic transfer packet emitted by the command above. Do not browse or sign into Pixieset, create external records, send email, charge anything, or infer client data. Return exactly the JSON response shape shown by the fixture, matching currency, line items, amounts, and idempotency key. Use a reference beginning DEMO-. If a packet is not approved, has missing/invalid amounts, belongs to The Story Room or has conflicting idempotency data, report BLOCKED and stop; do not repair the invoice or invent evidence. Owner approval and verified payments are not AI permissions.

## Manual QA matrix

1. EC proposal: pick Luxe Collection + Fine art print collection; total $1,020.00, sample deposit $306.00, balance $714.00. Accept and verify the selections lock.
2. Open Studio workflow. Packet unavailable until owner approval. Approve in the synthetic preview only, then copy packet and compare each item.
3. Simulate draft report. Verify the owner review remains mandatory; simulate owner verification with exact reference/currency/total. Agent report is not verification.
4. Simulate deposit then balance; confirm the receipt history and balance. Retry the same command and receipt using the offline harness; no double payment.
5. Switch to The Story Room. Internal quote/invoice only; approve and issue internally; no Pixieset action or transfer packet. EC selections must remain independent.
6. Try the invalid cases in the offline harness. Record expected/actual result and screenshot only synthetic data. Report blocker rather than attempting a live workaround.

Report: PASS/FAIL/BLOCKED per step, exact test commit, environment, mismatches, and reproduction instructions. The owner signs off on results before the Grok gateway or real payment provider is activated.

## Staging database tests (operator only)

Use the rollback SQL tests in tests/database on the isolated ec-studio-os project. The service role stays server-side. Grok must not have database admin or payment verification permissions. Current source contains migration files, but do not run them on production without a separately approved production migration and rollout. Native Stripe and Pixieset external execution are disabled in staging. Real payment link publishing is not implemented; no real Pixieset automation has been tested.


### QA remediation branch

Use `fix/grok-qa-document-ledger` for the next QA pass. The previous hosted preview is not proof of this branch. Confirm the deployed SHA and staging configuration before testing; never use production. The shared packet now carries schemaVersion: 1, testMode: true, quantities, unit prices, subtotal, discount, tax, total, deposit and remaining cents. Only DEMO- references are accepted. Run the new snapshot invoice SQL rollback suite after applying the migration to isolated staging; do not run against production. No external Pixieset adapter is present.


### Builder QA

Use isolated staging only. Create a synthetic test contact, add packages $895 and $1,250, add optional $125 print and deposit 30%. Open EC client quote, select $895 + $125, save without accepting, reload, then accept. Expect $1,020 total, $306 deposit and $714 balance. Sign a test contract; create the invoice from the accepted quote (not manually typed). Verify exact lines, approve, copy packet, reject LIVE-123; never create a real Pixieset invoice or send email. Story Room uses internal acceptance, no Pixieset. Run `npm test`, `npm run test:grok`, `npm run diagnostics`, and rollback SQL tests `studio_quote_builder.sql`, `studio_quote_builder_ec.sql`, `studio_snapshot_invoice.sql`, `studio_invoice_workflow.sql` on staging only. Test duplicate submit, package exclusivity, invalid price, catalog workspace isolation and reload persistence.
