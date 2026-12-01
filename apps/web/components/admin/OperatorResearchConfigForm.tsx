'use client';

import { useState, useTransition } from 'react';
import {
  RESEARCH_MODEL_OPTIONS,
  creditMultiplier,
  formatMarkupPercent,
  type CarbonRoutingPolicy,
  type OperatorResearchConfig,
} from '@deep-fryer/core';
import { updateOperatorResearchConfig } from '@/lib/waiver-actions';

export function OperatorResearchConfigForm({
  initial,
}: {
  initial: OperatorResearchConfig;
}) {
  const [creditMarkup, setCreditMarkup] = useState(String(initial.creditMarkup));
  const [carbonPolicy, setCarbonPolicy] = useState<CarbonRoutingPolicy>(initial.carbonRoutingPolicy);
  const [enabledModels, setEnabledModels] = useState<string[]>(initial.enabledModelIds);
  const [defaultModelId, setDefaultModelId] = useState<string>(initial.defaultModelId);
  const [showMetrics, setShowMetrics] = useState<boolean>(initial.showBenchmarkMetrics);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pending, start] = useTransition();

  const parsedMarkup = Number(creditMarkup);
  const validMarkup = Number.isFinite(parsedMarkup) && parsedMarkup >= 0 && parsedMarkup <= 5;
  const multiplier = validMarkup ? creditMultiplier(parsedMarkup) : 1.15;

  const toggleModel = (id: string) => {
    setEnabledModels((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      return next.length > 0 ? next : prev;
    });
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    start(async () => {
      const res = await updateOperatorResearchConfig({
        creditMarkup: Number(creditMarkup),
        carbonRoutingPolicy: carbonPolicy,
        enabledModelIds: enabledModels,
        defaultModelId,
        showBenchmarkMetrics: showMetrics,
      });
      if (!res.ok) {
        setStatus({ kind: 'err', text: res.error });
        return;
      }
      setEnabledModels(res.data.enabledModelIds);
      setDefaultModelId(res.data.defaultModelId);
      setStatus({
        kind: 'ok',
        text: `Saved: billing multiplier ${creditMultiplier(res.data.creditMarkup).toFixed(2)}× · carbon policy "${res.data.carbonRoutingPolicy}" · ${res.data.enabledModelIds.length} model option(s).`,
      });
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6 rounded-2xl border border-black/15 bg-white/60 p-6">
      <div>
        <h2 className="text-lg font-semibold">Research billing &amp; carbon-free settings</h2>
        <p className="mt-1 text-xs text-[color:var(--color-muted)]">
          Operator-only configuration. Controls how research token costs are multiplied behind the
          scenes, whether carbon-free routing is optional or enforced, and which models appear on{' '}
          <code className="font-mono">/start</code>.
        </p>
      </div>

      {/* Billing multiplier: 1 + charge */}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="block font-medium">Research charge rate (1 + charge)</span>
          <input
            type="number"
            step="0.01"
            min="0"
            max="5"
            value={creditMarkup}
            onChange={(e) => setCreditMarkup(e.target.value)}
            className="mt-1 w-40 rounded-md border border-field-border bg-transparent px-3 py-1.5 text-sm tabular-nums"
          />
          <span className="mt-1 block text-xs text-[color:var(--color-muted)]">
            Current multiplier:{' '}
            <strong className="font-mono text-[color:var(--color-fg)]">
              token cost × {multiplier.toFixed(2)}
            </strong>{' '}
            (+{formatMarkupPercent(validMarkup ? parsedMarkup : 0.15)} for hosting &amp; processing).
            Never shown as a formula on public pages.
          </span>
        </label>

        <label className="block text-sm">
          <span className="font-medium">Carbon-free research policy</span>
          <select
            value={carbonPolicy}
            onChange={(e) => setCarbonPolicy(e.target.value as CarbonRoutingPolicy)}
            className="mt-1 w-full rounded-md border border-field-border bg-transparent px-3 py-2 text-sm"
          >
            <option value="optional">Optional toggle (defaults ON, users may choose other models)</option>
            <option value="carbon_free_only">Carbon-free only (enforced as the only option)</option>
          </select>
          <span className="mt-1 block text-xs text-[color:var(--color-muted)]">
            When set to carbon-free only, users are routed exclusively to ~100% CFE regions.
          </span>
        </label>
      </div>

      {/* Enabled models */}
      <div>
        <span className="block text-sm font-medium">Available research models</span>
        <div className="mt-2 space-y-2">
          {RESEARCH_MODEL_OPTIONS.map((model) => {
            const disabledByCarbonOnly = carbonPolicy === 'carbon_free_only' && !model.carbonFreeCapable;
            const checked = !disabledByCarbonOnly && enabledModels.includes(model.id);
            return (
              <label
                key={model.id}
                className={`flex items-start gap-2.5 rounded-lg border border-black/10 bg-black/[0.03] p-3 text-sm ${
                  disabledByCarbonOnly ? 'opacity-50' : 'cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabledByCarbonOnly}
                  onChange={() => toggleModel(model.id)}
                  className="mt-0.5 h-4 w-4 rounded border border-field-border"
                />
                <span>
                  <span className="font-medium">{model.label}</span>{' '}
                  <span className="font-mono text-xs text-[color:var(--color-muted)]">
                    ({model.researchModel} / {model.verifierModel})
                  </span>
                  <span className="block text-xs text-[color:var(--color-muted)]">
                    Raw ~${model.rawUsdPerDimension.toFixed(2)}/dim → user estimate ~$
                    {(model.rawUsdPerDimension * multiplier).toFixed(2)}/dim · {model.carbonRegionLabel}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="font-medium">Default model option</span>
          <select
            value={defaultModelId}
            onChange={(e) => setDefaultModelId(e.target.value)}
            className="mt-1 w-full rounded-md border border-field-border bg-transparent px-3 py-2 text-sm"
          >
            {RESEARCH_MODEL_OPTIONS.filter((m) =>
              carbonPolicy === 'carbon_free_only' ? m.carbonFreeCapable : enabledModels.includes(m.id),
            ).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex cursor-pointer items-center gap-2.5 self-end pb-2 text-sm">
          <input
            type="checkbox"
            checked={showMetrics}
            onChange={(e) => setShowMetrics(e.target.checked)}
            className="h-4 w-4 rounded border border-field-border"
          />
          <span>Show empirical research metrics on model cards</span>
        </label>
      </div>

      {status ? (
        <p
          role={status.kind === 'err' ? 'alert' : 'status'}
          className={`rounded-md px-3 py-2 text-xs ${
            status.kind === 'err' ? 'bg-red-50 text-red-900' : 'bg-green-50 text-green-900'
          }`}
        >
          {status.text}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-[color:var(--color-accent)] px-5 py-2 text-sm font-medium text-white shadow-sm hover:opacity-90 disabled:opacity-50"
      >
        {pending ? 'Saving settings…' : 'Save operator settings'}
      </button>
    </form>
  );
}
