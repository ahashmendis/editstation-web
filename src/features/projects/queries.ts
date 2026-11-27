import "server-only";

import { createClient } from "@/lib/supabase/server";

import type { AssignmentStatus } from "@/features/access/constants";
import { businessToday } from "@/features/billing/constants";
import { getBusinessTimezone } from "@/features/billing/queries";
import type { RevisionStatus, SubmissionOutcome } from "@/features/submissions/constants";

import { ATTENTION_LIST_CAP, type ProjectFilter, type ProjectStatus } from "./constants";
import type { NextStepFacts } from "./next-step";

function check<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  if (result.data === null) throw new Error("Unexpected empty result");
  return result.data;
}

/**
 * Project ids for the "needs attention" filters (UX-1), from current client milestones: a transfer
 * recorded but not verified, or a due date passed without verified money. Cancelled and archived
 * projects are left out. Deterministic (earliest due date, then milestone id) so the dashboard
 * count and the list always use the same subset; returns at most CAP + 1 ids so a caller can tell
 * the list was capped.
 */
async function attentionProjectIds(filter: "to_verify" | "client_overdue"): Promise<string[]> {
  const supabase = await createClient();
  let query = supabase
    .from("client_milestones")
    .select("id, project_id, due_date, projects!inner(status, archived_at)")
    .is("voided_at", null)
    .neq("projects.status", "cancelled")
    .is("projects.archived_at", null);
  if (filter === "to_verify") query = query.eq("verification_status", "received_unverified");
  else {
    const today = businessToday(await getBusinessTimezone());
    query = query.neq("verification_status", "verified").lt("due_date", today);
  }
  const rows = check(
    await query
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("id", { ascending: true })
      .limit(1000),
  );
  const ids: string[] = [];
  for (const r of rows) {
    if (!ids.includes(r.project_id)) ids.push(r.project_id);
    if (ids.length > ATTENTION_LIST_CAP) break;
  }
  return ids;
}

/**
 * How many projects a "needs attention" filter of the project list shows (not archived, not
 * cancelled). For the milestone filters the result is at most CAP + 1, meaning "more than CAP".
 */
export async function countAttentionProjects(
  filter: "to_verify" | "client_overdue" | "in_review",
): Promise<number> {
  if (filter !== "in_review") return (await attentionProjectIds(filter)).length;
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("projects")
    .select("id", { count: "exact", head: true })
    .is("archived_at", null)
    .eq("status", "in_review");
  if (error) throw error;
  return count ?? 0;
}

/** Admin project list (RLS: MFA admins only). */
export async function listProjects(filter: ProjectFilter) {
  const supabase = await createClient();
  let query = supabase
    .from("projects")
    .select(
      "id, title, brief_type, status, status_before_hold, deadline, archived_at, current_brief_version, updated_at",
    )
    .order("updated_at", { ascending: false })
    .limit(200);
  if (filter === "archived") query = query.not("archived_at", "is", null);
  else {
    query = query.is("archived_at", null);
    if (filter === "active") query = query.neq("status", "cancelled");
    else if (filter === "to_verify" || filter === "client_overdue") {
      const ids = (await attentionProjectIds(filter)).slice(0, ATTENTION_LIST_CAP);
      if (ids.length === 0) return [];
      query = query.in("id", ids).neq("status", "cancelled");
    } else if (filter !== "all") query = query.eq("status", filter);
  }
  return check(await query);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Facts for nextStep() for a set of projects, read in a few batched queries (RLS: MFA admins).
 * Ids are sent in chunks so the request URL stays short.
 */
export async function getNextStepFacts(
  projects: readonly {
    id: string;
    status: string;
    archived_at: string | null;
    status_before_hold: string | null;
  }[],
): Promise<Map<string, NextStepFacts>> {
  const facts = new Map<string, NextStepFacts>();
  if (projects.length === 0) return facts;
  const supabase = await createClient();
  for (const p of projects) {
    facts.set(p.id, {
      status: p.status as ProjectStatus,
      archived: p.archived_at !== null,
      statusBeforeHold: (p.status_before_hold as ProjectStatus | null) ?? null,
      assignments: [],
      termsAgreed: false,
      hasClientPrice: false,
      milestones: [],
      submissions: [],
      revisions: [],
      openAssetReports: 0,
      gate: null,
    });
  }
  const get = (id: string) => facts.get(id)!;

  for (const ids of chunks(
    projects.map((p) => p.id),
    50,
  )) {
    const [assignments, terms, internal, milestones, submissions, revisions, reports] =
      await Promise.all([
        supabase.from("assignments").select("id, project_id, status").in("project_id", ids),
        supabase
          .from("project_terms")
          .select("project_id")
          .eq("status", "agreed")
          .in("project_id", ids),
        supabase.from("project_internal").select("project_id, client_price").in("project_id", ids),
        supabase
          .from("client_milestones")
          .select("project_id, kind, verification_status, invoice_issued_at")
          .is("voided_at", null)
          .in("project_id", ids)
          .order("seq"),
        supabase.from("submissions").select("project_id, version, outcome").in("project_id", ids),
        supabase.from("revision_requests").select("project_id, status").in("project_id", ids),
        supabase
          .from("asset_access_reports")
          .select("project_id")
          .is("resolved_at", null)
          .in("project_id", ids),
      ]);
    const assignmentRows = check(assignments);
    for (const a of assignmentRows)
      (get(a.project_id).assignments as { status: AssignmentStatus }[]).push({ status: a.status });
    // The start gate matters only at the start stage: an assigned project's confirmed editor.
    const starting = assignmentRows.filter(
      (a) => a.status === "confirmed" && get(a.project_id).status === "assigned",
    );
    if (starting.length > 0) {
      const [gates, waiting] = await Promise.all([
        Promise.all(
          starting.map(async (a) => {
            const { data, error } = await supabase.rpc("get_assignment_gate", {
              p_assignment_id: a.id,
            });
            if (error) throw error;
            return [a.project_id, Array.isArray(data) ? data[0] : data] as const;
          }),
        ),
        supabase
          .from("editor_interpretations")
          .select("assignment_id")
          .eq("status", "submitted")
          .in(
            "assignment_id",
            starting.map((a) => a.id),
          ),
      ]);
      const waitingIds = new Set(check(waiting).map((w) => w.assignment_id));
      for (const [projectId, g] of gates) {
        if (!g) continue;
        const assignment = starting.find((a) => a.project_id === projectId)!;
        get(projectId).gate = {
          ready: g.ready,
          compensationApproved: g.compensation_approved,
          briefConfirmed: g.brief_confirmed,
          interpretationRequired: g.interpretation_required,
          interpretationAccepted: g.interpretation_accepted,
          interpretationWaitingReview: waitingIds.has(assignment.id),
          editorActive: g.editor_active,
          depositVerified: g.client_deposit_verified,
        };
      }
    }
    for (const t of check(terms)) get(t.project_id).termsAgreed = true;
    for (const i of check(internal))
      get(i.project_id).hasClientPrice = i.client_price !== null && Number(i.client_price) > 0;
    for (const m of check(milestones))
      (get(m.project_id).milestones as NextStepFacts["milestones"][number][]).push({
        kind: m.kind,
        verificationStatus: m.verification_status,
        invoiceIssuedAt: m.invoice_issued_at,
      });
    for (const s of check(submissions))
      (get(s.project_id).submissions as NextStepFacts["submissions"][number][]).push({
        version: s.version,
        outcome: s.outcome as SubmissionOutcome | null,
      });
    for (const r of check(revisions))
      (get(r.project_id).revisions as NextStepFacts["revisions"][number][]).push({
        status: r.status as RevisionStatus,
      });
    for (const r of check(reports)) get(r.project_id).openAssetReports += 1;
  }
  return facts;
}

/** The workspace header row of one project (title, status, brief type), or null. */
export async function getProjectHeader(projectId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select(
      "id, title, status, status_before_hold, archived_at, brief_type, current_brief_version, deadline",
    )
    .eq("id", projectId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Options for project and conversion forms. */
export async function getProjectFormOptions() {
  const supabase = await createClient();
  const [services, clients] = await Promise.all([
    supabase.from("service_types").select("code, label, active").order("sort_order"),
    supabase
      .from("clients")
      .select("id, name, company, email")
      .is("merged_into_id", null)
      .is("archived_at", null)
      .order("name")
      .limit(200),
  ]);
  return { services: check(services), clients: check(clients) };
}

export async function getProjectDetail(projectId: string) {
  const supabase = await createClient();
  const { data: project, error } = await supabase
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .maybeSingle();
  if (error) throw error;
  if (!project) return null;

  const [internal, versions, deliverables, references, activity] = await Promise.all([
    supabase
      .from("project_internal")
      .select("client_id, client_price, client_price_currency, internal_notes, source_inquiry_id")
      .eq("project_id", projectId)
      .maybeSingle(),
    supabase
      .from("brief_versions")
      .select("*")
      .eq("project_id", projectId)
      .order("version", { ascending: false }),
    supabase
      .from("project_deliverables")
      .select("*")
      .eq("project_id", projectId)
      .order("sort_order")
      .order("id"),
    supabase
      .from("project_references")
      .select("*")
      .eq("project_id", projectId)
      .order("sort_order")
      .order("id"),
    supabase
      .from("activity_logs")
      .select("id, action, created_at")
      .eq("entity_type", "project")
      .eq("entity_id", projectId)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);
  if (internal.error) throw internal.error;

  const versionRows = check(versions);
  return {
    project,
    internal: internal.data,
    versions: versionRows,
    currentBrief: versionRows.find((v) => v.version === project.current_brief_version) ?? null,
    deliverables: check(deliverables),
    references: check(references),
    activity: check(activity),
  };
}

export async function listClients() {
  const supabase = await createClient();
  return check(
    await supabase
      .from("clients")
      .select("id, name, company, email, phone, notes, archived_at, merged_into_id")
      .order("name")
      .limit(500),
  );
}

/** For the inquiry page: the project an inquiry was converted into, if any. */
export async function getConvertedProject(projectId: string | null) {
  if (!projectId) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, title")
    .eq("id", projectId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** One client for a select, even if archived or merged (so editing a project never drops it). */
export async function getClientOption(clientId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clients")
    .select("id, name, company, email")
    .eq("id", clientId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Every terms version of a project, newest first, with its cancellation stages (admin RLS). */
export async function getProjectTerms(projectId: string) {
  const supabase = await createClient();
  return check(
    await supabase
      .from("project_terms")
      .select(
        "id, version, status, included_rounds, extra_round_charge, charge_currency, deposit_days, balance_days, editor_pay_days, late_balance_days, editor_milestone_shares, change_reason, agreed_at, superseded_at, created_at, project_terms_stages (stage, editor_earned_percent, client_charge_percent)",
      )
      .eq("project_id", projectId)
      .order("version", { ascending: false }),
  );
}
export type ProjectTermsRow = Awaited<ReturnType<typeof getProjectTerms>>[number];

/**
 * Editor-safe agreed terms (included rounds, editor pay shares, editor kill-fee shares) for an
 * editor who can see the project. Null when nothing is agreed yet or the editor has no access.
 */
export async function getEditorTerms(projectId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("editor_get_terms", { p_project_id: projectId });
  if (error) {
    // ES4xx: no access or not active; the page itself is already gated by RLS.
    if (/^ES4\d\d$/.test(error.code ?? "")) return null;
    throw error;
  }
  const row = data?.[0];
  if (!row) return null;
  const killFee = Array.isArray(row.editor_kill_fee)
    ? (row.editor_kill_fee as { stage: string; editor_earned_percent: number }[])
    : [];
  return {
    version: row.version,
    agreedAt: row.agreed_at,
    includedRounds: row.included_rounds,
    editorShares: row.editor_milestone_shares,
    killFee,
  };
}
export type EditorTerms = NonNullable<Awaited<ReturnType<typeof getEditorTerms>>>;
