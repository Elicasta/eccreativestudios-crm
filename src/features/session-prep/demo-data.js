export const DEMO_IMAGES = [
  "/demo/session-prep/maternity.jpg",
  "/demo/session-prep/brief-sheet.png",
  "/demo/session-prep/site.png",
];

export const DEMO_BRIEF = {
  concept: {
    title: "Berry Sweet Mama",
    paragraphs: [
      "Fresh strawberries, woven baskets, and soft linen blankets spread out for a little garden picnic.",
      "The children can sit beside you on the blanket, reach into baskets of berries, and just be themselves while you soak it in.",
      "Sweet, playful, and full of those little summer moments that feel small now but will mean everything later.",
    ],
    moodWords: ["Warm, summer day", "Fun", "Candid"],
  },
  shot_list: {
    shots: [
      { title: "Low angle with sky as background", image: DEMO_IMAGES[0] },
      { title: "Picking berries together", image: DEMO_IMAGES[0] },
      { title: "Detail shots of the little hands", image: DEMO_IMAGES[0] },
      { title: "Kids on picnic blanket, from above", image: DEMO_IMAGES[0] },
      { title: "Holding hands, kids holding basket", image: DEMO_IMAGES[0] },
      { title: "More overhead angles", image: DEMO_IMAGES[0] },
    ],
  },
  mood_board: {
    images: DEMO_IMAGES,
    conceptTextures: [],
  },
  color_palette: {
    swatches: [
      { name: "Soft charcoal", hex: "#2E2C2C" },
      { name: "Berry clay", hex: "#7F4021" },
      { name: "Garden green", hex: "#2E2C2C" },
      { name: "Warm linen", hex: "#F4E6D4" },
    ],
    wardrobeGuidance:
      "These colors were chosen based on the location and aesthetic vision of your photoshoot. Use these to help style your outfits.",
  },
  wardrobe: {
    tips: [
      "Soft linen, cream knits, and berry or clay accents will sit naturally in the garden.",
      "Choose clothes you can sit on a blanket in. Bare feet are welcome.",
      "Bring a light layer for the children and a hairbrush for a reset between setups.",
    ],
  },
  thank_you: {
    body: "Thank you for choosing Emma Cast Creative to capture this season of your life. We do not take it lightly that you would entrust the care of your memories to us. We are so grateful you are here.",
    signature: "Emma + Eli",
  },
  from_studio: {
    sessions: [
      { title: "Garden maternity picnic", image: DEMO_IMAGES[0], sessionType: "maternity" },
      { title: "Linen and wildflowers", image: DEMO_IMAGES[0], sessionType: "maternity" },
      { title: "Golden hour family walk", image: DEMO_IMAGES[0], sessionType: "family" },
    ],
  },
};

export const DEMO_PREP = {
  organization: { name: "EC Creative Studios" },
  contact: { first_name: "Maya", last_name: "Ellis" },
  project: {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Maya · Berry Sweet Mama",
    start_at: "2027-01-18T15:00:00Z",
    location: { name: "Garden picnic, Miami" },
  },
  state: {
    status: "collecting",
    unlocked_at: "2026-07-01T12:00:00Z",
    pinterest_url: "https://pin.it/example",
    notes: {
      vibe: "Warm summer picnic, candid and playful",
      wardrobe: "Cream linen, berry accents",
      mustHave: "Kids on the blanket, berry details",
      kidsPets: "Two children",
      locations: "Garden or park with shade",
    },
  },
};
