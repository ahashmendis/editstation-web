// The activity log's period filter (?since=). Only these values reach the query; anything else
// means all time. The dashboard's review-comments card links with since=7d so card and list match.

export const ACTIVITY_PERIODS = [
  { value: "24h", label: "Last 24 hours", ms: 24 * 60 * 60 * 1000 },
  { value: "7d", label: "Last 7 days", ms: 7 * 24 * 60 * 60 * 1000 },
  { value: "30d", label: "Last 30 days", ms: 30 * 24 * 60 * 60 * 1000 },
] as const;

export type ActivityPeriod = (typeof ACTIVITY_PERIODS)[number]["value"];

/** The validated period, or "" (all time). */
export function parseActivityPeriod(value: unknown): ActivityPeriod | "" {
  const raw = Array.isArray(value) ? value[0] : value;
  return ACTIVITY_PERIODS.some((p) => p.value === raw) ? (raw as ActivityPeriod) : "";
}

/** ISO timestamp the period starts at, or null for all time. */
export function activityPeriodStart(period: ActivityPeriod | "", now: Date = new Date()) {
  const found = ACTIVITY_PERIODS.find((p) => p.value === period);
  return found ? new Date(now.getTime() - found.ms).toISOString() : null;
}
