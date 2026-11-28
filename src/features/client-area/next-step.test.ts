import { describe, expect, it } from "vitest";

import { CLIENT_STATUS_KEYS } from "./constants";
import { clientNextStep, STEP_OWNER_LABEL, type ClientStepState } from "./next-step";

const ID = "6f3c2d1e-0b4a-4c6d-8e9f-1a2b3c4d5e6f";
const PAYMENTS = `/client/projects/${ID}/payments`;

const state = (
  clientStatus: string,
  milestones: ClientStepState["milestones"] = [],
): ClientStepState => ({ projectId: ID, clientStatus, milestones });

const m = (payment_status: string, due_date: string | null = null) => ({
  payment_status,
  due_date,
});

describe("clientNextStep", () => {
  it.each([
    ["received", /preparing your project/],
    ["planning", /planning the edit/],
    ["in_production", /being edited/],
    ["finalising", /final version/],
    ["revisions_in_progress", /changes you asked for/],
  ])("%s with nothing to pay waits on the studio, without a button", (status, text) => {
    const step = clientNextStep(state(status, [m("not_invoiced"), m("paid")]));
    expect(step.by).toBe("studio");
    expect(step.text).toMatch(text);
    expect(step.action).toBeNull();
  });

  it("on hold says work is paused, without a button", () => {
    const step = clientNextStep(state("on_hold"));
    expect(step).toEqual({
      by: "studio",
      text: "Work is paused. Updates appear here as the project moves.",
      action: null,
    });
  });

  it.each(["completed", "cancelled"])("%s offers to start another project", (status) => {
    const step = clientNextStep(state(status, [m("paid"), m("refunded")]));
    expect(step.by).toBe("nobody");
    expect(step.action).toEqual({ label: "Start another project", href: "/client/projects/new" });
  });

  it("words completed and cancelled differently", () => {
    expect(clientNextStep(state("completed")).text).toMatch(/finished/);
    expect(clientNextStep(state("cancelled")).text).toMatch(/cancelled/);
  });

  it("a payment awaiting the client comes first, with its due date, and opens Payments", () => {
    const step = clientNextStep(
      state("in_production", [m("paid"), m("awaiting_payment", "2099-01-31")]),
    );
    expect(step).toEqual({
      by: "you",
      text: "A payment is waiting for you. The next one is due 31 Jan 2099.",
      action: { label: "See payment details", href: PAYMENTS },
    });
  });

  it("counts several waiting payments and names the soonest due date", () => {
    const step = clientNextStep(
      state("planning", [
        m("awaiting_payment", null),
        m("awaiting_payment", "2099-03-01"),
        m("awaiting_payment", "2099-02-01"),
      ]),
    );
    expect(step.text).toBe("3 payments are waiting for you. The next one is due 1 Feb 2099.");
  });

  it("a waiting payment without a due date says so plainly", () => {
    expect(clientNextStep(state("received", [m("awaiting_payment")])).text).toBe(
      "A payment is waiting for you.",
    );
  });

  it.each(["on_hold", "completed"])(
    "a waiting payment still comes first on a %s project (unpaid deposit hold, balance due)",
    (status) => {
      const step = clientNextStep(state(status, [m("awaiting_payment")]));
      expect(step.by).toBe("you");
      expect(step.action?.href).toBe(PAYMENTS);
    },
  );

  it.each(["awaiting_payment", "confirming"])(
    "a cancelled project with a payment %s never asks the client to pay",
    (status) => {
      const step = clientNextStep(state("cancelled", [m("paid"), m(status, "2099-01-31")]));
      expect(step).toEqual({
        by: "studio",
        text: "This project was cancelled. The studio will confirm any payment details with you.",
        action: { label: "Start another project", href: "/client/projects/new" },
      });
      expect(step.text).not.toMatch(/2099|waiting for you/);
    },
  );

  it("a cancelled project with nothing open has nothing to do", () => {
    expect(clientNextStep(state("cancelled", [m("not_invoiced"), m("refunded")]))).toEqual({
      by: "nobody",
      text: "This project was cancelled. When you are ready, you can start a new project.",
      action: { label: "Start another project", href: "/client/projects/new" },
    });
  });

  it("never promises anything on the studio's behalf", () => {
    for (const key of CLIENT_STATUS_KEYS) {
      expect(clientNextStep(state(key)).text).not.toMatch(/will be in touch|you will see/i);
    }
  });

  it("a payment being confirmed waits on the studio", () => {
    const step = clientNextStep(state("in_production", [m("confirming")]));
    expect(step.by).toBe("studio");
    expect(step.text).toMatch(/confirming it/);
    expect(step.action).toBeNull();
  });

  it("a pause or a closed project outranks a payment being confirmed", () => {
    expect(clientNextStep(state("on_hold", [m("confirming")])).text).toMatch(/paused/);
    expect(clientNextStep(state("completed", [m("confirming")])).by).toBe("nobody");
  });

  it("an unknown status key falls back to neutral words and leaks nothing", () => {
    const step = clientNextStep(state("assigned_to_editor"));
    expect(step).toEqual({
      by: "studio",
      text: "The studio will share updates here.",
      action: null,
    });
  });

  it("unknown payment keys are ignored", () => {
    expect(clientNextStep(state("planning", [m("weird")])).action).toBeNull();
  });

  it("every mapped status gives words, and only payments or closed projects give a button", () => {
    for (const key of CLIENT_STATUS_KEYS) {
      const step = clientNextStep(state(key));
      expect(step.text.length).toBeGreaterThan(10);
      expect(step.text).not.toMatch(/editor|deadline/i);
      expect(step.action !== null).toBe(key === "completed" || key === "cancelled");
    }
  });

  it("has a label for every owner", () => {
    expect(STEP_OWNER_LABEL).toEqual({
      you: "Your move",
      studio: "Waiting on the studio",
      nobody: "Nothing to do",
    });
  });
});
