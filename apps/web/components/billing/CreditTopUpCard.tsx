'use client';

import { useState, useTransition } from 'react';
import {
  CREDIT_TOPUP_PRESET_DOLLARS,
  MAX_STRIPE_AMOUNT_DOLLARS,
  MIN_STRIPE_AMOUNT_DOLLARS,
} from '@deep-fryer/core';
import { startCreditTopUp } from '@/lib/billing-actions';

export interface CreditTopUpCardProps {
  orgSlug: string;
  orgName: string;
  /** Optional suggested dollar amount pre-filled from a configured run estimate. */
  defaultDollars?: number;
  stripeEnabled: boolean;
}

/**
 * Prepaid research funding form (Stripe Checkout mode: 'payment').
 * Keeps internal billing math out of the public UI — shows only clean,
 * plain-language research funding.
 */
export function CreditTopUpCard({
  orgSlug,
  orgName,
  defaultDollars,
  stripeEnabled,
}: CreditTopUpCardProps) {
  const initialPreset =
    defaultDollars && (CREDIT_TOPUP_PRESET_DOLLARS as readonly number[]).includes(defaultDollars)
      ? defaultDollars
      : defaultDollars
        ? 'custom'
        : 15;
  const [selectedPreset, setSelectedPreset] = useState<number | 'custom'>(initialPreset);
  const [customAmount, setCustomAmount] = useState(String(defaultDollars ?? 15));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const effectiveAmount = selectedPreset === 'custom' ? Number(customAmount) : selectedPreset;
  const validAmount =
    Number.isFinite(effectiveAmount) &&
    effectiveAmount >= MIN_STRIPE_AMOUNT_DOLLARS &&
    effectiveAmount <= MAX_STRIPE_AMOUNT_DOLLARS;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validAmount) {
      setError(`Enter an amount between $${MIN_STRIPE_AMOUNT_DOLLARS} and $${MAX_STRIPE_AMOUNT_DOLLARS.toLocaleString('en-US')}.`);
      return;
    }
    start(async () => {
      const res = await startCreditTopUp({ orgSlug, amountDollars: effectiveAmount });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      window.location.href = res.data.url;
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <span className="block text-xs font-medium uppercase tracking-wide text-[color:var(--color-muted)]">
          Add research funds for {orgName}
        </span>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Research funding amounts">
          {CREDIT_TOPUP_PRESET_DOLLARS.map((amount) => {
            const active = selectedPreset === amount;
            return (
              <button
                key={amount}
                type="button"
                onClick={() => {
                  setSelectedPreset(amount);
                  setCustomAmount(String(amount));
                  setError(null);
                }}
                aria-pressed={active}
                className={
                  active
                    ? 'rounded-full border border-[color:var(--color-accent)] bg-[color:var(--color-accent)] px-4 py-1.5 text-sm font-medium text-white shadow-sm'
                    : 'rounded-full border border-black/15 bg-white/60 px-4 py-1.5 text-sm font-medium hover:bg-black/5'
                }
              >
                ${amount}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setSelectedPreset('custom');
              setError(null);
            }}
            aria-pressed={selectedPreset === 'custom'}
            className={
              selectedPreset === 'custom'
                ? 'rounded-full border border-[color:var(--color-accent)] bg-[color:var(--color-accent)] px-4 py-1.5 text-sm font-medium text-white shadow-sm'
                : 'rounded-full border border-black/15 bg-white/60 px-4 py-1.5 text-sm font-medium hover:bg-black/5'
            }
          >
            Custom
          </button>
        </div>
      </div>

      {selectedPreset === 'custom' ? (
        <label className="block text-sm">
          <span className="block text-xs font-medium text-[color:var(--color-muted)]">Custom amount (USD)</span>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-sm font-medium text-[color:var(--color-muted)]" aria-hidden="true">$</span>
            <input
              type="number"
              min={MIN_STRIPE_AMOUNT_DOLLARS}
              max={MAX_STRIPE_AMOUNT_DOLLARS}
              step="1"
              value={customAmount}
              onChange={(e) => setCustomAmount(e.target.value)}
              className="w-36 rounded-md border border-field-border bg-transparent px-3 py-1.5 text-sm tabular-nums"
              placeholder="15"
            />
          </div>
        </label>
      ) : null}

      {validAmount ? (
        <p className="rounded-md border border-black/10 bg-black/[0.03] px-3 py-2 text-xs text-[color:var(--color-muted)]">
          Adds <strong className="text-[color:var(--color-fg)]">${effectiveAmount.toFixed(2)}</strong> to your
          community&apos;s research balance. You are only charged for completed research runs, and unused
          funds never expire.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-900">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || !stripeEnabled || !validAmount}
          className="rounded-md bg-[color:var(--color-accent)] px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending
            ? 'Opening Stripe Checkout…'
            : validAmount
              ? `Pay $${effectiveAmount % 1 === 0 ? effectiveAmount : effectiveAmount.toFixed(2)} for your research`
              : 'Pay for your research'}
        </button>
        {!stripeEnabled ? (
          <span className="text-xs text-[color:var(--color-muted)]">
            Stripe Checkout activates once Stripe keys are set on this server.
          </span>
        ) : (
          <span className="text-xs text-[color:var(--color-muted)]">
            One-time payment via Stripe · No recurring subscription
          </span>
        )}
      </div>
    </form>
  );
}
