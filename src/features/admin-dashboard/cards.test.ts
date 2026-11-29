import { describe, expect, it } from "vitest";

import { attentionCards, attentionTotal, displayCount, type AttentionCounts } from "./cards";

const zero: AttentionCounts = {
  newInquiries: 0,
  applications: 0,
  clientPaymentsToVerify: 0,
  clientPaymentsOverdue: 0,
  submissionsToReview: 0,
  reviewComments: 0,
  editorPaymentsToApprove: 0,
  editorPaymentsToSend: 0,
  editorPaymentsOverdue: 0,
  accessReviews: 0,
};

describe("attentionCards", () => {
  it("has one card per queue, each opening a filtered admin list", () => {
    const cards = attentionCards(zero);
    expect(cards.map((c) => c.key)).toEqual([
      "newInquiries",
      "applications",
      "clientPaymentsToVerify",
      "submissionsToReview",
      "reviewComments",
      "clientPaymentsOverdue",
      "editorPaymentsToApprove",
      "editorPaymentsToSend",
      "accessReviews",
    ]);
    for (const c of cards) {
      expect(c.href.startsWith("/admin/")).toBe(true);
      expect(c.actionLabel.length).toBeGreaterThan(0);
    }
    expect(cards.find((c) => c.key === "clientPaymentsToVerify")?.href).toBe(
      "/admin/projects?filter=to_verify",
    );
    expect(cards.find((c) => c.key === "submissionsToReview")?.href).toBe(
      "/admin/projects?filter=in_review",
    );
    expect(cards.find((c) => c.key === "editorPaymentsToApprove")?.href).toBe(
      "/admin/earnings?status=pending_approval",
    );
  });

  it("puts waiting queues first and keeps the fixed order inside each group", () => {
    const cards = attentionCards({ ...zero, accessReviews: 2, applications: 1 });
    expect(cards.slice(0, 2).map((c) => c.key)).toEqual(["applications", "accessReviews"]);
    expect(cards[2]?.key).toBe("newInquiries");
  });

  it("mentions overdue editor payments in the send card", () => {
    const send = attentionCards({
      ...zero,
      editorPaymentsToSend: 3,
      editorPaymentsOverdue: 1,
    }).find((c) => c.key === "editorPaymentsToSend");
    expect(send?.hint).toBe("1 past the due date");
  });

  it("totals the waiting items (the overdue sub-count is not double counted)", () => {
    expect(attentionTotal(zero)).toBe(0);
    expect(
      attentionTotal({
        ...zero,
        newInquiries: 2,
        editorPaymentsToSend: 3,
        editorPaymentsOverdue: 3,
      }),
    ).toBe(5);
  });
});

describe("displayCount", () => {
  it("shows 100+ for a capped project queue and plain numbers otherwise", () => {
    const cards = attentionCards({ ...zero, clientPaymentsToVerify: 101, newInquiries: 250 });
    expect(cards.find((c) => c.key === "clientPaymentsToVerify")?.display).toBe("100+");
    expect(cards.find((c) => c.key === "newInquiries")?.display).toBe("250");
    expect(cards.find((c) => c.key === "clientPaymentsOverdue")?.display).toBe("0");
  });
  it("opens the moderation queue from the review comments card", () => {
    const card = attentionCards(zero).find((c) => c.key === "reviewComments");
    expect(card?.href).toBe("/admin/reviews");
    expect(card?.label).toBe("Review comments to moderate");
  });
  it("shows the exact review comments count (count-only read, no cap)", () => {
    expect(displayCount("reviewComments", 1500)).toBe("1500");
  });
});
