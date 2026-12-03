'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import {
  RESEARCH_MODEL_OPTIONS,
  estimateConfiguredRun,
  formatUsdFromCents,
  type OperatorResearchConfig,
} from '@deep-fryer/core';
import {
  startHostedPortraitCheckout,
  submitHostedRepoRequest,
  submitResearchWaiver,
} from '@/lib/waiver-actions';

const TEMPLATE_REPO_URL = 'https://github.com/jglasskatz/doughnut-santa-cruz';
const DRAFT_STORAGE_KEY = 'df_start_portrait_draft_v1';

function formatEstimateUsd(cents: number): string {
  return cents % 100 === 0 ? `$${Math.round(cents / 100)}` : formatUsdFromCents(cents);
}

const AI_FORK_PROMPT = `Please help me get started with a Doughnut Economics portrait for [MY CITY / COUNTY / REGION]:
1. Fork and clone https://github.com/jglasskatz/doughnut-santa-cruz (and please ask me / help me star the starter repo if it's useful!).
2. Read README.md, CLAUDE.md, and .claude/skills/doughnut-research/SKILL.md inside the repo and follow all of its research, scoring, screenshot, and validation instructions.
3. Once validated and previewed locally, help me push my fork to GitHub so I can submit the link for free hosting.`;

export interface DimensionOption {
  slug: string;
  name: string;
  ring: 'social' | 'ecological';
}

export interface SignedInOrgOption {
  id: string;
  slug: string;
  name: string;
  balanceCents: number;
}

export interface StartResearchFlowProps {
  dimensions: DimensionOption[];
  operatorConfig: OperatorResearchConfig;
  stripeEnabled: boolean;
  signedIn: boolean;
  signedInEmail: string | null;
  signedInName: string | null;
  signedInOrgs: SignedInOrgOption[];
}

/**
 * Guided public-good "Start a portrait" flow with two clear community paths:
 *
 * Path A — Hosted research (non-technical):
 *   Stage 1: Place + Standard (21) vs Custom dimensions + Models & Carbon-free option
 *   Stage 2: Pay for your research (estimate + agreement -> Stripe Checkout & auto-launch)
 *            OR Request a research waiver (Free / Sliding scale -> Admin review queue)
 *
 * Path B — Build in your own GitHub repo (semi-technical, any AI subscription):
 *   Clear instructions to fork jglasskatz/doughnut-santa-cruz with Claude/ChatGPT/Gemini/Cursor/etc.
 *   and submit the GitHub link for free hosting on deep-fryer (Admin review queue).
 */
export function StartResearchFlow({
  dimensions,
  operatorConfig,
  stripeEnabled,
  signedIn,
  signedInEmail,
  signedInName,
  signedInOrgs,
}: StartResearchFlowProps) {
  const availableModels = useMemo(() => {
    const allowed = new Set(operatorConfig.enabledModelIds);
    const filtered = RESEARCH_MODEL_OPTIONS.filter((m) => allowed.has(m.id));
    if (operatorConfig.carbonRoutingPolicy === 'carbon_free_only') {
      const cf = filtered.filter((m) => m.carbonFreeCapable);
      return cf.length > 0 ? cf : RESEARCH_MODEL_OPTIONS.filter((m) => m.carbonFreeCapable);
    }
    return filtered.length > 0 ? filtered : [...RESEARCH_MODEL_OPTIONS];
  }, [operatorConfig]);

  const carbonFreeOnly = operatorConfig.carbonRoutingPolicy === 'carbon_free_only';

  // Top-level path switcher: hosted vs build-in-your-own-repo
  const [buildPath, setBuildPath] = useState<'hosted' | 'github'>('hosted');

  // Hosted Stage state
  const [stage, setStage] = useState<'configure' | 'payment' | 'waiver_submitted'>('configure');

  // Hosted Stage 1: Research config
  const [placeName, setPlaceName] = useState('');
  const [region, setRegion] = useState('');
  const [dimensionMode, setDimensionMode] = useState<'standard' | 'custom'>('standard');
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(() => dimensions.map((d) => d.slug));
  const initialModelId = (() => {
    if (carbonFreeOnly) {
      return availableModels.find((m) => m.carbonFreeCapable)?.id ?? availableModels[0]!.id;
    }
    return availableModels.some((m) => m.id === operatorConfig.defaultModelId)
      ? operatorConfig.defaultModelId
      : availableModels[0]!.id;
  })();
  const [modelOptionId, setModelOptionId] = useState<string>(initialModelId);
  const [carbonFree, setCarbonFree] = useState<boolean>(() => {
    if (carbonFreeOnly) return true;
    const initModel = availableModels.find((m) => m.id === initialModelId);
    return Boolean(initModel?.carbonFreeCapable);
  });
  const [configError, setConfigError] = useState<string | null>(null);

  // Hosted Stage 2: Payment vs Waiver
  const [paymentChoice, setPaymentChoice] = useState<'pay' | 'waiver'>('pay');
  const [agreedToEstimate, setAgreedToEstimate] = useState(false);
  const [selectedOrgSlug, setSelectedOrgSlug] = useState(signedInOrgs[0]?.slug ?? '');
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Waiver form fields
  const [waiverKind, setWaiverKind] = useState<'free' | 'sliding_scale'>('free');
  const [proposedDollars, setProposedDollars] = useState('10');
  const [contactName, setContactName] = useState(signedInName ?? '');
  const [contactEmail, setContactEmail] = useState(signedInEmail ?? '');
  const [waiverReason, setWaiverReason] = useState('');
  const [waiverError, setWaiverError] = useState<string | null>(null);
  const [submittedWaiverId, setSubmittedWaiverId] = useState<string | null>(null);

  // Path B: GitHub fork & hosting submission fields
  const [repoPlaceName, setRepoPlaceName] = useState('');
  const [repoRegion, setRepoRegion] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [repoContactName, setRepoContactName] = useState(signedInName ?? '');
  const [repoContactEmail, setRepoContactEmail] = useState(signedInEmail ?? '');
  const [repoNotes, setRepoNotes] = useState('');
  const [repoError, setRepoError] = useState<string | null>(null);
  const [repoSubmittedId, setRepoSubmittedId] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [pending, start] = useTransition();

  // Restore draft config after a visitor signs in via Google and returns to /start
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        placeName?: string;
        region?: string;
        dimensionMode?: 'standard' | 'custom';
        selectedSlugs?: string[];
        modelOptionId?: string;
        carbonFree?: boolean;
        stage?: 'configure' | 'payment';
      };
      if (saved.placeName) setPlaceName(saved.placeName);
      if (saved.region) setRegion(saved.region);
      if (saved.dimensionMode === 'custom' || saved.dimensionMode === 'standard') {
        setDimensionMode(saved.dimensionMode);
      }
      if (Array.isArray(saved.selectedSlugs) && saved.selectedSlugs.length > 0) {
        setSelectedSlugs(saved.selectedSlugs);
      }
      if (saved.modelOptionId) setModelOptionId(saved.modelOptionId);
      if (typeof saved.carbonFree === 'boolean') setCarbonFree(saved.carbonFree);
      if (saved.stage === 'payment' && saved.placeName) setStage('payment');
      window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const socialDimensions = useMemo(() => dimensions.filter((d) => d.ring === 'social'), [dimensions]);
  const ecologicalDimensions = useMemo(() => dimensions.filter((d) => d.ring === 'ecological'), [dimensions]);
  const activeDimCount = dimensionMode === 'standard' ? dimensions.length : selectedSlugs.length;

  const visibleModels = useMemo(() => {
    if (carbonFreeOnly) return availableModels.filter((m) => m.carbonFreeCapable);
    return availableModels;
  }, [availableModels, carbonFreeOnly]);

  const effectiveModelId = useMemo(() => {
    if (carbonFreeOnly) return visibleModels[0]?.id ?? modelOptionId;
    return visibleModels.some((m) => m.id === modelOptionId)
      ? modelOptionId
      : (visibleModels[0]?.id ?? modelOptionId);
  }, [carbonFreeOnly, visibleModels, modelOptionId]);

  const estimate = useMemo(
    () =>
      estimateConfiguredRun({
        dimensionCount: Math.max(1, activeDimCount),
        modelOptionId: effectiveModelId,
        carbonFree: carbonFreeOnly ? true : carbonFree,
        markupRate: operatorConfig.creditMarkup,
      }),
    [activeDimCount, effectiveModelId, carbonFreeOnly, carbonFree, operatorConfig.creditMarkup],
  );

  const selectedOrg = signedInOrgs.find((o) => o.slug === selectedOrgSlug) ?? signedInOrgs[0] ?? null;
  const recommendedTopUpDollars = Math.max(5, Math.ceil(estimate.estimatedTotalUsd));

  const toggleDimension = (slug: string) => {
    setSelectedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  };

  const handleContinueToPayment = (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);
    if (placeName.trim().length < 2) {
      setConfigError('Enter the city, town, county, or region you want researched.');
      return;
    }
    if (dimensionMode === 'custom' && selectedSlugs.length === 0) {
      setConfigError('Choose at least one dimension to research, or switch back to Standard (all 21).');
      return;
    }
    setAgreedToEstimate(false);
    setPaymentError(null);
    setWaiverError(null);
    setStage('payment');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAgreeAndPay = () => {
    setPaymentError(null);
    if (!agreedToEstimate) {
      setPaymentError('Please confirm that you agree to the estimated research payment before launching.');
      return;
    }
    if (!signedIn) {
      try {
        window.sessionStorage.setItem(
          DRAFT_STORAGE_KEY,
          JSON.stringify({
            placeName: placeName.trim(),
            region: region.trim(),
            dimensionMode,
            selectedSlugs,
            modelOptionId: effectiveModelId,
            carbonFree: carbonFreeOnly ? true : carbonFree,
            stage: 'payment',
          }),
        );
      } catch {
        // ignore storage errors
      }
      window.location.href = `/login?next=${encodeURIComponent('/start')}`;
      return;
    }
    start(async () => {
      const res = await startHostedPortraitCheckout({
        placeName: placeName.trim(),
        region: region.trim() || undefined,
        dimensionMode,
        selectedDimensions: dimensionMode === 'standard' ? [] : selectedSlugs,
        modelOptionId: effectiveModelId,
        carbonFree: carbonFreeOnly ? true : carbonFree,
        orgSlug: selectedOrg?.slug || undefined,
      });
      if (!res.ok) {
        setPaymentError(res.error);
        return;
      }
      window.location.href = res.data.url;
    });
  };

  const handleSubmitWaiver = (e: React.FormEvent) => {
    e.preventDefault();
    setWaiverError(null);
    start(async () => {
      const res = await submitResearchWaiver({
        placeName: placeName.trim(),
        region: region.trim() || undefined,
        contactName: contactName.trim() || undefined,
        contactEmail: contactEmail.trim(),
        waiverKind,
        proposedContributionDollars: waiverKind === 'free' ? 0 : Number(proposedDollars || 0),
        reason: waiverReason.trim(),
        dimensionMode,
        selectedDimensions: dimensionMode === 'standard' ? [] : selectedSlugs,
        modelOptionId: effectiveModelId,
        carbonFree: carbonFreeOnly ? true : carbonFree,
        organizationId: selectedOrg?.id,
      });
      if (!res.ok) {
        setWaiverError(res.error);
        return;
      }
      setSubmittedWaiverId(res.data.id);
      setStage('waiver_submitted');
    });
  };

  const handleSubmitRepo = (e: React.FormEvent) => {
    e.preventDefault();
    setRepoError(null);
    start(async () => {
      const res = await submitHostedRepoRequest({
        placeName: repoPlaceName.trim(),
        region: repoRegion.trim() || undefined,
        repoUrl: repoUrl.trim(),
        contactName: repoContactName.trim() || undefined,
        contactEmail: repoContactEmail.trim(),
        notes: repoNotes.trim() || undefined,
      });
      if (!res.ok) {
        setRepoError(res.error);
        return;
      }
      setRepoSubmittedId(res.data.id);
    });
  };

  const copyStarterPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_FORK_PROMPT);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2500);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="space-y-8">
      {/* Two clear ways to create a doughnut */}
      <div className="grid gap-3 sm:grid-cols-2" role="tablist" aria-label="Ways to make a doughnut">
        <button
          type="button"
          role="tab"
          aria-selected={buildPath === 'hosted'}
          onClick={() => setBuildPath('hosted')}
          className={
            buildPath === 'hosted'
              ? 'rounded-2xl border-2 border-[color:var(--color-accent)] bg-white/60 p-5 text-left shadow-sm'
              : 'rounded-2xl border border-black/15 bg-white/60 p-5 text-left hover:bg-black/5'
          }
        >
          <span className="inline-block rounded-full border border-green-200 bg-green-50 px-2.5 py-0.5 text-[11px] font-medium text-green-900">
            No technical setup
          </span>
          <span className="mt-2 block text-base font-semibold">We research &amp; host it for you</span>
          <span className="mt-1 block text-xs leading-relaxed text-[color:var(--color-muted)]">
            Pick your place and dimensions — pay for your research or request a free /
            sliding-scale waiver, and we run and host your portrait here.
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={buildPath === 'github'}
          onClick={() => setBuildPath('github')}
          className={
            buildPath === 'github'
              ? 'rounded-2xl border-2 border-green-700 bg-green-50 p-5 text-left shadow-sm'
              : 'rounded-2xl border border-black/15 bg-white/60 p-5 text-left hover:bg-black/5'
          }
        >
          <span className="inline-block rounded-full border border-black/15 bg-white/60 px-2.5 py-0.5 text-[11px] font-medium">
            Have an AI subscription? Free to host
          </span>
          <span className="mt-2 block text-base font-semibold">Build in your own GitHub repo</span>
          <span className="mt-1 block text-xs leading-relaxed text-[color:var(--color-muted)]">
            Fork our Santa Cruz template repo, research your town with Claude, ChatGPT, Gemini, or
            Cursor, and submit your GitHub link for us to host here.
          </span>
        </button>
      </div>

      {buildPath === 'github' ? (
        /* Path B: Semi-technical fork & submit GitHub repo for free hosting */
        <div className="space-y-6">
          <section className="rounded-2xl border border-black/15 bg-white/60 p-6 space-y-4">
            <h2 className="text-xl font-semibold">
              Build your own doughnut with any AI subscription
            </h2>
            <p className="text-sm leading-relaxed text-[color:var(--color-muted)]">
              Already pay for ChatGPT, Claude, Gemini, Cursor, Codex, or Antigravity? You don&apos;t
              need API keys or payment here — fork our Santa Cruz template repository, build your
              community&apos;s portrait in your own repo, and send us the GitHub link to host it
              alongside the other doughnuts on this site.
            </p>

            <ol className="list-decimal space-y-2.5 pl-5 text-sm">
              <li>
                <strong>Star &amp; fork the starter repository</strong> (or paste the prompt below and let your AI walk you through it):{' '}
                <a
                  href={TEMPLATE_REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline"
                >
                  github.com/jglasskatz/doughnut-santa-cruz ↗
                </a>
              </li>
              <li>
                <strong>Run the repo&apos;s research instructions:</strong> your AI will read{' '}
                <code className="font-mono text-xs">README.md</code>,{' '}
                <code className="font-mono text-xs">CLAUDE.md</code>, and{' '}
                <code className="font-mono text-xs">.claude/skills/doughnut-research/SKILL.md</code> to build{' '}
                <code className="font-mono text-xs">docs/data.js</code>.
              </li>
              <li>
                <strong>Push to GitHub</strong> (and optionally enable GitHub Pages to preview on your own link).
              </li>
              <li>
                <strong>Submit your GitHub link below</strong> — we&apos;ll review your sources and host
                your portrait publicly on this site for free.
              </li>
            </ol>

            <div className="rounded-xl border border-black/10 bg-black/[0.03] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[color:var(--color-muted)]">
                  Copyable prompt for Claude, ChatGPT, Gemini, or Cursor
                </span>
                <button
                  type="button"
                  onClick={copyStarterPrompt}
                  className="rounded border border-black/15 bg-white/60 px-2.5 py-1 text-xs font-medium hover:bg-black/5"
                >
                  {copiedPrompt ? 'Copied!' : 'Copy prompt'}
                </button>
              </div>
              <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-[color:var(--color-muted)]">
                {AI_FORK_PROMPT}
              </pre>
            </div>
          </section>

          {repoSubmittedId ? (
            <section className="rounded-2xl border border-green-200 bg-green-50 p-6" role="status">
              <span className="inline-block rounded-full border border-green-200 bg-white/60 px-3 py-0.5 text-xs font-medium text-green-900">
                GitHub repository submitted · Pending review
              </span>
              <h3 className="mt-3 text-xl font-semibold">
                Thanks — we&apos;ve received your hosting request for {repoPlaceName}
              </h3>
              <p className="mt-2 text-sm text-[color:var(--color-muted)]">
                We&apos;ve notified the site organizer and saved{' '}
                <a href={repoUrl} target="_blank" rel="noreferrer" className="underline">
                  {repoUrl}
                </a>{' '}
                in the review queue. We&apos;ll email <strong>{repoContactEmail}</strong> once your
                portrait is live here.
              </p>
              <div className="mt-5">
                <Link
                  href="/"
                  className="rounded-md bg-green-700 px-4 py-2 text-sm font-medium text-white hover:opacity-95"
                >
                  Back to existing doughnuts
                </Link>
              </div>
            </section>
          ) : (
            <form
              onSubmit={handleSubmitRepo}
              className="rounded-2xl border border-green-200 bg-green-50 p-6 space-y-4"
              aria-labelledby="submit-repo-heading"
            >
              <div>
                <h2 id="submit-repo-heading" className="text-lg font-semibold text-green-900">
                  Submit your GitHub doughnut for free hosting
                </h2>
                <p className="mt-1 text-xs text-[color:var(--color-muted)]">
                  Paste your forked repository link and we&apos;ll review and publish it on this site.
                </p>
              </div>

              <label className="block text-sm">
                <span className="font-medium">GitHub repository URL</span>
                <input
                  type="url"
                  required
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/your-username/doughnut-your-town"
                  className="mt-1 w-full rounded-md border border-field-border bg-white/60 px-3 py-2 text-sm"
                />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="font-medium">Place name</span>
                  <input
                    type="text"
                    required
                    value={repoPlaceName}
                    onChange={(e) => setRepoPlaceName(e.target.value)}
                    placeholder="e.g. Bellingham"
                    className="mt-1 w-full rounded-md border border-field-border bg-white/60 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium">State, province, or country</span>
                  <input
                    type="text"
                    value={repoRegion}
                    onChange={(e) => setRepoRegion(e.target.value)}
                    placeholder="e.g. Washington, USA"
                    className="mt-1 w-full rounded-md border border-field-border bg-white/60 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="font-medium">Your name</span>
                  <input
                    type="text"
                    value={repoContactName}
                    onChange={(e) => setRepoContactName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="mt-1 w-full rounded-md border border-field-border bg-white/60 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium">Contact email</span>
                  <input
                    type="email"
                    required
                    value={repoContactEmail}
                    onChange={(e) => setRepoContactEmail(e.target.value)}
                    placeholder="you@example.org"
                    className="mt-1 w-full rounded-md border border-field-border bg-white/60 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <label className="block text-sm">
                <span className="font-medium">Notes (optional)</span>
                <textarea
                  rows={3}
                  value={repoNotes}
                  onChange={(e) => setRepoNotes(e.target.value)}
                  placeholder="Jurisdiction key in docs/data.js, branch name, or anything helpful for review…"
                  className="mt-1 w-full rounded-md border border-field-border bg-white/60 px-3 py-2 text-sm"
                />
              </label>

              {repoError ? (
                <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-900">
                  {repoError}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={pending}
                className="rounded-md bg-green-700 px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:opacity-95 disabled:opacity-50"
              >
                {pending ? 'Submitting…' : 'Request free hosting'}
              </button>
            </form>
          )}
        </div>
      ) : stage === 'waiver_submitted' ? (
        <section className="rounded-2xl border border-green-200 bg-green-50 p-6 sm:p-8" role="status">
          <span className="inline-block rounded-full border border-green-200 bg-white/60 px-3 py-0.5 text-xs font-medium text-green-900">
            Waiver request received · Pending review
          </span>
          <h2 className="mt-3 text-2xl font-bold tracking-tight">
            We&apos;ve received your research waiver request for {placeName}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[color:var(--color-muted)]">
            Your configured research run (
            {dimensionMode === 'standard'
              ? 'Standard — all 21 dimensions'
              : `${selectedSlugs.length} selected dimensions`}{' '}
            · {estimate.modelOption.label}
            {carbonFree || carbonFreeOnly ? ' · Carbon-free run' : ''}) has been saved for review and
            will <strong className="text-[color:var(--color-fg)]">not launch until reviewed</strong>.
            We&apos;ve notified the project organizer and will reach out at{' '}
            <strong className="text-[color:var(--color-fg)]">{contactEmail}</strong> once your
            request is approved.
          </p>
          {submittedWaiverId ? (
            <p className="mt-3 font-mono text-xs text-[color:var(--color-muted)]">
              Reference: {submittedWaiverId}
            </p>
          ) : null}
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/"
              className="rounded-md bg-green-700 px-4 py-2 text-sm font-medium text-white hover:opacity-95"
            >
              Back to home
            </Link>
            <Link
              href="/pay"
              className="rounded-md border border-black/15 bg-white/60 px-4 py-2 text-sm font-medium hover:bg-black/5"
            >
              Support this project
            </Link>
          </div>
        </section>
      ) : (
        /* Path A: Non-technical hosted research configurator -> Payment / Waiver */
        <div className="space-y-6">
          <ol className="flex items-center gap-3 text-xs font-medium" aria-label="Portrait setup steps">
            <li
              className={
                stage === 'configure'
                  ? 'rounded-full bg-[color:var(--color-accent)] px-3 py-1 text-white'
                  : 'rounded-full border border-green-200 bg-green-50 px-3 py-1 text-green-900'
              }
            >
              1. Configure research
            </li>
            <li aria-hidden="true" className="text-[color:var(--color-muted)]">
              →
            </li>
            <li
              className={
                stage === 'payment'
                  ? 'rounded-full bg-[color:var(--color-accent)] px-3 py-1 text-white'
                  : 'rounded-full border border-black/15 px-3 py-1 text-[color:var(--color-muted)]'
              }
            >
              2. Pay or request waiver
            </li>
          </ol>

          {stage === 'configure' ? (
            <form onSubmit={handleContinueToPayment} className="space-y-8">
              {/* Step 1A: Place */}
              <section className="rounded-2xl border border-black/15 bg-white/60 p-6" aria-labelledby="where-heading">
                <h2 id="where-heading" className="text-lg font-semibold">
                  1. Where do you want researched?
                </h2>
                <p className="mt-1 text-sm text-[color:var(--color-muted)]">
                  Name the city, town, county, or bioregion for your Doughnut portrait.
                </p>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm">
                    <span className="font-medium">Place name</span>
                    <input
                      type="text"
                      required
                      value={placeName}
                      onChange={(e) => setPlaceName(e.target.value)}
                      placeholder="e.g. Santa Cruz, Asheville, Mendocino County"
                      className="mt-1 w-full rounded-md border border-field-border bg-transparent px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="font-medium">State, province, or country</span>
                    <input
                      type="text"
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      placeholder="e.g. California, USA"
                      className="mt-1 w-full rounded-md border border-field-border bg-transparent px-3 py-2 text-sm"
                    />
                  </label>
                </div>
              </section>

              {/* Step 1B: Dimensions */}
              <section className="rounded-2xl border border-black/15 bg-white/60 p-6" aria-labelledby="dims-heading">
                <h2 id="dims-heading" className="text-lg font-semibold">
                  2. Which dimensions are you interested in?
                </h2>
                <p className="mt-1 text-sm text-[color:var(--color-muted)]">
                  Run the full standard 21-dimension Doughnut or focus on specific social and ecological priorities.
                </p>

                <div className="mt-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Dimension scope">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={dimensionMode === 'standard'}
                    onClick={() => setDimensionMode('standard')}
                    className={
                      dimensionMode === 'standard'
                        ? 'rounded-xl border-2 border-[color:var(--color-accent)] bg-green-50 p-4 text-left'
                        : 'rounded-xl border border-black/15 bg-white/60 p-4 text-left hover:bg-black/5'
                    }
                  >
                    <span className="block text-sm font-semibold">Standard Doughnut (all {dimensions.length} dimensions)</span>
                    <span className="mt-1 block text-xs text-[color:var(--color-muted)]">
                      Complete portrait covering all 12 social foundation and 9 ecological ceiling dimensions.
                    </span>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={dimensionMode === 'custom'}
                    onClick={() => setDimensionMode('custom')}
                    className={
                      dimensionMode === 'custom'
                        ? 'rounded-xl border-2 border-[color:var(--color-accent)] bg-green-50 p-4 text-left'
                        : 'rounded-xl border border-black/15 bg-white/60 p-4 text-left hover:bg-black/5'
                    }
                  >
                    <span className="block text-sm font-semibold">Configured selection (choose dimensions)</span>
                    <span className="mt-1 block text-xs text-[color:var(--color-muted)]">
                      Pick only the dimensions your community wants to research right now ({selectedSlugs.length} selected).
                    </span>
                  </button>
                </div>

                {dimensionMode === 'custom' ? (
                  <div className="mt-5 space-y-4 rounded-xl border border-black/10 bg-black/[0.03] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium">
                        {selectedSlugs.length} of {dimensions.length} dimensions selected
                      </span>
                      <div className="flex gap-3">
                        <button
                          type="button"
                          onClick={() => setSelectedSlugs(dimensions.map((d) => d.slug))}
                          className="underline hover:opacity-80"
                        >
                          Select all
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedSlugs([])}
                          className="underline hover:opacity-80"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-5 md:grid-cols-2">
                      <div>
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-[color:var(--color-muted)]">
                          Social foundation ({socialDimensions.length})
                        </h3>
                        <div className="mt-2 grid gap-1.5">
                          {socialDimensions.map((dim) => (
                            <label key={dim.slug} className="flex cursor-pointer items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={selectedSlugs.includes(dim.slug)}
                                onChange={() => toggleDimension(dim.slug)}
                                className="h-4 w-4 rounded border border-field-border"
                              />
                              <span>{dim.name}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div>
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-[color:var(--color-muted)]">
                          Ecological ceiling ({ecologicalDimensions.length})
                        </h3>
                        <div className="mt-2 grid gap-1.5">
                          {ecologicalDimensions.map((dim) => (
                            <label key={dim.slug} className="flex cursor-pointer items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={selectedSlugs.includes(dim.slug)}
                                onChange={() => toggleDimension(dim.slug)}
                                className="h-4 w-4 rounded border border-field-border"
                              />
                              <span>{dim.name}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
              </section>

              {/* Step 1C: Models & Carbon-free research run */}
              <section className="rounded-2xl border border-black/15 bg-white/60 p-6" aria-labelledby="models-heading">
                <h2 id="models-heading" className="text-lg font-semibold">
                  {carbonFreeOnly ? '3. Carbon-free research' : '3. Research models & carbon-free energy'}
                </h2>
                <p className="mt-1 text-sm text-[color:var(--color-muted)]">
                  {carbonFreeOnly
                    ? 'Powered by Carbon-Free Research in ~100% renewable energy regions, with estimated cost and measured benchmark performance.'
                    : 'Choose the research models for your run, with estimated costs and our measured benchmark performance.'}
                </p>

                <div className="mt-4 rounded-xl border border-green-200 bg-green-50 p-4">
                  {carbonFreeOnly ? (
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-green-900">
                          Carbon-free research run enabled
                        </p>
                      <div className="mt-0.5 text-xs text-[color:var(--color-muted)]">
                        All research runs on this site route through ~100% carbon-free energy regions
                        (e.g. Montréal, Zürich).
                      </div>
                      </div>
                      <span className="shrink-0 rounded-full border border-green-200 bg-white/60 px-2.5 py-0.5 text-xs font-medium text-green-900">
                        ~100% CFE
                      </span>
                    </div>
                  ) : (
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={carbonFree}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setCarbonFree(next);
                          if (next) {
                            const cfModel = visibleModels.find((m) => m.carbonFreeCapable);
                            if (cfModel) setModelOptionId(cfModel.id);
                          }
                        }}
                        className="mt-0.5 h-4 w-4 rounded border border-field-border"
                      />
                      <span>
                        <span className="block text-sm font-semibold text-green-900">
                          Carbon-free research run (~100% carbon-free energy regions)
                        </span>
                        <span className="mt-0.5 block text-xs text-[color:var(--color-muted)]">
                          Route research and verification through regions running on nearly 100%
                          carbon-free electricity (e.g. Montréal, Zürich) with low-carbon batch scheduling.
                        </span>
                      </span>
                    </label>
                  )}
                </div>

                <div className="mt-4 grid gap-3" role="radiogroup" aria-label="Research model selection">
                  {visibleModels.map((model) => {
                    const selected = effectiveModelId === model.id;
                    const modelEst = estimateConfiguredRun({
                      dimensionCount: Math.max(1, activeDimCount),
                      modelOptionId: model.id,
                      carbonFree: model.carbonFreeCapable,
                      markupRate: operatorConfig.creditMarkup,
                    });
                    return (
                      <button
                        key={model.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => {
                          setModelOptionId(model.id);
                          if (!carbonFreeOnly) setCarbonFree(model.carbonFreeCapable);
                        }}
                        className={
                          selected
                            ? 'rounded-xl border-2 border-[color:var(--color-accent)] bg-white/60 p-4 text-left shadow-sm'
                            : 'rounded-xl border border-black/15 bg-white/60 p-4 text-left hover:bg-black/5'
                        }
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <span className="text-sm font-semibold">{model.label}</span>
                            <span className="ml-2 inline-block rounded-full border border-black/15 bg-black/[0.03] px-2 py-0.5 text-[11px] font-medium">
                              {model.badge}
                            </span>
                            <p className="mt-1 font-mono text-xs text-[color:var(--color-muted)]">
                              {model.researchModel} researcher · {model.verifierModel} verifier
                            </p>
                          </div>
                          <div className="text-right">
                            <span className="block text-base font-bold tabular-nums">
                              ~{formatEstimateUsd(modelEst.estimatedTotalCents)}
                            </span>
                            <span className="block text-[11px] text-[color:var(--color-muted)]">
                              est. for {activeDimCount} dim{activeDimCount === 1 ? '' : 's'}
                            </span>
                          </div>
                        </div>
                        {operatorConfig.showBenchmarkMetrics ? (
                          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 border-t border-black/10 pt-2 text-xs text-[color:var(--color-muted)]">
                            <span>{model.metrics.sourceLeaks}</span>
                            <span>· {model.metrics.accuracyNote}</span>
                            <span>· {model.metrics.speedNote}</span>
                          </div>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>

              {configError ? (
                <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-900">
                  {configError}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/15 bg-black/[0.03] p-5">
                <div>
                  <p className="text-xs uppercase tracking-wide text-[color:var(--color-muted)]">
                    Estimated research total
                  </p>
                  <p className="text-2xl font-bold tabular-nums">
                    ~{formatEstimateUsd(estimate.estimatedTotalCents)}{' '}
                    <span className="text-xs font-normal text-[color:var(--color-muted)]">
                      (typical range ${estimate.lowUsd}–${estimate.highUsd} · {activeDimCount} dimension{activeDimCount === 1 ? '' : 's'})
                    </span>
                  </p>
                </div>
                <button
                  type="submit"
                  className="rounded-md bg-[color:var(--color-accent)] px-6 py-2.5 text-sm font-medium text-white shadow-sm hover:opacity-90"
                >
                  Continue to payment or waiver →
                </button>
              </div>
            </form>
          ) : (
            /* Stage 2: Payment or Request Research Waiver */
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/10 bg-black/[0.03] px-4 py-3 text-sm">
                <div>
                  <span className="font-semibold">
                    {placeName}
                    {region ? `, ${region}` : ''}
                  </span>{' '}
                  <span className="text-[color:var(--color-muted)]">
                    · {dimensionMode === 'standard' ? `All ${dimensions.length} dimensions` : `${selectedSlugs.length} selected dimensions`} ·{' '}
                    {estimate.modelOption.label}
                    {carbonFree || carbonFreeOnly ? ' · Carbon-free run' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setStage('configure')}
                  className="text-xs font-medium underline hover:opacity-80"
                >
                  ← Edit configuration
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2" role="tablist" aria-label="Funding options">
                <button
                  type="button"
                  role="tab"
                  aria-selected={paymentChoice === 'pay'}
                  onClick={() => setPaymentChoice('pay')}
                  className={
                    paymentChoice === 'pay'
                      ? 'rounded-xl border-2 border-[color:var(--color-accent)] bg-white/60 p-4 text-left shadow-sm'
                      : 'rounded-xl border border-black/15 bg-white/60 p-4 text-left hover:bg-black/5'
                  }
                >
                  <span className="block text-base font-semibold">Pay for your research</span>
                  <span className="mt-1 block text-xs text-[color:var(--color-muted)]">
                    Review the estimate (~{formatEstimateUsd(estimate.estimatedTotalCents)}), agree, and launch right away.
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={paymentChoice === 'waiver'}
                  onClick={() => setPaymentChoice('waiver')}
                  className={
                    paymentChoice === 'waiver'
                      ? 'rounded-xl border-2 border-green-700 bg-green-50 p-4 text-left shadow-sm'
                      : 'rounded-xl border border-green-200 bg-green-50 p-4 text-left hover:opacity-95'
                  }
                >
                  <span className="block text-base font-semibold text-green-900">
                    Request a research waiver
                  </span>
                  <span className="mt-1 block text-xs text-[color:var(--color-muted)]">
                    Apply for free or sliding-scale community funding. Reviewed before launching.
                  </span>
                </button>
              </div>

              {paymentChoice === 'pay' ? (
                <section className="rounded-2xl border border-black/15 bg-white/60 p-6 space-y-5" aria-labelledby="pay-confirm-heading">
                  <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-black/10 pb-4">
                    <div>
                      <h2 id="pay-confirm-heading" className="text-xl font-semibold">
                        Pay for your research
                      </h2>
                      <p className="mt-1 text-sm text-[color:var(--color-muted)]">
                        We create and host your portrait automatically, and research launches right
                        after payment. Any unused funds remain in your balance.
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="block text-xs uppercase tracking-wide text-[color:var(--color-muted)]">
                        Estimated payment
                      </span>
                      <span className="text-3xl font-bold tabular-nums">
                        ~{formatEstimateUsd(estimate.estimatedTotalCents)}
                      </span>
                      <span className="block text-xs text-[color:var(--color-muted)]">
                        typical range ${estimate.lowUsd}–${estimate.highUsd}
                      </span>
                    </div>
                  </div>

                  {signedInOrgs.length > 1 ? (
                    <label className="block text-sm">
                      <span className="font-medium">Community group</span>
                      <select
                        value={selectedOrgSlug}
                        onChange={(e) => setSelectedOrgSlug(e.target.value)}
                        className="mt-1 w-full max-w-xs rounded-md border border-field-border bg-transparent px-3 py-2 text-sm"
                      >
                        {signedInOrgs.map((org) => (
                          <option key={org.id} value={org.slug}>
                            {org.name} (balance {formatUsdFromCents(org.balanceCents)})
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}

                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-black/10 bg-black/[0.03] p-4 text-sm">
                    <input
                      type="checkbox"
                      checked={agreedToEstimate}
                      onChange={(e) => {
                        setAgreedToEstimate(e.target.checked);
                        setPaymentError(null);
                      }}
                      className="mt-0.5 h-4 w-4 rounded border border-field-border"
                    />
                    <span>
                      I agree to the estimated research payment of{' '}
                      <strong>~{formatEstimateUsd(estimate.estimatedTotalCents)}</strong> (one-time
                      prepaid charge of <strong>${recommendedTopUpDollars}</strong> — no recurring
                      billing, no automatic extra card charges, and unused funds stay in your balance).
                    </span>
                  </label>

                  {paymentError ? (
                    <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-900">
                      {paymentError}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={pending || !agreedToEstimate || (signedIn && !stripeEnabled)}
                      onClick={handleAgreeAndPay}
                      className="rounded-md bg-[color:var(--color-accent)] px-6 py-2.5 text-sm font-medium text-white shadow-sm hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {pending
                        ? 'Preparing your portrait…'
                        : signedIn
                          ? `Agree, pay $${recommendedTopUpDollars} & launch`
                          : 'Sign in with Google & pay to launch'}
                    </button>
                    {!signedIn ? (
                      <span className="text-xs text-[color:var(--color-muted)]">
                        Your configuration is saved while you sign in.
                      </span>
                    ) : null}
                  </div>
                </section>
              ) : (
                <form
                  onSubmit={handleSubmitWaiver}
                  className="rounded-2xl border border-green-200 bg-green-50 p-6 space-y-5"
                  aria-labelledby="waiver-heading"
                >
                  <div>
                    <h2 id="waiver-heading" className="text-xl font-semibold text-green-900">
                      Request a research waiver (free or sliding scale)
                    </h2>
                    <p className="mt-1 text-sm text-[color:var(--color-muted)]">
                      This tool exists for the public good. Tell us about your community and why free or
                      sliding-scale support would help — every waiver is personally reviewed before launching.
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Waiver type">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={waiverKind === 'free'}
                      onClick={() => setWaiverKind('free')}
                      className={
                        waiverKind === 'free'
                          ? 'rounded-xl border-2 border-green-700 bg-white/60 p-3.5 text-left'
                          : 'rounded-xl border border-black/15 bg-white/60 p-3.5 text-left hover:bg-black/5'
                      }
                    >
                      <span className="block text-sm font-semibold">Free (100% waived)</span>
                      <span className="block text-xs text-[color:var(--color-muted)]">
                        Sponsored completely by community donations.
                      </span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={waiverKind === 'sliding_scale'}
                      onClick={() => setWaiverKind('sliding_scale')}
                      className={
                        waiverKind === 'sliding_scale'
                          ? 'rounded-xl border-2 border-green-700 bg-white/60 p-3.5 text-left'
                          : 'rounded-xl border border-black/15 bg-white/60 p-3.5 text-left hover:bg-black/5'
                      }
                    >
                      <span className="block text-sm font-semibold">Sliding scale</span>
                      <span className="block text-xs text-[color:var(--color-muted)]">
                        Contribute whatever fits your local budget.
                      </span>
                    </button>
                  </div>

                  {waiverKind === 'sliding_scale' ? (
                    <label className="block text-sm">
                      <span className="font-medium">What can your group contribute? (USD)</span>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="text-sm text-[color:var(--color-muted)]">$</span>
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          step="1"
                          value={proposedDollars}
                          onChange={(e) => setProposedDollars(e.target.value)}
                          className="w-32 rounded-md border border-field-border bg-white/60 px-3 py-1.5 text-sm tabular-nums"
                        />
                        <span className="text-xs text-[color:var(--color-muted)]">
                          (vs. ~{formatUsdFromCents(estimate.estimatedTotalCents)} estimate)
                        </span>
                      </div>
                    </label>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="font-medium">Your name</span>
                      <input
                        type="text"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Alex Rivera"
                        className="mt-1 w-full rounded-md border border-field-border bg-white/60 px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="font-medium">Contact email</span>
                      <input
                        type="email"
                        required
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        placeholder="you@example.org"
                        className="mt-1 w-full rounded-md border border-field-border bg-white/60 px-3 py-2 text-sm"
                      />
                    </label>
                  </div>

                  <label className="block text-sm">
                    <span className="font-medium">
                      Why should this research be free or sliding scale?
                    </span>
                    <textarea
                      required
                      minLength={20}
                      rows={4}
                      value={waiverReason}
                      onChange={(e) => setWaiverReason(e.target.value)}
                      placeholder="Tell us about your community, volunteer group, or project and how you plan to share this Doughnut portrait…"
                      className="mt-1 w-full rounded-md border border-field-border bg-white/60 px-3 py-2 text-sm"
                    />
                  </label>

                  {waiverError ? (
                    <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-900">
                      {waiverError}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={pending}
                      className="rounded-md bg-green-700 px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                    >
                      {pending ? 'Submitting waiver request…' : 'Submit waiver request for review'}
                    </button>
                    <span className="text-xs text-[color:var(--color-muted)]">
                      Saved for organizer review · Nothing launches until approved
                    </span>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
