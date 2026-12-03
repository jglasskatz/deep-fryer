'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Doughnut, type DoughnutDimension } from '@/components/doughnut/Doughnut';
import type { DoughnutLabels } from '@/lib/i18n/doughnut';
import type { RunPhase } from '@/lib/run-progress';

export interface LiveDimensionChip {
  key: string;
  name: string;
  ring: 'social' | 'ecological';
  status: 'pending' | 'running' | 'complete' | 'failed';
  findingCount: number;
  reviewHref: string;
}

export function LiveRunDoughnut({
  tenantSlug,
  runId,
  portraitName,
  phase,
  social,
  ecological,
  labels,
  chips,
  completedCount,
  totalCount,
  etaText,
}: {
  tenantSlug: string;
  runId: string;
  portraitName: string;
  phase: RunPhase;
  social: DoughnutDimension[];
  ecological: DoughnutDimension[];
  labels: DoughnutLabels;
  chips: LiveDimensionChip[];
  completedCount: number;
  totalCount: number;
  etaText: string | null;
}) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);

  const sharePath = `/${tenantSlug}/admin/research/${runId}`;
  const fullUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${sharePath}`
      : sharePath;

  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // clipboard unavailable
    }
  }, [fullUrl]);

  const inProgress = phase === 'queued' || phase === 'running' || phase === 'auditing';
  const activeDims = useMemo(() => chips.filter((c) => c.status === 'running'), [chips]);
  const doneDims = useMemo(() => chips.filter((c) => c.status === 'complete'), [chips]);

  const hrefBySlug = useMemo(
    () => new Map(chips.map((c) => [c.key, c.reviewHref])),
    [chips],
  );

  const onSelect = useCallback(
    (dim: DoughnutDimension | null) => {
      if (!dim) return;
      const href = hrefBySlug.get(dim.slug);
      if (href) router.push(href);
    },
    [hrefBySlug, router],
  );

  const summary = `Live draft portrait for ${portraitName}. ${doneDims.length} of ${chips.length} dimensions complete so far.`;

  return (
    <section
      aria-label="Live portrait build preview"
      className="mt-6 rounded-2xl border border-black/15 bg-white/60 p-5 sm:p-6 space-y-5"
    >
      {/* Persistent background-safe comeback link */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm">
        <div className="min-w-0">
          <p className="font-semibold text-green-900">
            {inProgress
              ? 'Research continues in the background — safe to leave & come back'
              : 'Direct link to this research run'}
          </p>
          <p className="mt-0.5 truncate font-mono text-xs text-[color:var(--color-muted)]" title={fullUrl}>
            {sharePath}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={copyLink}
            className="rounded-md border border-green-200 bg-white/60 px-3 py-1.5 text-xs font-medium text-green-900 hover:opacity-90"
          >
            {copied ? 'Copied link!' : 'Copy link to return'}
          </button>
          <Link
            href={`/${tenantSlug}/admin/draft`}
            className="rounded-md bg-green-700 px-3 py-1.5 text-xs font-medium text-white hover:opacity-95"
          >
            Draft view
          </Link>
        </div>
      </div>

      {/* Live Doughnut + active dimension pulse feed */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,460px)_1fr] lg:items-center">
        <div className="relative mx-auto w-full max-w-[460px]">
          {inProgress ? (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-4 rounded-full border-2 border-dashed border-green-600/35 animate-[spin_28s_linear_infinite]"
            />
          ) : null}
          <div className="relative">
            <Doughnut
              social={social}
              ecological={ecological}
              size={460}
              onSelect={onSelect}
              ariaLabel={summary}
              labels={labels}
            />
            {inProgress ? (
              <div className="mt-2 flex items-center justify-center gap-2 text-xs text-green-900">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-600 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-700" />
                </span>
                <span className="font-medium">
                  Building portrait live · {completedCount}/{totalCount} steps complete
                  {etaText ? ` · ${etaText}` : ''}
                </span>
              </div>
            ) : (
              <p className="mt-2 text-center text-xs text-[color:var(--color-muted)]">
                Click any filled wedge to open its findings in the review queue.
              </p>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <h2 className="text-base font-semibold">
              {portraitName} draft assembly ({doneDims.length}/{chips.length} dimensions)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[color:var(--color-muted)]">
              Each wedge fills in automatically as its researcher &amp; verifier finish. Pending
              dimensions stay gray until data arrives; nothing goes public until you review and publish.
            </p>
          </div>

          {activeDims.length > 0 ? (
            <div className="rounded-lg border border-green-200 bg-green-50/70 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-green-900">
                Researching right now
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {activeDims.map((d) => (
                  <span
                    key={d.key}
                    className="inline-flex items-center gap-1.5 rounded-full border border-green-200 bg-white/60 px-2.5 py-0.5 text-xs font-medium text-green-900"
                  >
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-green-700" />
                    {d.name}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div className="grid max-h-[260px] gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
            {chips.map((c) => (
              <Link
                key={c.key}
                href={c.reviewHref}
                className="flex items-center justify-between gap-2 rounded-md border border-black/10 px-2.5 py-1.5 text-xs hover:bg-black/5"
              >
                <span className="truncate font-medium">{c.name}</span>
                <span
                  className={
                    c.status === 'complete'
                      ? 'shrink-0 rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-900'
                      : c.status === 'running'
                        ? 'shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900'
                        : c.status === 'failed'
                          ? 'shrink-0 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-900'
                          : 'shrink-0 rounded bg-black/5 px-1.5 py-0.5 text-[10px] text-[color:var(--color-muted)]'
                  }
                >
                  {c.status === 'complete'
                    ? c.findingCount > 0
                      ? `${c.findingCount} ready`
                      : 'Done'
                    : c.status === 'running'
                      ? 'Active'
                      : c.status === 'failed'
                        ? 'Failed'
                        : 'Queued'}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
