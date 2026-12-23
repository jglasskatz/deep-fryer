import type { Metadata } from 'next';
import { CityPlan } from '@/components/admin/CityPlan';
import { SiteHeader } from '@/components/site-header/SiteHeader';
import { requireAdminPage } from '@/lib/admin-guard';
import { roleAtLeast } from '@/lib/auth';
import { planEvidence } from '@/lib/city-plan';
import { cityPlanActions } from '@/lib/city-plan-data';
import { portraitFeaturesById } from '@/lib/features';
import { adminPageMetadata } from '@/lib/page-meta';
import { tenantProgress } from '@/lib/progress';
import { portraitSampleData } from '@/lib/sample-data';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ tenant: string }> }): Promise<Metadata> {
  return adminPageMetadata((await params).tenant, 'City action plan');
}

export default async function PlanPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const ctx = await requireAdminPage(tenant, 'viewer', `/${tenant}/admin/plan`);
  const [progress, actions, sample, features] = await Promise.all([
    tenantProgress(tenant, 'planning'), cityPlanActions(ctx.tenant.id), portraitSampleData(tenant),
    portraitFeaturesById(ctx.tenant.id),
  ]);
  const canEdit = roleAtLeast(ctx.role, 'editor');
  return (
    <>
      <div className="print:hidden">
        <SiteHeader variant="admin" tenant={{ slug: tenant, name: ctx.tenant.name }} />
      </div>
      <CityPlan tenant={tenant} name={ctx.tenant.name} canEdit={canEdit} showPolicy={canEdit && features.policy_analysis}
        evidence={planEvidence(progress)} actions={actions} sample={sample} today={new Date().toISOString().slice(0, 10)} />
    </>
  );
}
