import type { Metadata } from 'next';
import { getOperatorResearchConfig, organizationCreditBalanceCents } from '@deep-fryer/db';
import {
  PayForResearchView,
  type PayForResearchOrgOption,
} from '@/components/billing/PayForResearchView';
import { accountOverview } from '@/lib/account-data';
import { getAuth } from '@/lib/auth';
import { systemDb } from '@/lib/db';
import {
  authConfigured,
  creditMarkupRate,
  hasDatabase,
  stripeConfigured,
  supportEmail,
} from '@/lib/env';
import { deploymentFeatureOn } from '@/lib/features';

export const metadata: Metadata = {
  title: 'Pay for your research',
  description:
    'A public-good tool for community Doughnut portraits: free to read and publish, pay for your research or request a waiver, or donate to keep open civic data running.',
};

async function loadSignedInOrgs(): Promise<PayForResearchOrgOption[]> {
  if (!hasDatabase()) return [];
  const auth = hasDatabase() || !authConfigured() ? await getAuth() : null;
  if (!auth?.userId) return [];
  try {
    const overview = await accountOverview(auth.userId);
    if (!overview?.organizations.length) return [];
    const db = systemDb();
    return Promise.all(
      overview.organizations.map(async (org) => {
        let balanceCents = 0;
        try {
          balanceCents = await organizationCreditBalanceCents(db, org.id);
        } catch {
          balanceCents = 0;
        }
        return { slug: org.slug, name: org.name, balanceCents };
      }),
    );
  } catch {
    return [];
  }
}

export default async function PayForResearchPage({
  searchParams,
}: {
  searchParams: Promise<{ donation?: string }>;
}) {
  const [{ donation }, signedInOrgs, operatorConfig] = await Promise.all([
    searchParams,
    loadSignedInOrgs(),
    hasDatabase() ? getOperatorResearchConfig(systemDb()) : Promise.resolve(null),
  ]);
  return (
    <PayForResearchView
      markupRate={operatorConfig?.creditMarkup ?? creditMarkupRate()}
      stripeEnabled={stripeConfigured()}
      selfServe={deploymentFeatureOn('self_serve')}
      supportEmail={supportEmail()}
      donationStatus={donation}
      signedInOrgs={signedInOrgs}
      returnPath="/pay"
    />
  );
}
