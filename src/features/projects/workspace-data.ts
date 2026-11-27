import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";

import { requireAdmin } from "@/lib/auth/access";

import { getProjectDetail } from "./queries";

/** Admin gate and id check for a workspace page; an invalid id is a 404, never a query. */
export async function workspaceProjectId(params: Promise<{ id: string }>): Promise<string> {
  await requireAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return id;
}

/** The project with its brief, versions and history, or a 404 (RLS: MFA admins only). */
export async function requireProjectDetail(projectId: string) {
  const detail = await getProjectDetail(projectId);
  if (!detail) notFound();
  return detail;
}
