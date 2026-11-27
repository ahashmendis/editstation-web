import { describe, expect, it } from "vitest";

import { isCurrentSection } from "./section-path";

const overview = { href: "/admin/projects/p1", label: "Overview", exact: true };
const pay = { href: "/admin/projects/p1/pay", label: "Pay" };

describe("isCurrentSection", () => {
  it("overview is current only on its exact path", () => {
    expect(isCurrentSection("/admin/projects/p1", overview)).toBe(true);
    expect(isCurrentSection("/admin/projects/p1/", overview)).toBe(true);
    expect(isCurrentSection("/admin/projects/p1/pay", overview)).toBe(false);
  });
  it("other sections match their own path and sub-paths only", () => {
    expect(isCurrentSection("/admin/projects/p1/pay", pay)).toBe(true);
    expect(isCurrentSection("/admin/projects/p1/pay/x", pay)).toBe(true);
    expect(isCurrentSection("/admin/projects/p1/payments", pay)).toBe(false);
    expect(isCurrentSection("/admin/projects/p1", pay)).toBe(false);
  });
});
