export const DEFAULT_STUDIO_SETTINGS = {
  businessName: "EC Creative Studios",
  studioLocation: "Miami, FL",
  studioAddress: "Miami, FL",
  phone: "(305) 555-0148",
  heroImageUrl: "",
  heroHeadline: "Admin first. Booking rules before everything else.",
};

export function studioIdentity(settings = {}) {
  const merged = { ...DEFAULT_STUDIO_SETTINGS, ...(settings || {}) };
  const place = [merged.studioAddress, merged.studioLocation].filter(
    (value, index, list) => value && list.indexOf(value) === index,
  );
  return {
    ...merged,
    place: place.join(" · ") || DEFAULT_STUDIO_SETTINGS.studioLocation,
  };
}
