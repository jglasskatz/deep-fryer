'use client';

import { useState, useTransition } from 'react';
import { reviewHostedRepoSubmissionAction } from '@/lib/waiver-actions';

export interface HostedRepoSubmissionView {
  id: string;
  placeName: string;
  region: string | null;
  repoUrl: string;
  contactName: string | null;
  contactEmail: string;
  notes: string | null;
  status: 'pending' | 'approved' | 'declined';
  reviewNote: string | null;
  createdAt: string;
}

function HostedRepoCard({
  item,
  readOnly,
}: {
  item: HostedRepoSubmissionView;
  readOnly?: boolean;
}) {
  const [status, setStatus] = useState<'pending' | 'approved' | 'declined'>(item.status);
  const [note, setNote] = useState(item.reviewNote ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const act = (decision: 'approved' | 'declined') => {
    setError(null);
    if (readOnly) {
      setStatus(decision);
      return;
    }
    start(async () => {
      const res = await reviewHostedRepoSubmissionAction({
        id: item.id,
        decision,
        reviewNote: note.trim() || undefined,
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
            {item.region ? (
              <span className="font-normal text-[color:var(--color-muted)]"> · {item.region}</span>
            ) : null}
          </h3>
          <p className="mt-0.5 text-xs text-[color:var(--color-muted)]">
            Submitted {item.createdAt.slice(0, 10)} by{' '}
            {item.contactName ? `${item.contactName} · ` : ''}
            <a className="underline" href={`mailto:${item.contactEmail}`}>
              {item.contactEmail}
            </a>
          </p>
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${badgeClass}`}>
          {status === 'approved' ? 'Hosted' : status}
        </span>
      </div>

      <div className="rounded-lg border border-black/10 bg-black/[0.03] px-3 py-2 text-xs">
        <span className="text-[color:var(--color-muted)]">GitHub repository: </span>
        <a
          href={item.repoUrl}
          target="_blank"
          rel="noreferrer"
          className="font-mono font-medium underline"
        >
          {item.repoUrl} ↗
        </a>
      </div>

      {item.notes ? (
        <p className="text-sm leading-relaxed text-[color:var(--color-muted)] whitespace-pre-wrap">
          {item.notes}
        </p>
      ) : null}

      {status === 'pending' ? (
        <div className="space-y-3 border-t border-black/10 pt-3">
          <label className="block text-xs">
            <span className="font-medium text-[color:var(--color-muted)]">Reviewer note</span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Imported and live at /bellingham…"
              className="mt-1 w-full rounded border border-field-border bg-transparent px-2.5 py-1.5 text-sm"
            />
          </label>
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
              {pending ? 'Saving…' : 'Mark as hosted'}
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

export function HostedRepoReviewPanel({
  submissions,
  readOnly = false,
}: {
  submissions: HostedRepoSubmissionView[];
  readOnly?: boolean;
}) {
  if (submissions.length === 0) {
    return (
      <p className="rounded-xl border border-black/10 bg-black/[0.03] p-5 text-sm text-[color:var(--color-muted)]">
        No GitHub doughnut hosting requests yet. When someone builds a portrait in a fork of{' '}
        <code className="font-mono text-xs">doughnut-santa-cruz</code> and submits their link on{' '}
        <code className="font-mono text-xs">/start</code>, it appears here for review.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {submissions.map((item) => (
        <HostedRepoCard key={item.id} item={item} readOnly={readOnly} />
      ))}
    </div>
  );
}
