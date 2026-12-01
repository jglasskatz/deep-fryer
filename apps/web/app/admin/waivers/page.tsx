import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { defaultOperatorResearchConfig } from '@deep-fryer/core';
import {
  getOperatorResearchConfig,
  listHostedRepoSubmissions,
  listWaiverRequests,
} from '@deep-fryer/db';
import { SiteHeader } from '@/components/site-header/SiteHeader';
import {
  HostedRepoReviewPanel,
  type HostedRepoSubmissionView,
} from '@/components/admin/HostedRepoReviewPanel';
import { OperatorResearchConfigForm } from '@/components/admin/OperatorResearchConfigForm';
import { WaiverReviewPanel, type WaiverItemView } from '@/components/admin/WaiverReviewPanel';
import { getAuth } from '@/lib/auth';
import { systemDb } from '@/lib/db';
import { hasDatabase, smtpConfigured, supportEmail } from '@/lib/env';

export const metadata: Metadata = {
  title: 'Operator Admin — Waivers & Research Config',
  robots: { index: false },
};

const PREVIEW_WAIVERS: WaiverItemView[] = [
  {
    id: 'preview-waiver-1',
    placeName: 'Watsonville',
    region: 'California, USA',
    contactName: 'Community Climate Coalition',
    contactEmail: 'organizers@example.org',
    waiverKind: 'free',
    proposedContributionCents: 0,
    reason:
      'All-volunteer neighborhood coalition preparing a bilingual Doughnut portrait ahead of the county general plan update. We have no grant funding yet and plan to share the published portrait openly with residents.',
    dimensionMode: 'custom',
    selectedDimensions: ['housing', 'water-sanitation', 'air-pollution', 'extreme-heat', 'food'],
    modelOptionId: 'carbon-free-gemini',
    carbonFree: true,
    estimatedCostCents: 690,
    status: 'pending',
    reviewNote: null,
    grantedCreditsCents: null,
    createdAt: new Date().toISOString(),
    organizationId: null,
  },
];

const PREVIEW_HOST_SUBMISSIONS: HostedRepoSubmissionView[] = [
  {
    id: 'preview-repo-1',
    placeName: 'Bellingham',
    region: 'Washington, USA',
    repoUrl: 'https://github.com/example-community/doughnut-bellingham',
    contactName: 'Samira Patel',
    contactEmail: 'samira@example.org',
    notes: 'Forked doughnut-santa-cruz and populated docs/data.js with Whatcom County & City of Bellingham 2024 data.',
    status: 'pending',
    reviewNote: null,
    createdAt: new Date().toISOString(),
  },
];

export default async function OperatorWaiversAdminPage() {
  const dbReady = hasDatabase();
  const auth = dbReady ? await getAuth() : { userId: 'local-dev', isStaff: true, devMode: true };
  if (dbReady && !auth.userId) redirect('/login?next=/admin/waivers');
  if (dbReady && !auth.isStaff) {
    return (
      <>
        <SiteHeader variant="account" />
        <main id="main" className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
          <h1 className="text-2xl font-bold">Operator access required</h1>
          <p className="mt-2 text-sm text-[color:var(--color-muted)]">
            Only deep-fryer staff can review research waiver requests and configure operator billing settings.
          </p>
        </main>
      </>
    );
  }

  const [operatorConfig, dbWaivers, dbRepoSubs] = dbReady
    ? await Promise.all([
        getOperatorResearchConfig(systemDb()),
        listWaiverRequests(systemDb()).catch(() => []),
        listHostedRepoSubmissions(systemDb()).catch(() => []),
      ])
    : [defaultOperatorResearchConfig(), [], []];

  const repoSubmissions: HostedRepoSubmissionView[] = dbReady
    ? dbRepoSubs.map((r) => ({
        id: r.id,
        placeName: r.placeName,
        region: r.region,
        repoUrl: r.repoUrl,
        contactName: r.contactName,
        contactEmail: r.contactEmail,
        notes: r.notes,
        status: r.status,
        reviewNote: r.reviewNote,
        createdAt: r.createdAt.toISOString(),
      }))
    : PREVIEW_HOST_SUBMISSIONS;

  const pendingRepoCount = repoSubmissions.filter((r) => r.status === 'pending').length;

  const waivers: WaiverItemView[] = dbReady
    ? dbWaivers.map((w) => ({
        id: w.id,
        placeName: w.placeName,
        region: w.region,
        contactName: w.contactName,
        contactEmail: w.contactEmail,
        waiverKind: w.waiverKind,
        proposedContributionCents: w.proposedContributionCents,
        reason: w.reason,
        dimensionMode: w.dimensionMode,
        selectedDimensions: w.selectedDimensions,
        modelOptionId: w.modelOptionId,
        carbonFree: w.carbonFree,
        estimatedCostCents: w.estimatedCostCents,
        status: w.status,
        reviewNote: w.reviewNote,
        grantedCreditsCents: w.grantedCreditsCents,
        createdAt: w.createdAt.toISOString(),
        organizationId: w.organizationId,
      }))
    : PREVIEW_WAIVERS;

  const pendingCount = waivers.filter((w) => w.status === 'pending').length;

  return (
    <>
      <SiteHeader variant="account" />
      <main id="main" className="mx-auto max-w-5xl px-4 py-10 sm:px-6 space-y-10">
        <div>
          <span className="inline-flex items-center rounded-full border border-black/15 bg-black/[0.03] px-3 py-1 text-xs font-medium">
            Operator admin
          </span>
          <h1 className="mt-3 text-3xl font-bold tracking-tight">
            Research waivers &amp; billing configuration
          </h1>
          <p className="mt-1.5 text-sm text-[color:var(--color-muted)]">
            Review free and sliding-scale community waiver requests before they launch, and tune
            your private research billing multiplier (<code className="font-mono text-xs">1 + charge</code>), model options, and carbon-free
            routing policy.
          </p>
          {!smtpConfigured() ? (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Email notifications: configure <code className="font-mono">SMTP_URL</code>,{' '}
              <code className="font-mono">EMAIL_FROM</code>, and <code className="font-mono">SUPPORT_EMAIL</code>{' '}
              ({supportEmail() ?? 'unset'}) to receive instant email alerts whenever a waiver is
              submitted. Pending waivers always appear here with a header badge.
            </p>
          ) : (
            <p className="mt-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-900">
              Email notifications active — new waiver requests email{' '}
              <strong>{supportEmail()}</strong> immediately.
            </p>
          )}
        </div>

        {/* Pending & past waiver requests */}
        <section aria-labelledby="waivers-queue-heading" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 id="waivers-queue-heading" className="text-xl font-semibold">
              Research waiver requests{' '}
              {pendingCount > 0 ? (
                <span className="ml-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                  {pendingCount} pending review
                </span>
              ) : null}
            </h2>
          </div>
          <WaiverReviewPanel waivers={waivers} readOnly={!dbReady} />
        </section>

        {/* Community GitHub repo hosting submissions */}
        <section aria-labelledby="hosted-repos-heading" className="space-y-4">
          <h2 id="hosted-repos-heading" className="text-xl font-semibold">
            GitHub doughnut hosting requests{' '}
            {pendingRepoCount > 0 ? (
              <span className="ml-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                {pendingRepoCount} pending review
              </span>
            ) : null}
          </h2>
          <HostedRepoReviewPanel submissions={repoSubmissions} readOnly={!dbReady} />
        </section>

        {/* Operator research & billing configuration */}
        <section aria-labelledby="operator-config-heading">
          <OperatorResearchConfigForm initial={operatorConfig} />
        </section>
      </main>
    </>
  );
}
