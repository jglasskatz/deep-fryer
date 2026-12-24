import { formatIndicatorValue } from '@deep-fryer/core';
import type { CityAction } from './city-plan-types';
import type { TenantProgress, ProgressRow } from './progress';
import { safeHref } from './safe-url';

export const evidenceStatuses = {
  off_track: 'Off track', worsening: 'Worsening', gap: 'Data gap', no_data: 'No measurement',
  target_mismatch: 'Check target', no_target: 'No target', baseline_only: 'Baseline only', no_change: 'No change',
  improving: 'Improving', on_track: 'On track', met: 'Target met', ambiguous: 'Check reference',
} as const;
export const actionStatuses = { planned: 'Planned', in_progress: 'In progress', done: 'Completed' };

type Reference = Pick<CityAction, 'dimensionSlug' | 'indicator'>;
export interface PlanEvidence extends Reference {
  name: string;
  dimension: string;
  ring?: ProgressRow['ring'];
  status: keyof typeof evidenceStatuses;
  observation?: string;
  goal?: string;
  source?: string;
  url?: string;
  /** Null means an edit cited a separate source that cannot be linked safely. */
  supportingUrl?: string | null;
  scale?: string;
  caveat?: string;
}

export function evidenceKey(r: Reference): string {
  return JSON.stringify([r.dimensionSlug, r.indicator]);
}

export function needsAttention(e: PlanEvidence): boolean {
  return e.status === 'worsening' || e.status === 'off_track';
}

export function hasGap(e: PlanEvidence): boolean {
  return e.status === 'gap' || e.status === 'no_data' || e.status === 'ambiguous';
}

/** Project only published fields. Never infer a zero for a gap or pool unlike goals. */
export function planEvidence(progress: Pick<TenantProgress, 'rows' | 'gaps'> | null): PlanEvidence[] {
  if (!progress) return [];
  const unique = new Map<string, PlanEvidence>();
  const cleared = new Set<string>();
  function add(e: PlanEvidence) {
    const key = evidenceKey(e);
    unique.set(key, unique.has(key) ? {
      dimension: e.dimension, dimensionSlug: e.dimensionSlug, indicator: e.indicator,
      name: e.indicator, status: 'ambiguous',
      caveat: 'Multiple published entries share this reference. Check the portrait before using it.',
    } : e);
  }
  for (const r of progress.rows) {
    if (r.indicatorCleared) {
      cleared.add(evidenceKey({ dimensionSlug: r.dimensionSlug, indicator: r.indicatorKey || r.indicator }));
    }
    // The progress engine reads all publications. A newer historical value
    // can have a different source, unit or scope from the current release.
    if (r.sourceMismatch) {
      add({
        dimension: r.dimensionName, dimensionSlug: r.dimensionSlug, ring: r.ring,
        name: r.indicator, indicator: r.indicatorKey || r.indicator, status: 'no_data',
        caveat: 'The latest historical measurement differs from the current publication. Confirm its source before use.',
      });
      continue;
    }
    const direction = r.direction === 'higher_is_better' ? 'at least ' : r.direction === 'lower_is_better' ? 'at most ' : '';
    const date = r.targetYear ? ' by ' + r.targetYear : '';
    const url = safeHref(r.sourceUrl);
    const supporting = r.current && r.supportingSourceUrl?.trim();
    add({
      dimension: r.dimensionName, dimensionSlug: r.dimensionSlug, ring: r.ring,
      name: r.indicator, indicator: r.indicatorKey || r.indicator,
      status: r.targetMismatch && r.current ? 'target_mismatch' : r.status,
      observation: r.current ? formatIndicatorValue(r.current.value, r.unit) + ' (' + r.current.year + ')' : undefined,
      goal: r.targetMismatch || r.target === null ? undefined : r.direction === 'band'
        ? 'within the adopted range' + date : direction + formatIndicatorValue(r.target, r.unit) + date,
      source: r.source || undefined, url, scale: r.geographicScale || undefined,
      supportingUrl: supporting && supporting !== url ? safeHref(supporting) ?? null : undefined,
      caveat: r.status === 'no_data' ? 'No dated measurement is available.'
        : r.targetMismatch ? 'Target comparison withheld. Confirm that the measurement and target use the same indicator and unit.' : undefined,
    });
  }
  for (const gap of progress.gaps) {
    // Flagging a gap deliberately preserves the cleared indicator and its key.
    // Merge that pair only. A live measurement or multiple gaps still conflict.
    const key = evidenceKey(gap);
    const prior = unique.get(key);
    if (cleared.has(key) && prior?.status === 'no_data') {
      unique.set(key, {
        dimension: prior.dimension, dimensionSlug: prior.dimensionSlug, ring: prior.ring,
        name: prior.name, indicator: prior.indicator, status: 'gap',
        caveat: gap.reason || 'Data collection needed.',
      });
      continue;
    }
    add({
      dimension: gap.dimensionName, dimensionSlug: gap.dimensionSlug, indicator: gap.indicator,
      name: gap.indicator, status: 'gap', caveat: gap.reason || 'Data collection needed.',
    });
  }
  const order = Object.keys(evidenceStatuses);
  return [...unique.values()].sort((a, b) =>
    order.indexOf(a.status) - order.indexOf(b.status) || a.dimension.localeCompare(b.dimension, 'en'));
}

export function overdue(a: CityAction, today: string): boolean {
  return a.status !== 'done' && a.dueDate < today;
}

/** An explicit allowlist keeps staff notes and database identifiers outside the printable tree. */
export function councilItems(actions: CityAction[], selected: ReadonlySet<string>, byKey: Map<string, PlanEvidence>) {
  return actions.filter(a => selected.has(a.id)).map(a => ({
    title: a.title, department: a.department, dueDate: a.dueDate, status: actionStatuses[a.status],
    evidence: byKey.get(evidenceKey(a)),
    reference: a.dimensionSlug + ' / ' + a.indicator,
  }));
}
