import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";

import { requireClient } from "@/lib/auth/access";

import { getClientProject } from "./queries";

// Reads for the client project workspace (UX-3). The header and each section call the same
// client_get_project function; `cache` only de-duplicates within one request (nothing is kept
// across requests), and the database function re-checks the client membership on every call.

/** Client gate and id check for a section; an invalid id is a 404, never a query. */
export async function clientProjectId(params: Promise<{ id: string }>): Promise<string> {
  await requireClient();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return id;
}

const loadProject = cache((id: string) => getClientProject(id));

/** The project as this client sees it, or a 404 (another client's, a draft or unknown: same answer). */
export async function requireClientProject(id: string) {
  const project = await loadProject(id);
  if (!project) notFound();
  return project;
}
