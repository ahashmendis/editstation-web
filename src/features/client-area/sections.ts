// The client project workspace (UX-3): one route per part of a project, built only from what the
// client_get_project projection holds. Overview lives at the project's own URL so every existing
// link to /client/projects/<id> keeps working. There is no files or requests section: the client
// projection has no files, and a request links to its project from My requests.

export const CLIENT_PROJECT_SECTIONS = [
  { value: "overview", label: "Overview" },
  { value: "updates", label: "Updates" },
  { value: "payments", label: "Payments" },
] as const;

export type ClientProjectSection = (typeof CLIENT_PROJECT_SECTIONS)[number]["value"];

/** The client URL of one section of a project. */
export function clientProjectHref(
  projectId: string,
  section: ClientProjectSection = "overview",
): string {
  return section === "overview"
    ? `/client/projects/${projectId}`
    : `/client/projects/${projectId}/${section}`;
}

/** Where a client starts a new project request. */
export const CLIENT_NEW_PROJECT_HREF = "/client/projects/new";
