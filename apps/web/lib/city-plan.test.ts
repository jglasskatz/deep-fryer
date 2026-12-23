import { describe, expect, it } from 'vitest';
import { councilItems, evidenceKey, hasGap, needsAttention, overdue, planEvidence } from './city-plan';
import type { CityAction } from './city-plan-types';
import type { ProgressRow } from './progress';

const row: ProgressRow = {
  indicatorKey: 'burden', indicator: 'Cost burden', dimensionSlug: 'housing', dimensionName: 'Housing',
  ring: 'social', displayOrder: 1, unit: '% of renters', source: 'City survey', sourceUrl: 'https://example.org/table',
  geographicScale: 'city', rationale: null, thresholdRef: null, current: { year: 2023, value: 32.15 },
  target: 30, targetYear: 2030, direction: 'lower_is_better', status: 'off_track', series: [], baseline: null,
  baselineIsFallback: false, changeSinceBaseline: null, expectedNow: null, requiredAnnualChange: null,
};
const gap = { dimensionSlug: 'housing', dimensionName: 'Housing', indicator: 'Vacancies', reason: 'Only county data' };
const item: CityAction = {
  id: 'internal-id', title: 'Check rents', department: 'Housing', dueDate: '2026-06-01',
  notes: 'Private staff details', dimensionSlug: 'housing', indicator: 'burden', status: 'planned', version: 1,
};

describe('city planning and council packets', () => {
  it('preserves years, units, source and target direction without losing zeros', () => {
    const [first, second] = planEvidence({ rows: [row, {
      ...row, indicatorKey: 'other', target: 0, status: 'met', sourceUrl: 'javascript:alert(1)',
      current: { year: 2025, value: 0 },
    }], gaps: [] });
    expect(first).toMatchObject({ name: row.indicator, observation: '32.15% of renters (2023)',
      goal: 'at most 30% of renters by 2030', url: row.sourceUrl, scale: 'city' });
    expect(needsAttention(first!)).toBe(true);
    expect(second).toMatchObject({ observation: '0% of renters (2025)', goal: 'at most 0% of renters by 2030' });
    expect(second!.url).toBeUndefined();
  });

  it('distinguishes data gaps, duplicate references and a historical point with the wrong citation', () => {
    expect(planEvidence(null)).toEqual([]);
    const entries = planEvidence({
      rows: [row, row, { ...row, indicatorKey: 'old', sourceMismatch: true }], gaps: [gap],
    });
    expect(entries.map(e => e.status)).toEqual(['gap', 'no_data', 'ambiguous']);
    expect(entries.every(e => hasGap(e) && !needsAttention(e) && !e.observation && !e.url)).toBe(true);
    expect(entries[0]?.caveat).toBe(gap.reason);
  });

  it('merges the cleared indicator with its declared gap, but never with live or duplicate evidence', () => {
    const g = { ...gap, indicator: 'burden' };
    const cleared = { ...row, indicatorCleared: true, sourceMismatch: true };
    const data = planEvidence({ rows: [cleared], gaps: [g] });
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ status: 'gap', name: row.indicator, indicator: 'burden', caveat: g.reason });
    expect(data[0]?.observation).toBeUndefined();
    expect(planEvidence({ rows: [row], gaps: [g] })[0]?.status).toBe('ambiguous');
    expect(planEvidence({ rows: [cleared], gaps: [g, g] })[0]?.status).toBe('ambiguous');
  });

  it('keeps a stable link across renames and prints only selected, staff-safe fields', () => {
    const evidence = planEvidence({ rows: [{ ...row, indicator: 'Renamed burden' }], gaps: [] });
    const byKey = new Map(evidence.map(e => [evidenceKey(e), e]));
    const actions = [item, { ...item, id: 'other', title: 'Omit this' }];
    expect(councilItems(actions, new Set(), byKey)).toEqual([]);
    const selected = councilItems(actions, new Set([item.id]), byKey);
    expect(selected).toHaveLength(1);
    expect(selected[0]?.evidence?.name).toBe('Renamed burden');
    expect(JSON.stringify(selected)).not.toMatch(/Private staff|internal-id|Omit this|version/);
    const stale = councilItems([{ ...item, dimensionSlug: 'food' }], new Set([item.id]), byKey);
    expect(stale[0]?.evidence).toBeUndefined();
    expect(stale[0]?.reference).toBe('food / burden');
  });

  it('counts only open actions strictly past their due date', () => {
    expect(overdue(item, item.dueDate)).toBe(false);
    expect(overdue(item, '2026-06-02')).toBe(true);
    expect(overdue({ ...item, status: 'done' }, '2026-06-02')).toBe(false);
  });
});
