import { describe, expect, it } from "vitest";

import { nextStepHref, projectSectionForAction, projectSectionHref } from "./sections";

const id = "6f3c2d1e-0b4a-4c6d-8e9f-1a2b3c4d5e6f";

describe("projectSectionHref", () => {
  it("overview is the project's own URL (old links keep working)", () => {
    expect(projectSectionHref(id)).toBe(`/admin/projects/${id}`);
    expect(projectSectionHref(id, "overview")).toBe(`/admin/projects/${id}`);
  });
  it("other sections are sub-routes", () => {
    expect(projectSectionHref(id, "pay")).toBe(`/admin/projects/${id}/pay`);
    expect(projectSectionHref(id, "review")).toBe(`/admin/projects/${id}/review`);
  });
});

describe("projectSectionForAction", () => {
  it.each([
    ["review.comment_added", "review"],
    ["submission.submitted", "submissions"],
    ["revision_request.created", "submissions"],
    ["project.approved", "submissions"],
    ["client_milestone.verified", "pay"],
    ["client_milestones.created", "pay"],
    ["project_terms.agreed", "pay"],
    ["adjustment.offered", "pay"],
    ["project.auto_held", "pay"],
    ["assignment.offered", "editor"],
    ["asset.reported_inaccessible", "editor"],
    ["opportunity.published", "editor"],
    ["brief_confirmation.confirmed", "editor"],
    ["project.brief_version", "brief"],
    ["project.note_added", "activity"],
    ["project.created", "overview"],
    ["project.open", "overview"],
  ])("%s opens %s", (action, section) => {
    expect(projectSectionForAction(action)).toBe(section);
  });
  it("unknown or missing actions open the overview", () => {
    expect(projectSectionForAction("something.else")).toBe("overview");
    expect(projectSectionForAction(null)).toBe("overview");
  });
});

describe("nextStepHref", () => {
  it("adds the card to jump to when the step has one", () => {
    expect(nextStepHref(id, { section: "pay", anchor: "client-billing" })).toBe(
      `/admin/projects/${id}/pay#client-billing`,
    );
    expect(nextStepHref(id, { section: "overview", anchor: "edit-details" })).toBe(
      `/admin/projects/${id}#edit-details`,
    );
  });
  it("opens the section top without one", () => {
    expect(nextStepHref(id, { section: "submissions" })).toBe(`/admin/projects/${id}/submissions`);
  });
});
