export const STATUS_LABELS = {
  awaiting_schedule: "Awaiting Schedule",
  planning: "Planning",
  scheduled: "Scheduled",
  completed: "Completed",
  contract_pending: "Contract Pending",
  contract_out: "Contract Out",
  portal_access: "Portal Access",
  converted: "Converted",
  new: "New",
  approved: "In Progress",
  sent: "Sent",
  draft: "Draft",
  viewed: "Viewed",
  accepted: "Accepted",
  declined: "Declined",
  signed: "Signed",
  paid: "Paid",
  partially_paid: "Partially Paid",
  lost: "Lost",
  archived: "Archived",
  active: "Active",
  follow_up: "Follow-up",
  not_started: "Not Started",
  not_ready: "Not Ready",
  awaiting_client_date: "Awaiting Client Date",
  ready_for_delivery: "Ready for Delivery",
  delivered: "Delivered",
  refunded: "Refunded",
  cancelled: "Cancelled",
  complete: "Complete",
  pending: "Pending",
  locked: "Locked",
  deposit: "Deposit",
  full: "Balance",
  balance: "Balance",
  not_created: "Not Created",
  gallery_delivery: "Gallery Delivery",
  availability: "Date Selection",
  calendar_invite: "Calendar Invite",
  booking_reminder: "Booking Reminder",
  quote: "Quote",
  invoice: "Invoice",
  contract: "Contract",
  payment_reminder: "Payment Reminder",
};

export function formatStatus(status) {
  if (status === null || status === undefined || status === "") return "";
  const key = String(status).trim();
  if (STATUS_LABELS[key]) return STATUS_LABELS[key];
  if (!key.includes("_") && /[A-Z]/.test(key)) return key;
  return key
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function statusTone(status) {
  const key = String(status || "");
  if (
    ["accepted", "signed", "paid", "completed", "delivered", "complete"].includes(
      key,
    )
  )
    return "done";
  if (
    ["sent", "viewed", "partially_paid", "scheduled", "active", "approved"].includes(
      key,
    )
  )
    return "info";
  if (
    ["declined", "cancelled", "refunded", "lost", "new", "follow_up"].includes(
      key,
    )
  )
    return "warn";
  return "neutral";
}
