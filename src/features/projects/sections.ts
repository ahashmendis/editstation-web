// The admin project workspace: one route per part of a project (UX-1). Overview lives at the
// project's own URL so every existing link to /admin/projects/<id> keeps working.

export const PROJECT_SECTIONS = [
  { value: "overview", label: "Overview" },
  { value: "brief", label: "Brief" },
  { value: "editor", label: "Editor" },
  { value: "pay", label: "Pay and billing" },
  { value: "submissions", label: "Submissions" },
  { value: "review", label: "Video review" },
  { value: "client", label: "Client updates" },
  { value: "activity", label: "Activity" },
] as const;

export type ProjectSection = (typeof PROJECT_SECTIONS)[number]["value"];

export const PROJECT_SECTION_LABEL = Object.fromEntries(
  PROJECT_SECTIONS.map((s) => [s.value, s.label]),
) as Record<ProjectSection, string>;

/** The admin URL of one section of a project. */
export function projectSectionHref(projectId: string, section: ProjectSection = "overview") {
  return section === "overview"
    ? `/admin/projects/${projectId}`
    : `/admin/projects/${projectId}/${section}`;
}

/** Where a next-step button goes: its section, scrolled to the card that holds the action. */
export function nextStepHref(
  projectId: string,
  step: { section: ProjectSection; anchor?: string },
) {
  const base = projectSectionHref(projectId, step.section);
  return step.anchor ? `${base}#${step.anchor}` : base;
}

const SECTION_BY_ACTION: [RegExp, ProjectSection][] = [
  [/^review\./, "review"],
  [
    /^(submission|revision_request)\.|^project\.(in_review|revision_requested|approved|completed)$/,
    "submissions",
  ],
  [
    /^(client_milestones?|project_terms|adjustment|scope_quote)\.|^project\.(cancellation_settled|auto_held|pricing_changed)$/,
    "pay",
  ],
  [
    /^(assignment|project_access|asset|asset_grant|asset_report|opportunity|opportunity_interest|brief_confirmation|interpretation)\./,
    "editor",
  ],
  [/^project\.(brief_version|assets_changed|early_access_changed)$/, "brief"],
  [/^client_update\./, "client"],
  [/^project\.note_added$/, "activity"],
];

/** Which section of a project an audit action belongs to (Overview when nothing more specific). */
export function projectSectionForAction(action: string | null | undefined): ProjectSection {
  if (!action) return "overview";
  for (const [pattern, section] of SECTION_BY_ACTION) if (pattern.test(action)) return section;
  return "overview";
}
