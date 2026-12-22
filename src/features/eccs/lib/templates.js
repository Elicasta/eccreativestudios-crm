export const CONTRACT_TEMPLATE_NAMES = [
  "Standard Photography Agreement",
  "Maternity Session Contract",
  "Wedding Photography Contract",
  "Branding Agreement",
  "Event Agreement",
  "Milestone Package Agreement",
];

export const WEDDING_CONTRACT_MODULES = [
  {
    id: "c2m1",
    type: "coverage",
    label: "Coverage",
    body: "Coverage follows the wedding-day timeline agreed with {{client_name}}, from preparations through the reception, as described in the accepted quote.",
    required: true,
  },
  {
    id: "c2m2",
    type: "payment",
    label: "Payment schedule",
    body: "A retainer secures the date. The remaining balance is due before the wedding day. The date is released if the retainer is not received by the date on the invoice.",
    required: true,
  },
  {
    id: "c2m3",
    type: "cancellation",
    label: "Rescheduling and cancellation",
    body: "The retainer is non-refundable. One reschedule is available with written notice, subject to photographer availability.",
    required: true,
  },
  {
    id: "c2m4",
    type: "usage",
    label: "Usage rights",
    body: "The client receives a personal-use license to the delivered images. EC Creative Studios retains copyright and may use images for portfolio and marketing unless a privacy addendum is signed.",
    required: true,
  },
  {
    id: "c2m5",
    type: "signature",
    label: "Signature block",
    body: "Client signature: ____________________\nEC Creative Studios: ____________________",
    required: true,
  },
];

export function contractTemplateForSession(sessionType = "") {
  const value = String(sessionType || "").toLowerCase();
  if(value.includes("story")) return "Storytelling Service Agreement";
  if (value.includes("wedding")) return "Wedding Photography Contract";
  if (value.includes("maternity")) return "Maternity Session Contract";
  if (value.includes("brand")) return "Branding Agreement";
  if (value.includes("event")) return "Event Agreement";
  return "Standard Photography Agreement";
}
