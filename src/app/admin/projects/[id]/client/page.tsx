import type { Metadata } from "next";
import { Suspense } from "react";

import { SectionLoading } from "@/components/workspace/section-loading";
import { ClientUpdatesCard } from "@/features/client-area/components/admin-panels";
import { getAdminClientUpdates } from "@/features/client-area/queries";
import { projectFlags } from "@/features/projects/workspace";
import { requireProjectDetail, workspaceProjectId } from "@/features/projects/workspace-data";

export const metadata: Metadata = { title: "Client updates · Project · Admin · EDITSTATION" };

// Client updates section (UX-1): what the client sees in the client area, unchanged.
export default function ProjectClientPage({ params }: PageProps<"/admin/projects/[id]/client">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <ClientContent params={params} />
    </Suspense>
  );
}

async function ClientContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await workspaceProjectId(params);
  const [detail, clientUpdates] = await Promise.all([
    requireProjectDetail(id),
    getAdminClientUpdates(id),
  ]);
  const { archived } = projectFlags(detail.project);
  return <ClientUpdatesCard projectId={id} data={clientUpdates} archived={archived} />;
}
