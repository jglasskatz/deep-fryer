import type { Metadata } from 'next';
import Link from 'next/link';
import { loadTenantReviewLabels } from '@deep-fryer/db';
import { ResearchEvaluation } from '@/components/admin/ResearchEvaluation';
import { SiteHeader } from '@/components/site-header/SiteHeader';
import { tenantReviewLabels, tenantRuns } from '@/lib/admin-data';
import { requireAdminPage } from '@/lib/admin-guard';
import { userDb } from '@/lib/db';
import { adminPageMetadata } from '@/lib/page-meta';
import { evaluateRuns, selectRuns, type EvaluationQuery } from '@/lib/research-evaluation';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ tenant: string }> }): Promise<Metadata> {
  return adminPageMetadata((await params).tenant, 'Research evaluation');
}

export default async function EvaluationPage({ params, searchParams }: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<EvaluationQuery>;
}) {
  const { tenant } = await params;
  const ctx = await requireAdminPage(tenant, 'editor', `/${tenant}/admin/research/evaluation`);
  const tenantId = ctx.tenant.id;
  const query = await searchParams;
  const [runs, recent] = await Promise.all([tenantRuns(tenantId), tenantReviewLabels(tenantId)]);
  let labels = recent;
  // The ordinary portrait summary is limited to the latest 1,000 labels.
  // Never compare a silently truncated slice of the requested runs.
  if (recent.length >= 1_000) {
    const { baseline, candidate } = selectRuns(tenantId, runs, query);
    const runIds = [baseline, candidate].flatMap(r => r ? [r.id] : []);
    labels = await userDb(db => loadTenantReviewLabels(db, tenantId, { runIds, limit: 5_000 }));
  }
  const model = evaluateRuns(tenantId, runs, labels, query, labels.length >= 5_000);
  return (
    <>
      <SiteHeader variant="admin" tenant={{ slug: tenant, name: ctx.tenant.name }} />
      <main id="main" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Link className="text-sm underline" href={`/${tenant}/admin/research`}>← Research runs</Link>
        <ResearchEvaluation tenant={tenant} model={model} />
      </main>
    </>
  );
}
