import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CREDIT_MARKUP,
  billingModeChoice,
  billingModeProblem,
  computeCreditBreakdown,
  computeCreditChargeCents,
  creditMarkupFromEnv,
  creditMarkupProblem,
  creditMultiplier,
  defaultOperatorResearchConfig,
  carbonRoutingPolicyFromEnv,
  estimateConfiguredRun,
  formatMarkupPercent,
  formatUsdFromCents,
  maxRawSpendUsdForBalance,
} from './credits.js';

describe('credit pricing math (1 + charge)', () => {
  it('defaults to 0.15 markup (1.15x multiplier)', () => {
    expect(DEFAULT_CREDIT_MARKUP).toBe(0.15);
    expect(creditMarkupFromEnv({})).toBe(0.15);
    expect(creditMultiplier()).toBeCloseTo(1.15, 10);
  });

  it('parses custom DF_CREDIT_MARKUP and validates bounds', () => {
    expect(creditMarkupFromEnv({ DF_CREDIT_MARKUP: '0.2' })).toBe(0.2);
    expect(creditMarkupFromEnv({ DF_CREDIT_MARKUP: '0' })).toBe(0);
    expect(creditMarkupFromEnv({ DF_CREDIT_MARKUP: 'invalid' })).toBe(0.15);
    expect(creditMarkupProblem({ DF_CREDIT_MARKUP: '0.15' })).toBeNull();
    expect(creditMarkupProblem({ DF_CREDIT_MARKUP: '-0.1' })).toMatch(/DF_CREDIT_MARKUP/);
    expect(creditMarkupProblem({ DF_CREDIT_MARKUP: 'abc' })).toMatch(/DF_CREDIT_MARKUP/);
  });

  it('computes exact cent charges for raw token cost * (1 + charge)', () => {
    expect(computeCreditChargeCents(0, 0.15)).toBe(0);
    expect(computeCreditChargeCents(-1, 0.15)).toBe(0);
    expect(computeCreditChargeCents(1.0, 0.15)).toBe(115);
    expect(computeCreditChargeCents(1.48, 0.15)).toBe(171); // 1.48 * 1.15 = 1.702 -> 171 cents
    expect(computeCreditChargeCents(0.001, 0.15)).toBe(1); // minimum 1 cent for positive usage
    expect(computeCreditChargeCents(10, 0)).toBe(1000);
  });

  it('returns transparent cost breakdown and balance cap', () => {
    const b = computeCreditBreakdown(10, 0.15);
    expect(b.rawCostUsd).toBe(10);
    expect(b.multiplier).toBeCloseTo(1.15, 10);
    expect(b.totalChargedCents).toBe(1150);
    expect(b.totalChargedUsd).toBe(11.5);
    expect(b.infrastructureFeeUsd).toBeCloseTo(1.5, 4);

    // $11.50 balance at 1.15x allows up to $10.00 raw provider spend
    expect(maxRawSpendUsdForBalance(1150, 0.15)).toBeCloseTo(10, 6);
    expect(maxRawSpendUsdForBalance(0, 0.15)).toBe(0);
  });

  it('formats cents and percentages cleanly', () => {
    expect(formatUsdFromCents(1500)).toBe('$15.00');
    expect(formatUsdFromCents(-171)).toBe('-$1.71');
    expect(formatMarkupPercent(0.15)).toBe('15%');
    expect(formatMarkupPercent(0.125)).toBe('12.5%');
  });

  it('parses and validates DF_BILLING_MODE', () => {
    expect(billingModeChoice({})).toBe('subscriptions');
    expect(billingModeChoice({ DF_BILLING_MODE: 'credits' })).toBe('credits');
    expect(billingModeProblem({ DF_BILLING_MODE: 'credits' })).toBeNull();
    expect(billingModeProblem({ DF_BILLING_MODE: 'bogus' })).toMatch(/DF_BILLING_MODE/);
  });

  it('shows all models with Carbon-Free Research first by default and rounds full 21-dim Carbon-Free estimate up to $30', () => {
    expect(carbonRoutingPolicyFromEnv({})).toBe('optional');
    expect(carbonRoutingPolicyFromEnv({ DF_CARBON_ROUTING_POLICY: 'carbon_free_only' })).toBe('carbon_free_only');
    const cfg = defaultOperatorResearchConfig({});
    expect(cfg.carbonRoutingPolicy).toBe('optional');
    expect(cfg.enabledModelIds).toEqual(['carbon-free-gemini', 'balanced-sol', 'frontier-astra']);
    expect(cfg.defaultModelId).toBe('carbon-free-gemini');

    const est = estimateConfiguredRun({
      dimensionCount: 21,
      modelOptionId: 'carbon-free-gemini',
      markupRate: 0.15,
    });
    expect(est.estimatedTotalCents).toBe(3000);
    expect(est.estimatedTotalUsd).toBe(30);
  });
});
