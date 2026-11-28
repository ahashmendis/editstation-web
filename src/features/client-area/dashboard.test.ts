import { describe, expect, it } from "vitest";

import {
  cancelledProjectIds,
  clientDashboardCards,
  daysUntil,
  dueSoonCount,
  isRequestAwaitingStudio,
  paymentsToMake,
  paymentToMakeItem,
  recentlyUpdated,
  splitProjects,
  studioToday,
} from "./dashboard";
import type { ClientPaymentInfo } from "./schemas";
import { CLIENT_PROJECT_SECTIONS, clientProjectHref } from "./sections";

const milestone = (
  id: string,
  payment_status: string,
  due_date: string | null = null,
  seq = 1,
) => ({
  id,
  seq,
  kind: "deposit",
  amount: 100,
  currency: "LKR",
  due_date,
  invoice_issued_at: null,
  received_at: null,
  payment_status,
});

const info = (projects: ClientPaymentInfo["projects"]): ClientPaymentInfo => ({
  bank_details: null,
  projects,
});

const project = (id: string, client_status: string, last_update_at: string | null = null) => ({
  id,
  title: `Project ${id}`,
  client_status,
  last_update_at,
});

describe("client project sections", () => {
  it("has overview, updates and payments only", () => {
    expect(CLIENT_PROJECT_SECTIONS.map((s) => s.value)).toEqual([
      "overview",
      "updates",
      "payments",
    ]);
  });

  it("keeps the overview at the project's own URL", () => {
    expect(clientProjectHref("p1")).toBe("/client/projects/p1");
    expect(clientProjectHref("p1", "overview")).toBe("/client/projects/p1");
    expect(clientProjectHref("p1", "updates")).toBe("/client/projects/p1/updates");
    expect(clientProjectHref("p1", "payments")).toBe("/client/projects/p1/payments");
  });
});

describe("client dashboard helpers", () => {
  it("requests awaiting the studio are received or in review", () => {
    expect(isRequestAwaitingStudio("received")).toBe(true);
    expect(isRequestAwaitingStudio("in_review")).toBe(true);
    expect(isRequestAwaitingStudio("accepted")).toBe(false);
    expect(isRequestAwaitingStudio("not_taken_forward")).toBe(false);
  });

  it("lists only invoiced unpaid payments, soonest due first and undated last", () => {
    const rows = paymentsToMake(
      info([
        {
          project_id: "a",
          title: "A",
          milestones: [
            milestone("a1", "paid", "2099-01-01"),
            milestone("a2", "awaiting_payment", null, 2),
          ],
        },
        {
          project_id: "b",
          title: "B",
          milestones: [
            milestone("b1", "awaiting_payment", "2099-03-01"),
            milestone("b2", "awaiting_payment", "2099-02-01", 2),
            milestone("b3", "confirming", "2099-01-01", 3),
            milestone("b4", "not_invoiced", null, 4),
          ],
        },
      ]),
      new Set(),
    );
    expect(rows.map((r) => r.id)).toEqual(["b2", "b1", "a2"]);
    expect(rows[0]).toMatchObject({ project_id: "b", title: "B" });
  });

  it("leaves out a cancelled project's open invoices", () => {
    const payments = info([
      { project_id: "a", title: "A", milestones: [milestone("a1", "awaiting_payment")] },
      { project_id: "c", title: "C", milestones: [milestone("c1", "awaiting_payment")] },
    ]);
    const cancelled = cancelledProjectIds([project("a", "planning"), project("c", "cancelled")]);
    expect([...cancelled]).toEqual(["c"]);
    expect(paymentsToMake(payments, cancelled).map((r) => r.id)).toEqual(["a1"]);
    const cards = clientDashboardCards({
      projects: [project("a", "planning"), project("c", "cancelled")],
      payments,
      requests: [],
      today: "2099-01-01",
    });
    expect(cards.find((c) => c.key === "payments")?.count).toBe(1);
  });

  it("maps a payment to make to one row that opens the project's Payments", () => {
    const [row] = paymentsToMake(
      info([
        {
          project_id: "p1",
          title: "Film",
          milestones: [milestone("m1", "awaiting_payment", "2099-01-31")],
        },
      ]),
      new Set(),
    );
    expect(paymentToMakeItem(row)).toEqual({
      id: "m1",
      label: "Film",
      meta: "Deposit: 100.00 LKR",
      time: "Due 31 Jan 2099",
      href: "/client/projects/p1/payments",
    });
    expect(paymentToMakeItem({ ...row, due_date: null }).time).toBe("Awaiting payment");
  });

  it("counts days and payments due soon (overdue included)", () => {
    expect(daysUntil("2099-01-15", "2099-01-01")).toBe(14);
    expect(daysUntil("2098-12-31", "2099-01-01")).toBe(-1);
    const rows = paymentsToMake(
      info([
        {
          project_id: "a",
          title: "A",
          milestones: [
            milestone("1", "awaiting_payment", "2098-12-01"),
            milestone("2", "awaiting_payment", "2099-01-15", 2),
            milestone("3", "awaiting_payment", "2099-01-16", 3),
            milestone("4", "awaiting_payment", null, 4),
          ],
        },
      ]),
      new Set(),
    );
    expect(dueSoonCount(rows, "2099-01-01")).toBe(2);
  });

  it("lists recently updated projects newest first, without projects never updated", () => {
    const rows = recentlyUpdated(
      [
        project("a", "planning", "2099-01-01T10:00:00Z"),
        project("b", "planning", null),
        project("c", "completed", "2099-02-01T10:00:00Z"),
      ],
      5,
    );
    expect(rows.map((r) => r.id)).toEqual(["c", "a"]);
    expect(
      recentlyUpdated([project("a", "x", "2099-01-01"), project("b", "x", "2099-01-02")], 1),
    ).toHaveLength(1);
  });

  it("splits projects into in progress and finished", () => {
    const { inProgress, finished } = splitProjects([
      project("a", "planning"),
      project("b", "completed"),
      project("c", "on_hold"),
      project("d", "cancelled"),
    ]);
    expect(inProgress.map((p) => p.id)).toEqual(["a", "c"]);
    expect(finished.map((p) => p.id)).toEqual(["b", "d"]);
  });

  it("builds cards whose counts match their lists, waiting cards first, empty cards last", () => {
    const cards = clientDashboardCards({
      projects: [project("a", "planning"), project("b", "completed")],
      payments: info([]),
      requests: [{ request_status: "received" }, { request_status: "accepted" }],
      today: "2099-01-01",
    });
    expect(cards.map((c) => [c.key, c.count, c.owner])).toEqual([
      ["projects", 1, "studio"],
      ["requests", 1, "studio"],
      ["payments", 0, "you"],
    ]);
  });

  it("puts payments to make first, with a due-soon hint", () => {
    const cards = clientDashboardCards({
      projects: [],
      payments: info([
        {
          project_id: "a",
          title: "A",
          milestones: [milestone("1", "awaiting_payment", "2099-01-05")],
        },
      ]),
      requests: [],
      today: "2099-01-01",
    });
    expect(cards[0]).toMatchObject({
      key: "payments",
      count: 1,
      hint: "1 due soon or overdue",
      href: "/client/payments",
      owner: "you",
    });
    expect(cards.slice(1).every((c) => c.count === 0)).toBe(true);
  });

  it("today is the studio's date (Asia/Colombo, UTC+5:30)", () => {
    expect(studioToday(new Date("2099-05-06T18:00:00Z"))).toBe("2099-05-06");
    expect(studioToday(new Date("2099-05-06T18:31:00Z"))).toBe("2099-05-07");
  });
});
