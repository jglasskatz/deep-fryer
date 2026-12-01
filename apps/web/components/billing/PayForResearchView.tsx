import Link from 'next/link';
import {
  PUBLIC_RESEARCH_ESTIMATES,
  computeCreditBreakdown,
  formatUsdFromCents,
} from '@deep-fryer/core';
import { SiteHeader } from '@/components/site-header/SiteHeader';
import { DonateCard } from './DonateCard';
import { CreditTopUpCard } from './CreditTopUpCard';

export interface PayForResearchOrgOption {
  slug: string;
  name: string;
  balanceCents: number;
}

export interface PayForResearchViewProps {
  markupRate: number;
  stripeEnabled: boolean;
  selfServe: boolean;
  supportEmail: string | null;
  donationStatus?: string;
  signedInOrgs?: PayForResearchOrgOption[];
  returnPath?: string;
}

/**
 * Public-good "Pay for your research" & voluntary donation page.
 *
 * Keeps internal compute/billing configuration strictly in the operator admin
 * plane; publicly presents clear, plain-language funding for community research,
 * free/sliding-scale waivers, and voluntary donations.
 */
export function PayForResearchView({
  markupRate,
  stripeEnabled,
  selfServe,
  supportEmail,
  donationStatus,
  signedInOrgs = [],
  returnPath = '/pay',
}: PayForResearchViewProps) {
  const primaryOrg = signedInOrgs[0] ?? null;

  return (
    <>
      <SiteHeader variant="landing" />
      <main id="main" className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        {/* Public-good header */}
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-green-200 bg-green-50 px-3 py-1 text-xs font-medium text-green-900">
            Public-good civic tool · Not for profit
          </span>
          <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">
            Pay for your research
          </h1>
          <p className="mt-4 text-base leading-relaxed text-[color:var(--color-muted)] sm:text-lg">
            Reading, hosting, and sharing community doughnuts is always free for everyone. This is a
            public-good project, not a for-profit venture — you only cover the research runs you
            choose to launch, request a free or sliding-scale waiver if your group needs support, or
            chip in a donation to help fund community portraits.
          </p>
        </div>

        {/* Donation return banners */}
        {donationStatus === 'success' ? (
          <p
            role="status"
            className="mt-6 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900"
          >
            Thank you for supporting open civic research — your contribution helps keep community
            doughnuts free and verifiable for everyone.
          </p>
        ) : donationStatus === 'canceled' ? (
          <p className="mt-6 rounded-lg border border-black/10 bg-black/[0.03] px-4 py-3 text-sm text-[color:var(--color-muted)]">
            Donation checkout was canceled — nothing was charged.
          </p>
        ) : null}

        {/* Two balanced public-good cards: Donate + Pay for your research */}
        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          {/* Card 1: Donate (voluntary support) */}
          <section
            id="donate"
            aria-labelledby="donate-heading"
            className="flex flex-col rounded-2xl border border-green-200 bg-green-50 p-6 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="donate-heading" className="text-xl font-semibold tracking-tight">
                  Support this project
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[color:var(--color-muted)]">
                  Voluntary donations keep the servers and open evidence archive running and sponsor
                  free research waivers for grassroots communities.
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-green-200 bg-white/60 px-2.5 py-0.5 text-xs font-medium text-green-900">
                Donate
              </span>
            </div>
            <div className="mt-6 flex-1">
              <DonateCard stripeEnabled={stripeEnabled} returnPath={returnPath} />
            </div>
          </section>

          {/* Card 2: Pay for your research */}
          <section
            id="research-credits"
            aria-labelledby="credits-heading"
            className="flex flex-col rounded-2xl border border-black/15 bg-white/60 p-6 sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="credits-heading" className="text-xl font-semibold tracking-tight">
                  Pay for your research
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[color:var(--color-muted)]">
                  Pick your city or region, choose standard or custom dimensions, select your
                  research models (including carbon-free runs), and see an upfront estimate before
                  anything launches.
                </p>
              </div>
            </div>

            {primaryOrg ? (
              <div className="mt-5 flex-1 space-y-4">
                <div className="flex items-baseline justify-between border-b border-black/10 pb-3 text-sm">
                  <span className="text-[color:var(--color-muted)]">
                    Current research balance ({primaryOrg.name})
                  </span>
                  <span className="text-lg font-semibold tabular-nums">
                    {formatUsdFromCents(primaryOrg.balanceCents)}
                  </span>
                </div>
                <CreditTopUpCard
                  orgSlug={primaryOrg.slug}
                  orgName={primaryOrg.name}
                  stripeEnabled={stripeEnabled}
                />
                <p className="text-xs text-[color:var(--color-muted)]">
                  Need a free or sliding-scale waiver, or want to configure a new run?{' '}
                  <Link className="underline" href="/start">
                    Configure a portrait
                  </Link>{' '}
                  or manage{' '}
                  <Link className="underline" href={`/o/${primaryOrg.slug}/billing`}>
                    {primaryOrg.name}&apos;s research funds &amp; API keys
                  </Link>
                  .
                </p>
              </div>
            ) : (
              <div className="mt-5 flex flex-1 flex-col justify-between space-y-5">
                <ul className="space-y-2.5 text-sm text-[color:var(--color-muted)]">
                  <li>
                    <strong className="text-[color:var(--color-fg)]">Configure before you pay:</strong>{' '}
                    choose all 21 Doughnut dimensions or just the topics your community cares about.
                  </li>
                  <li>
                    <strong className="text-[color:var(--color-fg)]">Carbon-free research available:</strong>{' '}
                    route research runs through ~100% carbon-free energy data centers.
                  </li>
                  <li>
                    <strong className="text-[color:var(--color-fg)]">Free &amp; sliding-scale waivers:</strong>{' '}
                    community groups and volunteers without funding can request a waiver during setup.
                  </li>
                  <li>
                    <strong className="text-[color:var(--color-fg)]">Bring your own API key:</strong>{' '}
                    connect your own model key anytime with no platform charge.
                  </li>
                </ul>
                <div className="flex flex-wrap gap-3 pt-1">
                  {selfServe ? (
                    <Link
                      href="/start"
                      className="rounded-md bg-[color:var(--color-accent)] px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:opacity-90"
                    >
                      Start a portrait
                    </Link>
                  ) : null}
                  <Link
                    href="/login?next=/pay"
                    className="rounded-md border border-black/15 px-4 py-2.5 text-sm font-medium hover:bg-black/5"
                  >
                    Sign in
                  </Link>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Clean user-facing typical cost estimates (no internal multiplier exposed) */}
        <section className="mt-14" aria-labelledby="cost-breakdown-heading">
          <div className="max-w-2xl">
            <h2 id="cost-breakdown-heading" className="text-2xl font-semibold tracking-tight">
              Typical research estimates
            </h2>
            <p className="mt-2 text-sm text-[color:var(--color-muted)]">
              No subscriptions, no seats, and no surprise bills. You see an estimate for your exact
              selections before launching, and you only pay for completed research.
            </p>
          </div>

          <div className="mt-5 overflow-x-auto rounded-xl border border-black/10 bg-white/60">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className="border-b border-black/10 bg-black/[0.03] text-xs uppercase tracking-wide text-[color:var(--color-muted)]">
                  <th className="px-4 py-3 font-medium">Research scope</th>
                  <th className="px-4 py-3 font-medium">Model tier</th>
                  <th className="px-4 py-3 font-medium text-right">Typical estimate</th>
                </tr>
              </thead>
              <tbody>
                {PUBLIC_RESEARCH_ESTIMATES.map((tier) => {
                  const typical = computeCreditBreakdown(tier.typicalRawUsd, markupRate);
                  const low = computeCreditBreakdown(tier.lowRawUsd, markupRate);
                  const high = computeCreditBreakdown(tier.highRawUsd, markupRate);
                  return (
                    <tr key={tier.id} className="border-b border-black/10 last:border-b-0">
                      <td className="px-4 py-3.5">
                        <p className="font-medium">{tier.label}</p>
                        <p className="text-xs text-[color:var(--color-muted)]">{tier.scope}</p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[color:var(--color-muted)]">
                        {tier.models}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <span className="font-semibold tabular-nums">
                          ~${typical.totalChargedUsd.toFixed(2)}
                        </span>
                        <span className="block text-[11px] tabular-nums text-[color:var(--color-muted)]">
                          typical range ${low.totalChargedUsd.toFixed(2)}–${high.totalChargedUsd.toFixed(2)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Public-good commitments */}
        <section
          aria-label="Public-good commitments"
          className="mt-14 grid gap-6 border-t border-black/10 pt-10 sm:grid-cols-3"
        >
          <div>
            <h3 className="text-sm font-semibold">Always free to read &amp; publish</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--color-muted)]">
              Every published civic doughnut, open-data export, and embed stays publicly readable
              forever — regardless of whether your group ever runs more research.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Free &amp; sliding-scale waivers</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--color-muted)]">
              Cost should never stop a neighborhood or town from seeing its data. Request a free or
              sliding-scale waiver right when you configure your portrait.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Questions or community partnerships?</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--color-muted)]">
              {supportEmail ? (
                <>
                  Reach out anytime at{' '}
                  <a className="underline" href={`mailto:${supportEmail}?subject=Community%20research`}>
                    {supportEmail}
                  </a>
                  .
                </>
              ) : (
                'Reach out to the project organizers anytime — donations sponsor grassroots research.'
              )}
            </p>
          </div>
        </section>
      </main>
    </>
  );
}
