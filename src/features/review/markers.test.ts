import { describe, expect, it } from "vitest";

import { clusterMarkers, MIN_MARKER_GAP_PX } from "./markers";
import { reviewCommentSchema } from "./schemas";

const m = (id: string, positionMs: number) => ({ id, positionMs });

describe("clusterMarkers", () => {
  it("returns nothing without a duration or comments", () => {
    expect(clusterMarkers([m("a", 1000)], 0, 300)).toEqual([]);
    expect(clusterMarkers([], 60_000, 300)).toEqual([]);
  });

  it("keeps markers that are far enough apart separate", () => {
    const clusters = clusterMarkers([m("a", 0), m("b", 30_000), m("c", 60_000)], 60_000, 300);
    expect(clusters.map((c) => c.ids)).toEqual([["a"], ["b"], ["c"]]);
    expect(clusters.map((c) => c.leftPercent)).toEqual([0, 50, 100]);
  });

  it("groups markers closer than the minimum gap at 375px, keeping every comment", () => {
    // 3-minute video on a 343px track: 1 second is about 1.9px.
    const markers = [
      m("a", 10_000),
      m("b", 11_000),
      m("c", 12_500),
      m("d", 90_000),
      m("e", 90_500),
    ];
    const clusters = clusterMarkers(markers, 180_000, 343);
    expect(clusters.map((c) => c.ids)).toEqual([
      ["a", "b", "c"],
      ["d", "e"],
    ]);
    expect(clusters[0]).toMatchObject({ key: "a", positionMs: 10_000, lastPositionMs: 12_500 });
    expect(clusters.flatMap((c) => c.ids).sort()).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("measures the gap from the cluster's first marker, so a chain cannot grow without limit", () => {
    // Each step is 10px on a 600px track; the gap is 16px.
    const markers = [0, 1, 2, 3, 4].map((i) => m(`m${i}`, i * 1000));
    const clusters = clusterMarkers(markers, 60_000, 600, MIN_MARKER_GAP_PX);
    expect(clusters.map((c) => c.ids)).toEqual([["m0", "m1"], ["m2", "m3"], ["m4"]]);
  });

  it("sorts its input and clamps positions past the end", () => {
    const clusters = clusterMarkers([m("late", 70_000), m("early", 1000)], 60_000, 1000);
    expect(clusters.map((c) => c.key)).toEqual(["early", "late"]);
    expect(clusters[1].leftPercent).toBe(100);
  });

  it("assumes a narrow track before it is measured", () => {
    expect(clusterMarkers([m("a", 0), m("b", 2000)], 60_000, 0)).toHaveLength(1);
  });
});

describe("reviewer text characters", () => {
  const base = { token: "A".repeat(43), positionMs: "0", body: "Hi", reviewerLabel: "" };
  const ok = (patch: Record<string, string>) =>
    reviewCommentSchema.safeParse({ ...base, ...patch }).success;

  it("refuses zero-width, bidi-override and control characters in the name", () => {
    for (const ch of [
      "\u200b",
      "\u200d",
      "\u202e",
      "\u2066",
      "\ufeff",
      "\u0007",
      "\n",
      "\t",
      "\u0085",
    ]) {
      expect(ok({ reviewerLabel: `Ni${ch}mal` }), JSON.stringify(ch)).toBe(false);
    }
    expect(ok({ reviewerLabel: "Nimal Perera" })).toBe(true);
    expect(ok({ reviewerLabel: "නිමල්" })).toBe(true);
  });

  it("allows newlines in a comment but no other control or hidden characters", () => {
    expect(ok({ body: "Line one\nLine two" })).toBe(true);
    for (const ch of ["\u0007", "\t", "\u200b", "\u202d", "\u2069", "\ufeff", "\u0000"]) {
      expect(ok({ body: `Cut${ch}here` }), JSON.stringify(ch)).toBe(false);
    }
  });

  it("stores CRLF as LF", () => {
    const parsed = reviewCommentSchema.parse({ ...base, body: "Line one\r\nLine two" });
    expect(parsed.body).toBe("Line one\nLine two");
  });
});
