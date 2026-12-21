export function inquiryMatchesFilter(inquiry, filter) {
  if (!inquiry) return false;
  if (!filter || filter === "all") return true;
  if (filter === "followup") {
    return inquiry.status === "follow_up" || inquiry.status === "sent";
  }
  if (filter === "approved") return inquiry.status === "approved";
  return inquiry.status === filter;
}

export function inquiryFilterCounts(inquiries = []) {
  const count = (filter) =>
    inquiries.filter((entry) => inquiryMatchesFilter(entry, filter)).length;
  return {
    all: count("all"),
    new: count("new"),
    approved: count("approved"),
    followup: count("followup"),
    converted: count("converted"),
    lost: count("lost"),
  };
}
