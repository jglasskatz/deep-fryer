import { geographicScaleSchema, REVIEW_CAUSES, type ReviewDecision, type ReviewLabelCause } from '@deep-fryer/core';
import type { LoadedReviewLabel, ResearchRun } from '@deep-fryer/db';

type Run = Pick<ResearchRun, 'id' | 'tenantId' | 'status' | 'createdAt' | 'plan'>;
export type EvaluationQuery = Partial<Record<'baseline' | 'candidate' | 'dimension' | 'cause', string>>;

export function selectRuns(tenantId: string, runs: readonly Run[], query: EvaluationQuery) {
  const choices = runs
    .filter(r => r.tenantId === tenantId && (r.status === 'complete' || r.status === 'failed'))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
    .map(r => ({
      id: r.id,
      title: [
        r.createdAt.toISOString().slice(0, 10),
        r.plan.strategy ? r.plan.strategy + (r.plan.strategy_version ? ' v' + r.plan.strategy_version : '') : 'Unrecorded strategy',
        r.id.slice(0, 8),
        ...(r.status === 'failed' ? ['Failed'] : []),
      ].join(' · '),
      failed: r.status === 'failed',
    }));
  const candidate = choices.find(r => r.id === query.candidate) ?? choices[0];
  const baseline = choices.find(r => r.id === query.baseline) ?? choices.find(r => r !== candidate);
  return { choices, candidate, baseline };
}

interface Observation {
  dimensionId: string;
  dimension: string;
  indicator: string;
  decision: ReviewDecision;
  cause: ReviewLabelCause;
  passed: boolean;
  grouped: boolean;
  unit: string;
  scale: string;
}

function sample(labels: readonly LoadedReviewLabel[], runId: string | undefined) {
  const latest = new Map<string, LoadedReviewLabel>();
  // reviewLabelRows fans a single dimensional edit, re-research or
  // whole-dimension rejection out over findings in one transaction.
  // Count the original batch *before* supersession and filtering. A
  // collision at JS millisecond precision conservatively withholds credit.
  const batches = new Map<string, Set<string>>();
  const batch = (row: LoadedReviewLabel) => JSON.stringify([
    row.dimensionId, row.reviewerId, row.createdAt.getTime(), row.decision,
  ]);
  let noFinding = 0;
  let superseded = 0;
  for (const row of labels) {
    if (row.runId !== runId) continue;
    if (!row.findingId) {
      noFinding++;
      continue;
    }
    if (row.decision !== 'approve') {
      const ref = batch(row);
      const members = batches.get(ref) ?? new Set<string>();
      members.add(row.findingId);
      batches.set(ref, members);
    }
    const previous = latest.get(row.findingId);
    if (previous) {
      superseded++;
      if (previous.createdAt > row.createdAt || (previous.createdAt.getTime() === row.createdAt.getTime() && previous.id >= row.id)) continue;
    }
    latest.set(row.findingId, row);
  }

  // A gap can be a good decision, but approving a gap does not confirm a value.
  // Distinct findings for one indicator are ambiguous, even if one was approved.
  const observations = new Map<string, Observation | null>();
  let excluded = noFinding;
  for (const row of latest.values()) {
    const payload = row.findingPayload;
    // Schema failures retain raw model output for review. These JSON fields
    // are not guaranteed to match their TypeScript types in older runs.
    if (row.findingVerification?.schema_ok === false || !row.indicatorSlug ||
        payload?.kind !== 'indicator' || payload.indicator_slug !== row.indicatorSlug ||
        typeof payload.unit !== 'string' || !payload.unit.trim() ||
        !geographicScaleSchema.safeParse(payload.geographic_scale).success) {
      excluded++;
      continue;
    }
    const key = JSON.stringify([row.dimensionId, row.indicatorSlug]);
    if (observations.has(key)) {
      excluded += observations.get(key) === null ? 1 : 2;
      observations.set(key, null);
      continue;
    }
    observations.set(key, {
      dimensionId: row.dimensionId, dimension: row.dimensionSlug, indicator: row.indicatorSlug,
      decision: row.decision, cause: row.cause, passed: row.findingVerification?.content_supported === 'pass',
      grouped: (batches.get(batch(row))?.size ?? 0) > 1,
      unit: payload.unit, scale: payload.geographic_scale,
    });
  }
  return { observations, excluded, superseded };
}

function summarize(items: Observation[]) {
  const approved = items.filter(i => i.decision === 'approve').length;
  const passed = items.filter(i => i.passed);
  const missed = passed.filter(i => i.decision !== 'approve').length;
  return { total: items.length, approved, corrections: items.length - approved, passed: passed.length, missed };
}

function outcome(before: Observation | null, after: Observation | null) {
  if (before?.grouped || after?.grouped) return 'Group decision';
  if (!before || !after) return 'Unmatched';
  if (before.scale !== after.scale || before.unit !== after.unit) return 'Scope changed';
  if (before.decision === 'approve') return after.decision === 'approve' ? 'Both approved' : 'New correction';
  return after.decision === 'approve' ? 'Now approved' : 'Both corrected';
}

export function evaluateRuns(
  tenantId: string,
  runs: readonly Run[],
  labels: readonly LoadedReviewLabel[],
  query: EvaluationQuery,
  truncated = false,
) {
  const selection = selectRuns(tenantId, runs, query);
  const sameRun = !!selection.candidate && selection.baseline?.id === selection.candidate.id;
  const local = labels.filter(row => row.tenantId === tenantId);
  const before = sample(local, selection.baseline?.id);
  const after = sample(local, selection.candidate?.id);
  const entries = [...new Set([...before.observations.keys(), ...after.observations.keys()])].flatMap(key => {
    const a = before.observations.get(key) ?? null;
    const b = after.observations.get(key) ?? null;
    const item = b ?? a;
    if (!item) return [];
    return [{ key, dimension: item.dimension, indicator: item.indicator, before: a, after: b, outcome: outcome(a, b) }];
  });
  const dimensions = [...new Set(entries.map(e => e.dimension))].sort();
  const dimension = dimensions.find(d => d === query.dimension);
  const cause = REVIEW_CAUSES.find(c => c.id === query.cause)?.id;
  const order = ['New correction', 'Both corrected', 'Now approved', 'Group decision', 'Scope changed', 'Unmatched', 'Both approved'];
  const filtered = entries.filter(e => (!dimension || e.dimension === dimension)
    && (!cause || e.before?.cause === cause || e.after?.cause === cause))
    .sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome)
      || a.dimension.localeCompare(b.dimension) || a.indicator.localeCompare(b.indicator));
  // A stale bookmark or a changed pair must never silently broaden a filter
  // or substitute different runs and report a success.
  const stale = !!((query.baseline && selection.baseline?.id !== query.baseline)
    || (query.candidate && selection.candidate?.id !== query.candidate)
    || (query.dimension && !dimension) || (query.cause && !cause));
  const rows = sameRun || truncated || stale ? [] : filtered;
  const pairs = rows.filter(e => e.outcome !== 'Unmatched' && e.outcome !== 'Scope changed' && e.outcome !== 'Group decision');
  const candidate = pairs.map(e => e.after!);
  const baseline = pairs.map(e => e.before!);
  const causes = REVIEW_CAUSES.map(c => ({
    ...c,
    baseline: baseline.filter(i => i.cause === c.id).length,
    candidate: candidate.filter(i => i.cause === c.id).length,
  })).filter(c => c.baseline || c.candidate)
    .sort((a, b) => b.candidate - a.candidate || b.baseline - a.baseline);
  return {
    ...selection, dimension, dimensions, cause, sameRun, stale, truncated, rows, causes,
    baselineSample: rows.filter(row => row.before).length,
    candidateSample: rows.filter(row => row.after).length,
    baselineStats: summarize(baseline), candidateStats: summarize(candidate),
    newlyApproved: pairs.filter(p => p.outcome === 'Now approved').length,
    newlyCorrected: pairs.filter(p => p.outcome === 'New correction').length,
    excluded: before.excluded + after.excluded,
    superseded: before.superseded + after.superseded,
  };
}

export type Evaluation = ReturnType<typeof evaluateRuns>;
