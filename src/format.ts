const shortDate = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function dateLabel(date: string | null) {
  const parsed = date ? Date.parse(date) : NaN;
  return Number.isNaN(parsed) ? "Unknown" : shortDate.format(parsed);
}

export function unitLabel(quantity: number, unit: string) {
  if (unit === "unit" && Math.abs(quantity) !== 1) return "units";
  if (unit === "pieces" && Math.abs(quantity) === 1) return "piece";
  return unit;
}
