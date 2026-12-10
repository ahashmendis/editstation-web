import type { Metadata } from "next";
import { Suspense } from "react";

import { SectionLoading } from "@/components/workspace/section-loading";
import { AdminEditorAccessPanels } from "@/features/access/components/admin-panels";
import { getProjectAccessData } from "@/features/access/queries";
import { AdminConfirmationPanel } from "@/features/confirmation/components/admin-panel";
import { getConfirmationData } from "@/features/confirmation/queries";
import { AdminOpportunitySection } from "@/features/opportunities/components/admin-section";
import { getProjectFormOptions } from "@/features/projects/queries";
import { projectFlags, workingAssignments } from "@/features/projects/workspace";
import { requireProjectDetail, workspaceProjectId } from "@/features/projects/workspace-data";

export const metadata: Metadata = { title: "Editor · Project · Admin · EDITSTATION" };

// Editor section (UX-1): open opportunity, invitations, offers and negotiation, the brief
// confirmation and start gate, asset access checks and folder shares. Panels moved unchanged.
export default function ProjectEditorPage({ params }: PageProps<"/admin/projects/[id]/editor">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <EditorContent params={params} />
    </Suspense>
  );
}

async function EditorContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await workspaceProjectId(params);
  const [detail, options, access] = await Promise.all([
    requireProjectDetail(id),
    getProjectFormOptions(),
    getProjectAccessData(id),
  ]);
  const { project: p } = detail;
  const { status, archived, locked, opened } = projectFlags(p);
  const working = workingAssignments(access.assignments);
  const confirmationData = await getConfirmationData(working.map((a) => a.id));

  return (
    <>
      <AdminOpportunitySection
        projectId={p.id}
        publishable={!archived && status === "open"}
        services={options.services.filter((s) => s.active)}
        project={{
          serviceTypeCode: p.service_type_code,
          deadline: p.deadline,
          proposedAmount: p.proposed_amount,
          currency: p.proposed_currency,
        }}
      />

      <div id="editor-access" className="scroll-mt-24">
        <AdminEditorAccessPanels
          projectId={p.id}
          locked={locked}
          canOffer={!locked && opened && status === "open"}
          currency={p.proposed_currency}
          data={access}
          afterEditors={
            <div id="start-checklist" className="scroll-mt-24">
              <AdminConfirmationPanel
                projectId={p.id}
                startable={!locked && status === "assigned"}
                entries={working.flatMap((a) => {
                  const data = confirmationData.get(a.id);
                  return data
                    ? [
                        {
                          assignmentId: a.id,
                          editorName: access.nameOf(a.editorId),
                          assignmentStatus: a.status as "confirmed" | "in_progress",
                          data,
                        },
                      ]
                    : [];
                })}
              />
            </div>
          }
        />
      </div>
    </>
  );
}
