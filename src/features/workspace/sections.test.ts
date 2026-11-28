import { describe, expect, it } from "vitest";

import { EDITOR_PROJECT_SECTIONS, editorProjectHref, legacyTabRedirect } from "./sections";

const ID = "6f3c2d1e-0b4a-4c6d-8e9f-1a2b3c4d5e6f";

describe("editor project sections", () => {
  it("Overview is the project's own URL; other sections are sub-routes", () => {
    expect(editorProjectHref(ID)).toBe(`/editor/projects/${ID}`);
    expect(editorProjectHref(ID, "overview")).toBe(`/editor/projects/${ID}`);
    expect(editorProjectHref(ID, "submissions")).toBe(`/editor/projects/${ID}/submissions`);
    expect(editorProjectHref(ID, "pay")).toBe(`/editor/projects/${ID}/pay`);
  });

  it("lists every section once, Overview first", () => {
    const values = EDITOR_PROJECT_SECTIONS.map((s) => s.value);
    expect(values[0]).toBe("overview");
    expect(new Set(values).size).toBe(values.length);
    expect(values).toEqual([
      "overview",
      "brief",
      "submissions",
      "feedback",
      "files",
      "pay",
      "activity",
    ]);
  });
});

describe("legacyTabRedirect", () => {
  it("maps every Phase 1 tab to its route", () => {
    for (const tab of ["brief", "submissions", "feedback", "files", "activity"]) {
      expect(legacyTabRedirect(ID, tab)).toBe(`/editor/projects/${ID}/${tab}`);
    }
  });

  it("keeps the Overview for no tab, overview or an unknown value", () => {
    expect(legacyTabRedirect(ID, undefined)).toBeNull();
    expect(legacyTabRedirect(ID, "overview")).toBeNull();
    expect(legacyTabRedirect(ID, "nope")).toBeNull();
    expect(legacyTabRedirect(ID, "../admin")).toBeNull();
  });

  it("uses the first value of a repeated parameter", () => {
    expect(legacyTabRedirect(ID, ["files", "brief"])).toBe(`/editor/projects/${ID}/files`);
    expect(legacyTabRedirect(ID, [42])).toBeNull();
  });
});
