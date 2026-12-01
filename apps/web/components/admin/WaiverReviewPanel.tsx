'use client';

import { useState, useTransition } from 'react';
import { formatUsdFromCents, researchModelOptionById } from '@deep-fryer/core';
import { reviewResearchWaiver } from '@/lib/waiver-actions';

export interface WaiverItemView {
  id: string;
  placeName: string;
  region: string | null;
  contactName: string | null;
  contactEmail: string;
  waiverKind: 'free' | 'sliding_scale';
  proposedContributionCents: number;
  reason: string;
  dimensionMode: 'standard' | 'custom';
  selectedDimensions: string[];
  modelOptionId: string;
  carbonFree: boolean;
  estimatedCostCents: number;
  status: 'pending' | 'approved' | 'declined';
  reviewNote: string | null;
  grantedCreditsCents: number | null;
  createdAt: string;
  organizationId: string | null;
}

function WaiverRowCard({ item, readOnly }: { item: WaiverItemView; readOnly?: boolean }) {
  const defaultGrant = Math.max(
    0,
    Math.ceil((item.estimatedCostCents - item.proposedContributionCents) / 100),
  );
  const [grantDollars, setGrantDollars] = useState(String(defaultGrant));
  const [note, setNote] = useState(item.reviewNote ?? '');
  const [status, setStatus] = useState<'pending' | 'approved' | 'declined'>(item.status);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const model = researchModelOptionById(item.modelOptionId);

  const act = (decision: 'approved' | 'declined') => {
    setError(null);
    if (readOnly) {
      setStatus(decision);
      return;
    }
    start(async () => {
      const res = await reviewResearchWaiver({
        id: item.id,
        decision,
        reviewNote: note.trim() || undefined,
        grantCreditsDollars: decision === 'approved' ? Number(grantDollars || 0) : 0,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setStatus(res.data.status);
    });
  };

  const badgeClass =
    status === 'approved'
      ? 'border-green-200 bg-green-50 text-green-900'
      : status === 'declined'
        ? 'border-red-200 bg-red-50 text-red-900'
        : 'border-amber-200 bg-amber-50 text-amber-900';

  return (
    <article className="rounded-xl border border-black/15 bg-white/60 p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">
            {item.placeName}
            {item.region ? <span className="font-normal text-[color:var(--color-muted)]"> · {item.region}</span> : null}
          </h3>
          <p className="mt-0.5 text-xs text-[color:var(--color-muted)]">
            Requested {item.createdAt.slice(0, 10)} by{' '}
            {item.contactName ? `${item.contactName} · ` : ''}
            <a className="underline" href={`mailto:${item.contactEmail}`}>
              {item.contactEmail}
            </a>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-black/15 bg-black/[0.03] px-2.5 py-0.5 text-xs font-medium">
            {item.waiverKind === 'free'
              ? 'Free waiver (100%)'
              : `Sliding scale (${formatUsdFromCents(item.proposedContributionCents)} offered)`}
          </span>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${badgeClass}`}>
            {status}
          </span>
        </div>
      </div>

      <dl className="grid gap-2 rounded-lg border border-black/10 bg-black/[0.03] p-3 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-[color:var(--color-muted)]">Dimensions</dt>
          <dd className="mt-0.5 font-medium">
            {item.dimensionMode === 'standard'
              ? 'Standard (all 21)'
              : `Custom (${item.selectedDimensions.length})`}
          </dd>
        </div>
        <div>
          <dt className="text-[color:var(--color-muted)]">Model preset</dt>
          <dd className="mt-0.5 font-medium">{model.label}</dd>
        </div>
        <div>
          <dt className="text-[color:var(--color-muted)]">Carbon-free</dt>
          <dd className="mt-0.5 font-medium">{item.carbonFree ? 'Yes (~100% CFE)' : 'Standard'}</dd>
        </div>
        <div>
          <dt className="text-[color:var(--color-muted)]">Est. cost</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">
            {formatUsdFromCents(item.estimatedCostCents)}
          </dd>
        </div>
      </dl>

      <div className="text-sm leading-relaxed">
        <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--color-muted)]">
          Why free / sliding scale
        </p>
        <p className="mt-1 whitespace-pre-wrap">{item.reason}</p>
      </div>

      {status === 'pending' ? (
        <div className="space-y-3 border-t border-black/10 pt-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs">
              <span className="font-medium text-[color:var(--color-muted)]">Credits to grant (USD)</span>
              <input
                type="number"
                min={0}
                max={10000}
                step="1"
                value={grantDollars}
                onChange={(e) => setGrantDollars(e.target.value)}
                className="mt-1 w-full rounded border border-field-border bg-transparent px-2.5 py-1.5 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs sm:col-span-2">
              <span className="font-medium text-[color:var(--color-muted)]">Reviewer note (internal)</span>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Approved for grassroots community portrait…"
                className="mt-1 w-full rounded border border-field-border bg-transparent px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>

          {error ? (
            <p role="alert" className="rounded bg-red-50 px-3 py-2 text-xs text-red-900">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => act('approved')}
              className="rounded-md bg-green-700 px-4 py-1.5 text-sm font-medium text-white hover:opacity-95 disabled:opacity-50"
            >
              {pending ? 'Saving…' : 'Approve & sponsor'}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => act('declined')}
              className="rounded-md border border-black/15 px-4 py-1.5 text-sm font-medium hover:bg-black/5 disabled:opacity-50"
            >
              Decline
            </button>
          </div>
        </div>
      ) : note ? (
        <p className="border-t border-black/10 pt-2 text-xs text-[color:var(--color-muted)]">
          Reviewer note: {note}
        </p>
      ) : null}
    </article>
  );
}

export function WaiverReviewPanel({
  waivers,
  readOnly = false,
}: {
  waivers: WaiverItemView[];
  readOnly?: boolean;
}) {
  if (waivers.length === 0) {
    return (
      <p className="rounded-xl border border-black/10 bg-black/[0.03] p-5 text-sm text-[color:var(--color-muted)]">
        No research waiver requests yet. When a community submits a free or sliding-scale waiver on{' '}
        <code className="font-mono text-xs">/start</code>, it appears here for your review before launching.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {waivers.map((item) => (
        <WaiverRowCard key={item.id} item={item} readOnly={readOnly} />
      ))}
    </div>
  );
}
