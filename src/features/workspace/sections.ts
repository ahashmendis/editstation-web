// The editor project workspace (UX-2): one route per part of a project. Overview lives at the
// project's own URL so every existing link to /editor/projects/<id> keeps working; the old
// `?tab=` links (Phase 1) redirect to the matching route.

export const EDITOR_PROJECT_SECTIONS = [
  { value: "overview", label: "Overview" },
  { value: "brief", label: "Brief" },
  { value: "submissions", label: "Submissions" },
  { value: "feedback", label: "Feedback & revisions" },
  { value: "files", label: "Files" },
  { value: "pay", label: "Pay" },
  { value: "activity", label: "Activity" },
] as const;

export type EditorProjectSection = (typeof EDITOR_PROJECT_SECTIONS)[number]["value"];

export const EDITOR_SECTION_LABEL = Object.fromEntries(
  EDITOR_PROJECT_SECTIONS.map((s) => [s.value, s.label]),
) as Record<EditorProjectSection, string>;

/** The editor URL of one section of a project. */
export function editorProjectHref(
  projectId: string,
  section: EditorProjectSection = "overview",
): string {
  return section === "overview"
    ? `/editor/projects/${projectId}`
    : `/editor/projects/${projectId}/${section}`;
}

const first = (v: unknown): string | undefined =>
  typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : undefined;

/**
 * Where an old `/editor/projects/<id>?tab=<tab>` link now lives, or null when it is the Overview
 * (no tab, `overview`, or an unknown value: the Overview stays, as before).
 */
export function legacyTabRedirect(projectId: string, tab: unknown): string | null {
  const v = first(tab);
  const section = EDITOR_PROJECT_SECTIONS.find((s) => s.value === v)?.value;
  if (!section || section === "overview") return null;
  return editorProjectHref(projectId, section);
}
