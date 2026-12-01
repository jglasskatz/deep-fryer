'use client';

import { useState, useTransition } from 'react';
import { staffGrantCredits } from '@/lib/billing-actions';

export function StaffCreditGrantForm({ orgSlug }: { orgSlug: string }) {
  const [amount, setAmount] = useState('25');
  const [note, setNote] = useState('Community partner grant');
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pending, start] = useTransition();

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    start(async () => {
      const res = await staffGrantCredits({
        orgSlug,
        amountDollars: Number(amount),
        note,
      });
      if (!res.ok) {
        setStatus({ kind: 'err', text: res.error });
        return;
      }
      setStatus({ kind: 'ok', text: `Granted $${Number(amount).toFixed(2)} in research credits.` });
    });
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3 text-sm">
      <label className="block">
        <span className="block text-xs text-[color:var(--color-muted)]">Amount (USD)</span>
        <input
          type="number"
          min={1}
          max={10000}
          step="1"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="mt-1 w-28 rounded border border-field-border bg-transparent px-2.5 py-1.5 tabular-nums"
        />
      </label>
      <label className="min-w-[200px] flex-1">
        <span className="block text-xs text-[color:var(--color-muted)]">Note</span>
        <input
          type="text"
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="mt-1 w-full rounded border border-field-border bg-transparent px-2.5 py-1.5"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded bg-black px-4 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {pending ? 'Granting…' : 'Grant credits'}
      </button>
      {status ? (
        <p
          role={status.kind === 'err' ? 'alert' : 'status'}
          className={`w-full text-xs ${status.kind === 'err' ? 'text-red-800' : 'text-green-900'}`}
        >
          {status.text}
        </p>
      ) : null}
    </form>
  );
}
