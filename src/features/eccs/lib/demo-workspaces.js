export const DEMO_WORKSPACES = [
  { id: "eccs", name: "EC Creative Studios" },
  { id: "story", name: "The Story Room" },
];

export const demoStorageKey = (id) => `eccs-crm-v8:${id}`;

function scrubPlace(value) {
  if (typeof value === "string") {
    return value
      .replaceAll("Dallas–Fort Worth, TX", "Miami, FL")
      .replaceAll("Dallas-Fort Worth, TX", "Miami, FL")
      .replaceAll("Dallas, TX", "Miami, FL")
      .replaceAll("Plano, TX", "Coral Gables, FL")
      .replaceAll("Dallas Arboretum", "Vizcaya");
  }
  if (Array.isArray(value)) return value.map(scrubPlace);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, scrubPlace(entry)]),
    );
  }
  return value;
}

export function createDemoWorkspace(base, id) {
  const state = scrubPlace(JSON.parse(JSON.stringify(base)));
  for (const row of [...state.clients, ...state.inquiries]) {
    row.email = `${(row.id || "sample").replace(/[^a-z0-9_]/gi, "")}@example.com`;
    row.phone = "(305) 555-0100";
  }
  state.studioSettings = {
    ...state.studioSettings,
    businessName: "EC Creative Studios",
    studioLocation: "Miami, FL",
    studioAddress: state.studioSettings?.studioAddress || "Miami, FL",
    phone: state.studioSettings?.phone || "(305) 555-0148",
  };
  if (id !== "story") return state;

  const client = state.clients[2];
  const inquiry = state.inquiries.find((entry) => entry.clientId === client.id);
  const keep = [
    "quotes",
    "contracts",
    "invoices",
    "payments",
    "sessions",
    "portalProfiles",
    "messages",
    "notes",
    "activity",
    "emailLogs",
  ];
  for (const key of keep) {
    state[key] = state[key].filter((entry) => entry.clientId === client.id);
  }
  state.clients = [
    {
      ...client,
      name: "Jordan & Avery (Demo)",
      sessionType: "Wedding Storytelling",
      packageId: "pkg_story",
      tags: ["Wedding", "Story Room"],
      preferredLocationId: "loc_story",
      city: "Miami, FL",
    },
  ];
  state.inquiries = [
    {
      ...inquiry,
      name: "Jordan & Avery (Demo)",
      sessionType: "Wedding Storytelling",
      packageId: "pkg_story",
      notes: "Guest interviews and audio keepsakes",
      location: "Miami, FL",
      budgetRange: "Illustrative only",
    },
  ];
  state.selectedClientId = client.id;
  state.packages = [
    {
      id: "pkg_story",
      name: "Guest Story Experience",
      sessionType: "Wedding Storytelling",
      category: "event",
      description: "Sample guest interview recording and edited delivery.",
      price: 1200,
    },
  ];
  state.addons = [];
  state.marketingCampaigns = [];
  state.socialRules = [];
  state.scheduledEmails = [];
  state.emailLogs = [];
  state.activity = [];
  state.notes = [];
  state.messages = [];
  state.quotes = [];
  state.contracts = [];
  state.invoices = [];
  state.payments = [];
  state.sessions = [];
  state.locations = [
    {
      id: "loc_story",
      name: "Event venue (demo)",
      city: "Miami, FL",
      address: "To be confirmed",
    },
  ];
  state.portalProfiles = state.portalProfiles.map((profile) => ({
    ...profile,
    sessionVision: "Capture heartfelt memories from your guests.",
    sessionNotes: "Share your event timeline and venue details.",
    propList: ["Interview questions", "Guest list"],
    customLocation: "Event venue (demo)",
    galleryLink: { url: "", title: "", previewImage: "" },
    printStoreLink: "",
    visionImages: [],
    galleryImages: [],
  }));
  state.quoteTemplates = ["Blank Quote", "Guest Story Experience"];
  state.contractTemplates = [];
  state.emailTemplates = [];
  state.availability = [];
  state.studioSettings = {
    ...state.studioSettings,
    businessName: "The Story Room",
    studioLocation: "Miami, FL",
    studioAddress: "Miami, FL",
    phone: "(305) 555-0100",
    heroHeadline: "Every guest has a story.",
  };
  return state;
}
