export const categories = [
  "Power tools",
  "Garden",
  "Kitchen",
  "Camping",
  "Other",
] as const;
export const conditions = ["Like new", "Good", "Well used"] as const;
export function dates(from: string, to: string, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const valid = (s: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s;
  if (
    !valid(from) ||
    !valid(to) ||
    from < today ||
    to < from ||
    Date.parse(to) - Date.parse(from) > 30 * 86400000 ||
    Date.parse(from) > now + 365 * 86400000
  )
    throw Error(
      "Choose a valid future date range of at most 31 days, within the next year.",
    );
}
export function overlaps(
  a: { from: string; to: string },
  b: { from: string; to: string },
) {
  return a.from <= b.to && b.from <= a.to;
}
export function text(value: string, label: string, max: number) {
  const clean = value.trim();
  if (!clean || clean.length > max)
    throw Error(`${label} must contain 1–${max} characters.`);
  return clean;
}
