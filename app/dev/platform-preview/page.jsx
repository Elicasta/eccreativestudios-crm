import { notFound } from "next/navigation";

import ClientPortal from "@/features/platform/ClientPortal";
import ProductionWorkspace from "@/features/platform/ProductionWorkspace";

export default async function PlatformPreview({ searchParams }) {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ENABLE_DEMO !== "true"
  )
    notFound();
  const query = await searchParams;
  const org = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "EC Creative Studios",
    slug: "ec-creative-studios",
    currency: "USD",
    timezone: "America/New_York",
    branding: {},
  };
  const contact = {
    id: "22222222-2222-4222-8222-222222222222",
    first_name: "Maya",
    last_name: "Ellis",
    email: "maya@example.com",
    phone: "(416) 555-0184",
    kind: "client",
    lifetime_value: 2450,
    preferences: { communication: "email" },
    next_follow_up_at: "2026-08-02T14:00:00Z",
    created_at: "2026-07-10T14:00:00Z",
  };
  const project = {
    id: "33333333-3333-4333-8333-333333333333",
    contact_id: contact.id,
    name: "Maya · Editorial Portrait Session",
    status: "onboarding",
    start_at: "2026-08-18T18:00:00Z",
    end_at: "2026-08-18T20:00:00Z",
    location: { name: "Mint Room Studios" },
    client_checklist: [],
  };
  if (query?.surface === "crm") {
    return (
      <ProductionWorkspace
        organization={org}
        role="owner"
        user={{
          id: "44444444-4444-4444-8444-444444444444",
          email: "studio@example.com",
        }}
        error={null}
        data={{
          contacts: [contact],
          opportunities: [
            {
              id: "55555555-5555-4555-8555-555555555555",
              contact_id: contact.id,
              stage_id: "66666666-6666-4666-8666-666666666666",
              title: "Maya · Portrait",
              service_interest: "Editorial portrait session",
              value: 2450,
              probability: 80,
              updated_at: "2026-07-20T14:00:00Z",
            },
          ],
          stages: [
            {
              id: "66666666-6666-4666-8666-666666666666",
              name: "Contract sent",
              slug: "contract-sent",
              position: 6,
              probability: 80,
              is_closed: false,
              is_won: false,
            },
          ],
          projects: [project],
          invoices: [
            {
              id: "77777777-7777-4777-8777-777777777777",
              contact_id: contact.id,
              number: "INV-1001",
              status: "open",
              total: 1225,
              amount_paid: 0,
              balance_due: 1225,
              due_at: "2026-08-01T14:00:00Z",
              created_at: "2026-07-20T14:00:00Z",
            },
          ],
          tasks: [
            {
              id: "88888888-8888-4888-8888-888888888888",
              title: "Confirm wardrobe consultation",
              status: "todo",
              priority: 2,
              due_at: "2026-07-29T14:00:00Z",
              created_at: "2026-07-20T14:00:00Z",
            },
          ],
          activity: [
            {
              id: 1,
              summary: "Contract CON-1001 sent to Maya",
              created_at: "2026-07-20T14:00:00Z",
            },
          ],
          sources: [
            {
              id: "99999999-9999-4999-8999-999999999999",
              name: "Referral",
              slug: "referral",
            },
          ],
        }}
      />
    );
  }
  return (
    <ClientPortal
      user={{ email: contact.email }}
      membership={{
        organization_id: org.id,
        contact_id: contact.id,
        organizations: org,
        contacts: contact,
      }}
      error={null}
      data={{
        projects: [project],
        proposals: [
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            number: "QUO-1001",
            title: "Editorial Portrait Collection",
            status: "accepted",
            version: 1,
            currency: "USD",
            subtotal: 2450,
            discount_total: 0,
            tax_total: 0,
            total: 2450,
            accepted_at: "2026-07-18T14:00:00Z",
            created_at: "2026-07-16T14:00:00Z",
          },
        ],
        proposalItems: [
          {
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            proposal_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            name: "Editorial Portrait Collection",
            quantity: 1,
            unit_price: 2450,
            is_optional: false,
            is_selected: true,
          },
        ],
        contracts: [
          {
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            number: "CON-1001",
            title: "Photography Service Agreement",
            status: "sent",
            version: 1,
            content: [
              {
                title: "Scope of services",
                body: "A two-hour editorial portrait experience with planning, styling guidance, and a curated final gallery.",
              },
            ],
            sent_at: "2026-07-20T14:00:00Z",
            created_at: "2026-07-19T14:00:00Z",
          },
        ],
        signatures: [],
        invoices: [
          {
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            number: "INV-1001",
            status: "open",
            kind: "deposit",
            currency: "USD",
            subtotal: 1225,
            total: 1225,
            amount_paid: 0,
            balance_due: 1225,
            due_at: "2026-08-01T14:00:00Z",
          },
        ],
        invoiceItems: [
          {
            id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            invoice_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            name: "50% reservation deposit",
            quantity: 1,
            unit_price: 1225,
          },
        ],
        payments: [],
        appointments: [
          {
            id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
            project_id: project.id,
            type: "consultation",
            title: "Creative direction call",
            starts_at: "2026-08-02T18:00:00Z",
            ends_at: "2026-08-02T18:30:00Z",
            timezone: "America/New_York",
            status: "scheduled",
            location: { type: "video" },
          },
        ],
        forms: [
          {
            id: "12121212-1212-4121-8121-121212121212",
            name: "Session vision questionnaire",
            type: "questionnaire",
          },
        ],
        fields: [
          {
            id: "13131313-1313-4131-8131-131313131313",
            form_id: "12121212-1212-4121-8121-121212121212",
            key: "vision",
            label: "How do you want these images to feel?",
            type: "textarea",
            required: true,
            position: 0,
            options: [],
          },
        ],
        submissions: [],
        messages: [
          {
            id: "14141414-1414-4141-8141-141414141414",
            direction: "outbound",
            channel: "portal",
            status: "sent",
            body_text:
              "Your creative direction call is confirmed. I can’t wait to hear what you’re imagining.",
            sent_at: "2026-07-20T14:00:00Z",
            created_at: "2026-07-20T14:00:00Z",
          },
        ],
        files: [],
      }}
    />
  );
}
