import { describe, expect, it } from "vitest";

import { activityPeriodStart, parseActivityPeriod } from "./activity-period";

describe("parseActivityPeriod", () => {
  it("accepts only the listed periods", () => {
    expect(parseActivityPeriod("7d")).toBe("7d");
    expect(parseActivityPeriod(["24h", "x"])).toBe("24h");
    expect(parseActivityPeriod("8d")).toBe("");
    expect(parseActivityPeriod("2026-01-01")).toBe("");
    expect(parseActivityPeriod(undefined)).toBe("");
  });
});

describe("activityPeriodStart", () => {
  const now = new Date("2026-11-27T12:00:00Z");
  it("computes the start of the period", () => {
    expect(activityPeriodStart("7d", now)).toBe("2026-11-20T12:00:00.000Z");
    expect(activityPeriodStart("24h", now)).toBe("2026-11-26T12:00:00.000Z");
  });
  it("is null for all time", () => {
    expect(activityPeriodStart("", now)).toBeNull();
  });
});
