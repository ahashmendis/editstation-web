import { describe, expect, it } from "vitest";

import { parseNotice, withNotice } from "./notices";

describe("parseNotice", () => {
  it("returns the fixed message for a known key", () => {
    expect(parseNotice("project-created")).toMatchObject({
      key: "project-created",
      tone: "success",
    });
    expect(parseNotice(["inquiry-converted", "x"])?.key).toBe("inquiry-converted");
  });
  it("ignores unknown, inherited or crafted values", () => {
    expect(parseNotice("<script>alert(1)</script>")).toBeNull();
    expect(parseNotice("toString")).toBeNull();
    expect(parseNotice("__proto__")).toBeNull();
    expect(parseNotice("")).toBeNull();
    expect(parseNotice(undefined)).toBeNull();
    expect(parseNotice(null)).toBeNull();
  });
});

describe("withNotice", () => {
  it("adds the key as a query parameter", () => {
    expect(withNotice("/admin/projects/1", "project-created")).toBe(
      "/admin/projects/1?notice=project-created",
    );
    expect(withNotice("/a?b=1", "project-created")).toBe("/a?b=1&notice=project-created");
  });
});
