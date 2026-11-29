import { describe, expect, it } from "vitest";

import { notificationHref, unreadBadge, type NotificationKind } from "./constants";

const id = "6f3c2d1e-0b4a-4c6d-8e9f-1a2b3c4d5e6f";

describe("notificationHref", () => {
  it.each<[NotificationKind, string]>([
    ["inquiry_new", `/admin/inquiries/${id}`],
    ["application_new", `/admin/applications/${id}`],
    ["applicant_response", `/admin/applications/${id}`],
    ["counteroffer", `/admin/projects/${id}/editor`],
    ["submission", `/admin/projects/${id}/submissions`],
    ["asset_inaccessible", `/admin/projects/${id}/editor`],
    ["project_auto_held", `/admin/projects/${id}/pay`],
    ["application_decision", "/apply"],
    ["application_request", "/apply"],
    ["invitation", `/editor/projects/${id}`],
    ["assignment_confirmed", `/editor/projects/${id}/brief`],
    ["revision_requested", `/editor/projects/${id}/feedback`],
    ["payment_paid", "/editor/earnings"],
    ["late_balance_payable", `/admin/earnings/${id}`],
    ["adjustment_offered", "/editor/earnings"],
    ["adjustment_answered", `/admin/projects/${id}/pay`],
    ["payout_details_changed", `/admin/earnings?editor=${id}`],
    ["interest_registered", `/admin/projects/${id}/editor`],
    ["review_comment_new", `/admin/projects/${id}/review`],
    ["opportunity_selected", `/editor/projects/${id}`],
    ["opportunity_not_selected", "/editor/opportunities"],
  ])("%s links to %s", (kind, href) => {
    expect(notificationHref({ kind, entity_id: id })).toBe(href);
  });
});

describe("unreadBadge", () => {
  it("hides the badge when nothing is unread", () => {
    expect(unreadBadge(0)).toBeNull();
  });
  it("shows small counts and caps large ones", () => {
    expect(unreadBadge(7)).toBe("7");
    expect(unreadBadge(150)).toBe("99+");
  });
});
