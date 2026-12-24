import React from 'react';
import { reviewLabelRows } from '@deep-fryer/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadedReviewLabel, ResearchRun } from '@deep-fryer/db';
import { evaluateRuns, type EvaluationQuery } from './research-evaluation';
import EvaluationPage from '@/app/[tenant]/admin/research/evaluation/page';

vi.stubGlobal('React', React);
const mocks = vi.hoisted(() => ({
  requireAdminPage: vi.fn(), tenantRuns: vi.fn(), tenantReviewLabels: vi.fn(), loadTenantReviewLabels: vi.fn(),
}));
vi.mock('@/lib/admin-guard', () => ({ requireAdminPage: mocks.requireAdminPage }));
vi.mock('@/lib/admin-data', () => ({ tenantRuns: mocks.tenantRuns, tenantReviewLabels: mocks.tenantReviewLabels }));
vi.mock('@/lib/db', () => ({ userDb: (read: (db: string) => unknown) => read('member-db') }));
vi.mock('@deep-fryer/db', () => ({ loadTenantReviewLabels: mocks.loadTenantReviewLabels }));
vi.mock('@/lib/page-meta', () => ({ adminPageMetadata: vi.fn() }));
vi.mock('@/components/site-header/SiteHeader', () => ({ SiteHeader: () => null }));

const date = new Date('2026-12-01');
const runs = ['before', 'after'].map((id, i) => ({
  id, status: 'complete', tenantId: 'city', createdAt: new Date(date.getTime() + i),
  plan: { strategy: 'standard', strategy_version: 1 },
} as ResearchRun));

function label(runId: string, indicatorSlug: string, over: Partial<LoadedReviewLabel> = {}): LoadedReviewLabel {
  const id = runId + indicatorSlug;
  return {
    id, tenantId: 'city', runId, indicatorSlug, findingId: id, dimensionId: 'D', dimensionSlug: 'housing',
    createdAt: date, decision: 'approve', cause: 'correct_as_cited', note: 'secret-note', reviewerId: 'secret-staff',
    models: null, strategy: null, strategyVersion: null, provider: 'anthropic',
    findingPayload: {
      kind: 'indicator', indicator_slug: indicatorSlug, unit: '%', geographic_scale: 'city', notes: 'private-details',
    } as LoadedReviewLabel['findingPayload'],
    findingVerification: { content_supported: 'pass', schema_ok: true, url_ok: true, recency_ok: true, scale_ok: true },
    ...over,
  };
}
const sample = [
  label('before', 'rent', { decision: 'edit', cause: 'wrong_measure' }),
  label('after', 'rent'),
  label('before', 'cost'),
  label('after', 'cost', { decision: 'reject', cause: 'wrong_year' }),
  label('before', 'food', { dimensionSlug: 'food', dimensionId: 'F' }),
  label('after', 'food', { dimensionSlug: 'food', dimensionId: 'F', decision: 're_research', cause: 'wrong_year', findingVerification: null }),
  label('after', 'new'),
];
const compare = (labels = sample, query: EvaluationQuery = {}) => evaluateRuns('city', runs, labels, query);

describe('paired review decisions', () => {
  it('compares the same reviewed indicators and computes verifier misses only among passes', () => {
    const result = compare();
    expect(result.baseline?.id).toBe('before');
    expect(result.candidate?.id).toBe('after');
    expect(result.baselineStats).toEqual({ total: 3, approved: 2, corrections: 1, passed: 3, missed: 1 });
    expect(result.candidateStats).toEqual({ total: 3, approved: 1, corrections: 2, passed: 2, missed: 1 });
    expect(result).toMatchObject({ newlyApproved: 1, newlyCorrected: 2, baselineSample: 3, candidateSample: 4 });
    expect(result.causes[0]).toMatchObject({ id: 'wrong_year', baseline: 0, candidate: 2 });
    expect(result.rows.at(-1)?.outcome).toBe('Unmatched');
    expect(JSON.stringify(result)).not.toMatch(/secret-staff|secret-note|private-details/);
    expect(compare(sample, { baseline: 'after', candidate: 'before' })).toMatchObject({ newlyApproved: 2, newlyCorrected: 1 });
  });

  it.each(['edit', 're_research', 'reject'] as const)('withholds grouped %s decisions even after filtering', decision => {
    const batch = reviewLabelRows({
      tenantId: 'city', dimensionId: 'D', reviewerId: 'secret-staff',
      run: { id: 'before', plan: runs[0]!.plan, execution: null },
      findingIds: ['before-rent', 'before-cost'], decision, cause: 'wrong_year',
    });
    const rows = ['rent', 'cost'].flatMap((slug, i) => [
      label('before', slug, batch[i]!), label('after', slug),
    ]);
    const result = compare(rows, { cause: 'wrong_year' });
    expect(result.rows.map(r => r.outcome)).toEqual(['Group decision', 'Group decision']);
    expect(result).toMatchObject({ newlyApproved: 0, newlyCorrected: 0, baselineStats: { total: 0, missed: 0 } });
    const revised = label('before', 'cost', { findingId: 'before-cost', createdAt: new Date(+date + 100) });
    expect(compare([...rows, revised]).baselineStats.total).toBe(1);
    expect(compare([...rows, revised]).newlyApproved).toBe(0);
  });

  it('keeps both sides of the pair when filtering by either correction or dimension', () => {
    expect(compare(sample, { cause: 'wrong_measure' })).toMatchObject({ newlyApproved: 1, newlyCorrected: 0 });
    expect(compare(sample, { dimension: 'food', cause: 'wrong_year' }).candidateStats).toMatchObject({ total: 1, passed: 0, missed: 0 });
    expect(compare(sample, { dimension: 'food', cause: 'wrong_measure' }).rows).toEqual([]);
  });

  it('takes the latest label per finding even when unordered and excludes ambiguous duplicates', () => {
    const latest = label('after', 'rent', { id: 'latest', createdAt: new Date(date.getTime() + 1), decision: 'reject', cause: 'wrong_year' });
    const duplicate = label('after', 'cost', { findingId: 'duplicate' });
    const result = compare([latest, ...sample, duplicate]);
    expect(result).toMatchObject({ superseded: 1, excluded: 2, newlyApproved: 0, newlyCorrected: 1 });
    expect(result.rows.find(row => row.indicator === 'rent')?.outcome).toBe('Both corrected');
    expect(result.rows.find(row => row.indicator === 'cost')?.outcome).toBe('Unmatched');
  });

  it('rejects cross-tenant, gap, proxy, missing and differently scoped findings', () => {
    const rows = ['rent', 'cost', 'food', 'area', 'unit', 'scope'].map(slug => label('before', slug));
    const payload = (kind: string, indicator_slug: string, unit = '%', geographic_scale = 'city') =>
      ({ kind, indicator_slug, unit, geographic_scale } as LoadedReviewLabel['findingPayload']);
    const result = compare([
      ...rows, label('after', 'rent', { tenantId: 'elsewhere' }),
      label('after', 'cost', { findingPayload: payload('gap', 'cost') }),
      label('after', 'food', { findingPayload: payload('proxy', 'food') }),
      label('after', 'area', { findingId: null }),
      label('after', 'unit', { findingPayload: payload('indicator', 'unit', 'people') }),
      label('after', 'scope', { findingPayload: payload('indicator', 'scope', '%', 'county') }),
    ]);
    expect(result).toMatchObject({ excluded: 3, newlyApproved: 0, candidateStats: { total: 0 } });
    expect(result.rows.filter(r => r.outcome === 'Scope changed')).toHaveLength(2);
    expect(result.rows.filter(r => r.outcome === 'Unmatched')).toHaveLength(4);
  });

  it('excludes schema failures and raw malformed model fields without breaking other pairs', () => {
    const malformed = (name: string, data: object) => label('after', name, {
      findingPayload: { ...label('after', name).findingPayload, ...data } as LoadedReviewLabel['findingPayload'],
    });
    const rows = [
      malformed('raw-unit', { unit: 4 }), malformed('raw-scale', { geographic_scale: { city: true } }),
      malformed('unknown-scale', { geographic_scale: 'unverified' }),
      label('after', 'bad-schema', { findingVerification: { ...label('after', 'bad-schema').findingVerification!, schema_ok: false } }),
    ];
    const model = compare([...sample, ...rows]);
    expect(model.excluded).toBe(4);
    expect(model.rows).toEqual(compare().rows);
  });

  it('withholds results for identical, unlabelled and incomplete samples', () => {
    expect(compare(sample, { baseline: 'before', candidate: 'before' }).rows).toHaveLength(0);
    expect(compare(sample.filter(row => row.runId === 'after')).candidateStats.total).toBe(0);
    expect(evaluateRuns('city', runs, sample, {}, true).rows).toHaveLength(0);
    const result = evaluateRuns('city', [
      ...runs, { ...runs[0]!, tenantId: 'another', id: 'other' }, { ...runs[0]!, status: 'running', id: 'active' },
    ], sample, { baseline: 'other' });
    expect(result.choices.map(r => r.id)).toEqual(['after', 'before']);
    expect(result).toMatchObject({ stale: true, rows: [] });
    expect(compare(sample, { dimension: 'obsolete' })).toMatchObject({ stale: true, rows: [] });
  });
});

describe('staff research evaluation page', () => {
  const page = async (query: EvaluationQuery = {}) => renderToStaticMarkup(await EvaluationPage({
    params: Promise.resolve({ tenant: 'town' }), searchParams: Promise.resolve(query),
  }));
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAdminPage.mockResolvedValue({ tenant: { id: 'city', name: 'City' } });
    mocks.tenantRuns.mockResolvedValue(runs);
    mocks.tenantReviewLabels.mockResolvedValue(sample);
  });

  it('requires an editor before loading data', async () => {
    mocks.requireAdminPage.mockRejectedValueOnce(new Error('forbidden'));
    await expect(page()).rejects.toThrow('forbidden');
    expect(mocks.requireAdminPage).toHaveBeenCalledWith('town', 'editor', '/town/admin/research/evaluation');
    expect(mocks.tenantRuns).not.toHaveBeenCalled();
    expect(mocks.tenantReviewLabels).not.toHaveBeenCalled();
  });

  it('renders selected causes, counts and review links without disclosing reviewer information', async () => {
    const html = await page({ dimension: 'housing', cause: 'wrong_year' });
    expect(html).toContain('Staff changes after a verifier pass');
    expect(html).toContain('100% (1/1)');
    expect(html).toContain('Wrong year');
    expect(html).toContain('/town/admin/review?run=after#review-D');
    expect(html).not.toMatch(/secret-staff|secret-note|private-details|review-F/);
  });

  it('distinguishes empty runs, failed runs, and insufficient overlap', async () => {
    mocks.tenantRuns.mockResolvedValueOnce([]);
    expect(await page()).toContain('Two finished runs');
    mocks.tenantRuns.mockResolvedValueOnce([{ ...runs[0], status: 'failed' }, runs[1]]);
    mocks.tenantReviewLabels.mockResolvedValueOnce([]);
    const html = await page();
    expect(html).toContain('A selected run failed');
    expect(html).toContain('No matched indicators');
    expect(html).not.toContain('0%');
    expect(await page({ baseline: 'after' })).toContain('Choose two different runs');
  });

  it('reloads capped tenant results under the same member, then suppresses a still-capped comparison', async () => {
    mocks.tenantReviewLabels.mockResolvedValue(Array(1000).fill(sample[0]));
    mocks.loadTenantReviewLabels.mockResolvedValueOnce(sample).mockResolvedValueOnce(Array(5000).fill(sample[0]));
    expect(await page()).toContain('50% (1/2)');
    expect(mocks.loadTenantReviewLabels).toHaveBeenCalledWith('member-db', 'city', { runIds: ['before', 'after'], limit: 5000 });
    const capped = await page();
    expect(capped).toContain('5,000 decision limit');
    expect(capped).not.toContain('Matched indicators');
  });
});
