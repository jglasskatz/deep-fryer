/**
 * Public-good research credit pricing & billing mode helpers.
 *
 * Research is billed transparently at actual model token cost multiplied by
 * `(1 + charge)`, where `charge` defaults to `0.15` (`1.15×` — covering
 * hosting, evidence storage, and payment processing without operating as a
 * for-profit SaaS). Configure `DF_CREDIT_MARKUP` (e.g. `0.15`) to adjust the
 * charge across both the web UI and the worker debit calculation.
 */

export const DEFAULT_CREDIT_MARKUP = 0.15;
export const MAX_CREDIT_MARKUP = 5;

/** Minimum balance (in cents) required to launch a credit-funded run ($1.00). */
export const DEFAULT_MIN_CREDIT_START_CENTS = 100;

/** Whole-dollar bounds for Stripe Checkout donations and research credit top-ups. */
export const MIN_STRIPE_AMOUNT_DOLLARS = 1;
export const MAX_STRIPE_AMOUNT_DOLLARS = 10_000;

export const BILLING_MODES = ['credits', 'subscriptions'] as const;
export type BillingMode = (typeof BILLING_MODES)[number];

export type CreditEnv = Readonly<Record<string, string | undefined>>;

export function billingModeProblem(env: CreditEnv): string | null {
  const raw = env.DF_BILLING_MODE?.trim().toLowerCase() ?? '';
  if (raw === '' || (BILLING_MODES as readonly string[]).includes(raw)) return null;
  return `DF_BILLING_MODE must be one of: ${BILLING_MODES.join(', ')} (unset defaults to subscriptions)`;
}

/**
 * Deployment billing mode:
 * - `'credits'`: public-good pay-as-you-go research credits (`token cost × (1 + markup)`) + voluntary donations.
 * - `'subscriptions'`: legacy fixed-tier annual subscriptions (default when unset).
 */
export function billingModeChoice(env: CreditEnv = process.env): BillingMode {
  const raw = env.DF_BILLING_MODE?.trim().toLowerCase() ?? '';
  return raw === 'credits' ? 'credits' : 'subscriptions';
}

export function creditMarkupProblem(env: CreditEnv): string | null {
  const raw = env.DF_CREDIT_MARKUP?.trim() ?? '';
  if (raw === '') return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_CREDIT_MARKUP) {
    return `DF_CREDIT_MARKUP must be a number between 0 and ${MAX_CREDIT_MARKUP} (e.g. 0.15 for 1.15x)`;
  }
  return null;
}

/**
 * Parse the configured markup rate (`charge` in `1 + charge`).
 * Defaults to `0.15` (`1.15×`) when unset or invalid.
 */
export function creditMarkupFromEnv(env: CreditEnv = process.env): number {
  const raw = env.DF_CREDIT_MARKUP?.trim() ?? '';
  if (raw === '') return DEFAULT_CREDIT_MARKUP;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_CREDIT_MARKUP) {
    return DEFAULT_CREDIT_MARKUP;
  }
  return parsed;
}

/** Exact multiplier applied to underlying token cost: `1 + charge` (default `1.15`). */
export function creditMultiplier(markupRate: number = DEFAULT_CREDIT_MARKUP): number {
  const safe = Number.isFinite(markupRate) && markupRate >= 0 ? markupRate : DEFAULT_CREDIT_MARKUP;
  return 1 + safe;
}

/**
 * Convert raw model token cost (USD) into integer cents to debit from an
 * organization's research credit balance at `rawCostUsd * (1 + markupRate)`.
 * Any positive spend rounds up to at least 1 cent so small sessions are never
 * silently uncounted.
 */
export function computeCreditChargeCents(
  rawCostUsd: number,
  markupRate: number = DEFAULT_CREDIT_MARKUP,
): number {
  if (!Number.isFinite(rawCostUsd) || rawCostUsd <= 0) return 0;
  const multiplier = creditMultiplier(markupRate);
  // Avoid floating-point overshoot on exact cent boundaries (e.g. 1.00 * 1.15 * 100 = 114.99999999999999)
  const rawCents = Math.round(rawCostUsd * multiplier * 100_000) / 1_000;
  return Math.max(1, Math.ceil(rawCents));
}

export interface CreditChargeBreakdown {
  rawCostUsd: number;
  markupRate: number;
  multiplier: number;
  infrastructureFeeUsd: number;
  totalChargedUsd: number;
  totalChargedCents: number;
}

export function computeCreditBreakdown(
  rawCostUsd: number,
  markupRate: number = DEFAULT_CREDIT_MARKUP,
): CreditChargeBreakdown {
  const safeRaw = Number.isFinite(rawCostUsd) && rawCostUsd > 0 ? rawCostUsd : 0;
  const safeMarkup = Number.isFinite(markupRate) && markupRate >= 0 ? markupRate : DEFAULT_CREDIT_MARKUP;
  const multiplier = 1 + safeMarkup;
  const totalChargedCents = computeCreditChargeCents(safeRaw, safeMarkup);
  const totalChargedUsd = totalChargedCents / 100;
  const infrastructureFeeUsd = Math.max(0, Math.round((totalChargedUsd - safeRaw) * 10_000) / 10_000);
  return {
    rawCostUsd: safeRaw,
    markupRate: safeMarkup,
    multiplier,
    infrastructureFeeUsd,
    totalChargedUsd,
    totalChargedCents,
  };
}

/**
 * Maximum raw model-provider spend (USD) allowed before a credit-funded run
 * would exhaust `balanceCents` after applying `(1 + markupRate)`.
 */
export function maxRawSpendUsdForBalance(
  balanceCents: number,
  markupRate: number = DEFAULT_CREDIT_MARKUP,
): number {
  if (!Number.isFinite(balanceCents) || balanceCents <= 0) return 0;
  return (balanceCents / 100) / creditMultiplier(markupRate);
}

/** Format signed or unsigned integer cents as USD (e.g. `1500` -> `$15.00`, `-171` -> `-$1.71`). */
export function formatUsdFromCents(cents: number): string {
  const negative = cents < 0;
  const absDollars = Math.abs(cents) / 100;
  const formatted = absDollars.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return negative ? `-${formatted}` : formatted;
}

/** Format markup as a clean human percentage (e.g. `0.15` -> `15%`, `0.125` -> `12.5%`). */
export function formatMarkupPercent(markupRate: number): string {
  const pct = Math.round(markupRate * 1000) / 10;
  return `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

/**
 * Measured / typical raw model token costs for transparency on the public
 * "Pay for research" page. Final charges are always derived from actual
 * recorded token usage (`raw_token_cost × (1 + markup)`), never flat tiers.
 */
export interface ResearchEstimateTier {
  id: string;
  label: string;
  models: string;
  scope: string;
  typicalRawUsd: number;
  lowRawUsd: number;
  highRawUsd: number;
}

export const PUBLIC_RESEARCH_ESTIMATES: readonly ResearchEstimateTier[] = [
  {
    id: 'single-dimension',
    label: 'One dimension refresh (Carbon-Free)',
    models: 'Carbon-Free Research (gemini-4-hydrogen + gemini-4-neon)',
    scope: '1 dimension + evidence capture & independent verification',
    lowRawUsd: 0.87,
    typicalRawUsd: 1.74,
    highRawUsd: 2.61,
  },
  {
    id: 'full-portrait-carbon-free',
    label: 'Full 21-dimension portrait (Carbon-Free · Recommended)',
    models: 'Carbon-Free Research (~100% renewable energy regions)',
    scope: 'Region overview + all 21 social & ecological dimensions',
    lowRawUsd: 18,
    typicalRawUsd: 26.08,
    highRawUsd: 39.13,
  },
  {
    id: 'full-portrait-balanced',
    label: 'Full 21-dimension portrait (Balanced / Deep Recall)',
    models: 'GPT-6.2 Sol / Astra + Luna / Terra verifier',
    scope: 'Alternative fast or highest-recall synthesis across all 21 dimensions',
    lowRawUsd: 22,
    typicalRawUsd: 31.4,
    highRawUsd: 64,
  },
];

export const DONATION_PRESET_DOLLARS = [10, 25, 50, 100] as const;
export const CREDIT_TOPUP_PRESET_DOLLARS = [5, 15, 30, 50] as const;

/**
 * Operator policy for carbon-free research routing:
 * - `'optional'`: show all configured models with Carbon-Free Research selected first (default).
 * - `'carbon_free_only'`: enforce Carbon-Free Research as the only option.
 */
export const CARBON_ROUTING_POLICIES = ['optional', 'carbon_free_only'] as const;
export type CarbonRoutingPolicy = (typeof CARBON_ROUTING_POLICIES)[number];

export function carbonRoutingPolicyFromEnv(env: CreditEnv = process.env): CarbonRoutingPolicy {
  const raw = env.DF_CARBON_ROUTING_POLICY?.trim().toLowerCase() ?? '';
  return raw === 'carbon_free_only' ? 'carbon_free_only' : 'optional';
}

export interface ResearchModelOption {
  id: string;
  label: string;
  badge: string;
  recommended?: boolean;
  provider: 'openai' | 'google' | 'anthropic';
  researchModel: string;
  verifierModel: string;
  carbonFreeCapable: boolean;
  carbonRegionLabel: string;
  /** Typical raw model token cost per dimension (USD) before operator markup. */
  rawUsdPerDimension: number;
  /** Typical raw model token cost for Phase-0 region context (USD). */
  rawUsdRegionContext: number;
  /** Empirical metrics from live benchmark runs shown to help users choose. */
  metrics: {
    sourceLeaks: string;
    accuracyNote: string;
    speedNote: string;
  };
}

export const RESEARCH_MODEL_OPTIONS: readonly ResearchModelOption[] = [
  {
    id: 'carbon-free-gemini',
    label: 'Carbon-Free Research',
    badge: 'Recommended · ~100% Carbon-Free Energy',
    recommended: true,
    provider: 'google',
    researchModel: 'gemini-4-hydrogen',
    verifierModel: 'gemini-4-neon',
    carbonFreeCapable: true,
    carbonRegionLabel: 'Montréal (northamerica-northeast1, ~100% CFE)',
    rawUsdPerDimension: 1.23,
    rawUsdRegionContext: 0.25,
    metrics: {
      sourceLeaks: '0 source leaks (verified archive pipeline)',
      accuracyNote: 'Low-carbon Vertex / Gemini routing in ~100% renewable regions',
      speedNote: 'Batch-friendly (~3–6 min / dimension)',
    },
  },
  {
    id: 'balanced-sol',
    label: 'Balanced Civic Research',
    badge: 'Fastest',
    provider: 'openai',
    researchModel: 'gpt-6.2-sol',
    verifierModel: 'gpt-6-luna',
    carbonFreeCapable: false,
    carbonRegionLabel: 'Standard API routing',
    rawUsdPerDimension: 1.48,
    rawUsdRegionContext: 0.32,
    metrics: {
      sourceLeaks: '0 source leaks',
      accuracyNote: 'Exact agency match (+0.0% error on CARB benchmark)',
      speedNote: 'Fast (~2–4 min / dimension)',
    },
  },
  {
    id: 'frontier-astra',
    label: 'Deep Recall Research',
    badge: 'Highest recall',
    provider: 'openai',
    researchModel: 'gpt-6.2-astra',
    verifierModel: 'gpt-6.1-terra',
    carbonFreeCapable: false,
    carbonRegionLabel: 'Standard API routing',
    rawUsdPerDimension: 3.02,
    rawUsdRegionContext: 0.55,
    metrics: {
      sourceLeaks: '0 source leaks',
      accuracyNote: '3/4 exact-unit match · 7.75% mean error on golden benchmark',
      speedNote: 'Thorough (~4–7 min / dimension)',
    },
  },
];

export function researchModelOptionById(id: string | null | undefined): ResearchModelOption {
  return RESEARCH_MODEL_OPTIONS.find((m) => m.id === id) ?? RESEARCH_MODEL_OPTIONS[0]!;
}

/**
 * Operator-controlled research & billing settings (stored in DB `deployment_settings`
 * with env-var fallbacks so operators can tune pricing & carbon policy from Admin).
 */
export interface OperatorResearchConfig {
  /** Markup charge added on top of token cost (`1 + charge`, default 0.15 -> 1.15x). */
  creditMarkup: number;
  /** Whether carbon-free routing is an option or the only allowed mode. */
  carbonRoutingPolicy: CarbonRoutingPolicy;
  /** Model option IDs offered to users in the configurator. */
  enabledModelIds: string[];
  /** Default selected model option ID. */
  defaultModelId: string;
  /** Whether to show empirical benchmark metrics next to model options. */
  showBenchmarkMetrics: boolean;
}

export function defaultOperatorResearchConfig(env: CreditEnv = process.env): OperatorResearchConfig {
  const carbonRoutingPolicy = carbonRoutingPolicyFromEnv(env);
  const enabledModelIds =
    carbonRoutingPolicy === 'carbon_free_only'
      ? RESEARCH_MODEL_OPTIONS.filter((m) => m.carbonFreeCapable).map((m) => m.id)
      : RESEARCH_MODEL_OPTIONS.map((m) => m.id);
  return {
    creditMarkup: creditMarkupFromEnv(env),
    carbonRoutingPolicy,
    enabledModelIds,
    defaultModelId: enabledModelIds[0] ?? 'carbon-free-gemini',
    showBenchmarkMetrics: true,
  };
}

export interface ConfiguredRunEstimate {
  dimensionCount: number;
  modelOption: ResearchModelOption;
  carbonFree: boolean;
  /** Raw provider cost estimate (internal/admin reference). */
  estimatedRawUsd: number;
  /** User-facing estimated total (includes 1 + creditMarkup). */
  estimatedTotalCents: number;
  estimatedTotalUsd: number;
  lowUsd: number;
  highUsd: number;
}

/**
 * Compute user-facing payment estimate for a configured research run.
 * Incorporates the operator's `(1 + creditMarkup)` multiplier automatically
 * so public pages display one clean, honest estimate.
 */
export function estimateConfiguredRun(input: {
  dimensionCount: number;
  modelOptionId?: string | null;
  carbonFree?: boolean;
  markupRate?: number;
}): ConfiguredRunEstimate {
  const count = Math.max(1, Math.min(40, Math.round(input.dimensionCount)));
  const modelOption = researchModelOptionById(input.modelOptionId);
  const markup = input.markupRate ?? DEFAULT_CREDIT_MARKUP;
  const rawUsd = modelOption.rawUsdRegionContext + count * modelOption.rawUsdPerDimension;
  const exactTotalCents = computeCreditChargeCents(rawUsd, markup);
  const estimatedTotalCents = Math.max(100, Math.ceil(exactTotalCents / 100) * 100);
  const totalUsd = estimatedTotalCents / 100;
  return {
    dimensionCount: count,
    modelOption,
    carbonFree: Boolean(input.carbonFree ?? modelOption.carbonFreeCapable),
    estimatedRawUsd: Math.round(rawUsd * 100) / 100,
    estimatedTotalCents,
    estimatedTotalUsd: totalUsd,
    lowUsd: Math.max(1, Math.floor(totalUsd * 0.7)),
    highUsd: Math.max(2, Math.ceil(totalUsd * 1.45)),
  };
}
