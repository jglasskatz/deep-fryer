'use client';

import { useState, useTransition } from 'react';
import { DONATION_PRESET_DOLLARS, MAX_STRIPE_AMOUNT_DOLLARS, MIN_STRIPE_AMOUNT_DOLLARS } from '@deep-fryer/core';
import { startDonation } from '@/lib/billing-actions';

export interface DonateCardProps {
  stripeEnabled: boolean;
  returnPath?: string;
  compact?: boolean;
}

/**
 * Voluntary public-good donation form using Stripe Checkout (mode: 'payment',
 * submit_type: 'donate'). Works for signed-out visitors as well as signed-in
 * community members.
 */
export function DonateCard({ stripeEnabled, returnPath = '/pay', compact = false }: DonateCardProps) {
  const [selectedPreset, setSelectedPreset] = useState<number | 'custom'>(25);
  const [customAmount, setCustomAmount] = useState('25');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const effectiveAmount =
    selectedPreset === 'custom' ? Number(customAmount) : selectedPreset;
  const validAmount =
    Number.isFinite(effectiveAmount) &&
    effectiveAmount >= MIN_STRIPE_AMOUNT_DOLLARS &&
    effectiveAmount <= MAX_STRIPE_AMOUNT_DOLLARS;

  const formattedCta = validAmount
    ? `$${effectiveAmount % 1 === 0 ? effectiveAmount.toLocaleString('en-US') : effectiveAmount.toFixed(2)}`
    : '';

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validAmount) {
      setError(`Enter an amount between $${MIN_STRIPE_AMOUNT_DOLLARS} and $${MAX_STRIPE_AMOUNT_DOLLARS.toLocaleString('en-US')}.`);
      return;
    }
    start(async () => {
      const res = await startDonation({
        amountDollars: effectiveAmount,
        message: message.trim() || undefined,
        returnPath,
      });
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
          Choose an amount (USD)
        </span>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Donation preset amounts">
          {DONATION_PRESET_DOLLARS.map((amount) => {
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
                    ? 'rounded-full border border-green-700 bg-green-700 px-4 py-1.5 text-sm font-medium text-white shadow-sm'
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
                ? 'rounded-full border border-green-700 bg-green-700 px-4 py-1.5 text-sm font-medium text-white shadow-sm'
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
              placeholder="25"
            />
          </div>
        </label>
      ) : null}

      {!compact ? (
        <label className="block text-sm">
          <span className="block text-xs font-medium text-[color:var(--color-muted)]">
            Optional note (e.g. a town or community you care about)
          </span>
          <input
            type="text"
            maxLength={240}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Keep open civic data accessible…"
            className="mt-1 w-full rounded-md border border-field-border bg-transparent px-3 py-1.5 text-sm"
          />
        </label>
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
          className="rounded-md bg-green-700 px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending
            ? 'Opening Stripe Checkout…'
            : formattedCta
              ? `Donate ${formattedCta}`
              : 'Donate'}
        </button>
        {!stripeEnabled ? (
          <span className="text-xs text-[color:var(--color-muted)]">
            Stripe Checkout activates automatically once Stripe keys are configured on this server.
          </span>
        ) : (
          <span className="text-xs text-[color:var(--color-muted)]">
            One-time contribution via Stripe · No account required
          </span>
        )}
      </div>
    </form>
  );
}
