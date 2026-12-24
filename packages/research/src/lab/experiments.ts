import { createHash } from 'node:crypto';
import { z } from 'zod';
import { inspectChallenge } from './challenge.js';
import { corpus, frame, slices } from './corpus.js';
import { arms, labels, questions, retrievalReport, scoreGather } from './gather.js';
import { reviewers, scoreReview, trials } from './review.js';

const title = z.string().trim().min(1).max(100);
const amount = z.number().finite().nonnegative().nullable().default(null);
export const runSpec = z.strictObject({
  arm: z.enum(arms),
  reviewer: z.enum(reviewers),
  revision: title,
  researcherModel: title,
  reviewerModel: title,
  costUsd: amount,
  elapsedSeconds: amount,
});
export type RunSpec = z.input<typeof runSpec>;
export type Responses = { answers: unknown; seeded: unknown; challenge: unknown };

export function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// Keep the benchmark fixed while allowing different retrieval and prompt strategies.
// Bump the scoring version when the meaning of a pass or a comparison changes.
export const scoringVersion = 2;
export function suiteId() {
  return digest({ scoring: scoringVersion, corpus, questions, labels, trials, frames: slices.map(frame) });
}

export function evaluateRun(metadata: RunSpec, responses: Responses) {
  const spec = runSpec.parse(metadata);
  const isolated = Array.isArray(responses.answers);
  if ([responses.seeded, responses.challenge].some(r => Array.isArray(r) !== isolated)) {
    throw new Error('Use either isolated responses or batches for all three stages');
  }
  const gather = scoreGather(spec.arm, responses.answers);
  const review = scoreReview(spec.reviewer, responses.seeded);
  const challenge = inspectChallenge(spec.arm, responses.answers, responses.challenge);
  const retrieval = spec.arm === 'reading' ? null : retrievalReport(spec.arm);

  const findings = gather.cases.map(c => {
    const second = challenge.cases.find(x => x.id === c.id);
    const evidence = retrieval?.rows.find(x => x.id === c.id);
    return {
      id: c.id, slice: questions.find(q => q.id === c.id)!.slice,
      failure: c.failure, expectedStatus: c.expectedStatus,
      missingEvidence: evidence ? evidence.required - evidence.found : null,
      decision: second?.review?.decision ?? 'missing',
      invalidCitation: second?.invalidCitation ?? false,
      missingKeepEvidence: second?.missingKeepEvidence ?? [],
      falseKeep: !c.passed && second?.review?.decision === 'keep',
      needsAttention: second?.needsAttention ?? true,
    };
  });
  const controls = review.cases.map(c => ({
    id: c.id, slice: trials.find(t => t.id === c.id)!.slice, flawed: c.flawed,
    passed: c.passed, grounded: c.grounded, diagnosed: c.diagnosed, decision: c.decision,
    issue: c.response?.issue ?? null,
  }));
  const summary = {
    retrievedAll: retrieval?.complete ?? null,
    structuredPasses: gather.summary.passed,
    questions: gather.summary.total,
    correctGaps: gather.summary.correctGaps,
    gaps: gather.summary.gaps,
    missingAnswers: gather.summary.missing,
    missingChallenges: findings.filter(c => c.decision === 'missing').length,
    failedAnswersKept: findings.filter(c => c.falseKeep).length,
    keepsMissingEvidence: findings.filter(c => c.missingKeepEvidence.length > 0).length,
    needsAttention: challenge.needsAttention.length,
    seeded: review.summary,
  };
  return {
    spec, suiteId: suiteId(), inputId: digest(responses), mode: isolated ? 'isolated' : 'batch',
    packets: { gather: gather.packetId, review: review.packetId, challenge: challenge.packetId },
    summary, findings, controls,
  };
}

type Report = ReturnType<typeof evaluateRun>;

function keepEvidenceIssues(finding: Report['findings'][number]) {
  return finding.missingKeepEvidence.map(group => 'keep missing ' + group.join(' or '));
}

function assertComparable(base: Report, candidate: Report) {
  if (base.suiteId !== candidate.suiteId || base.mode !== candidate.mode ||
      (base.spec.arm === 'reading') !== (candidate.spec.arm === 'reading')) {
    throw new Error('Incomparable experiments. Match suite, isolation mode and reading control.');
  }
}

export function compareRuns(base: Report, candidate: Report) {
  assertComparable(base, candidate);
  // A gain on one question cannot pay for a new failure elsewhere. In particular,
  // omitting a difficult case should never improve the result by changing the denominator.
  const regressions: string[] = [];
  const improvements: string[] = [];
  const incomplete: string[] = [];
  const changed = (id: string, metric: string, wasBad: boolean, nowBad: boolean) => {
    if (wasBad !== nowBad) (nowBad ? regressions : improvements).push(id + ' ' + metric);
  };
  for (const before of base.findings) {
    const after = candidate.findings.find(c => c.id === before.id)!;
    const id = after.id;
    if (before.failure === 'missing') incomplete.push(id + ' baseline answer');
    if (before.decision === 'missing') incomplete.push(id + ' baseline challenge');
    if (after.failure === 'missing') incomplete.push(id + ' answer');
    if (after.decision === 'missing') incomplete.push(id + ' challenge');
    if ([before.failure, after.failure].includes('missing') ||
        [before.decision, after.decision].includes('missing')) continue;
    if (before.missingEvidence !== after.missingEvidence) {
      (after.missingEvidence! > before.missingEvidence! ? regressions : improvements).push(id + ' missing evidence');
    }
    changed(id, 'structured failure', !!before.failure, !!after.failure);
    changed(id, 'failed answer kept', before.falseKeep, after.falseKeep);
    changed(id, 'invalid citation', before.invalidCitation, after.invalidCitation);
    // Track individual groups so recovering one study cannot mask losing another.
    const prior = keepEvidenceIssues(before);
    const current = keepEvidenceIssues(after);
    for (const issue of new Set([...prior, ...current])) {
      changed(id, issue, prior.includes(issue), current.includes(issue));
    }
  }
  for (const before of base.controls) {
    const after = candidate.controls.find(c => c.id === before.id)!;
    const id = after.id;
    if (before.decision === 'missing') incomplete.push(id + ' baseline seeded review');
    if (after.decision === 'missing') incomplete.push(id + ' seeded review');
    if (before.decision === 'missing' || after.decision === 'missing') continue;
    // A corrected diagnosis should not hide newly unsupported citations, or vice versa.
    changed(id, 'diagnosis failure', !before.diagnosed, !after.diagnosed);
    changed(id, 'unsupported diagnosis', !before.grounded, !after.grounded);
    if (after.flawed) {
      changed(id, 'flaw kept', before.decision === 'keep', after.decision === 'keep');
    } else {
      changed(id, 'valid claim challenged', before.decision === 'challenge', after.decision === 'challenge');
    }
  }
  // A structurally correct answer can still have misleading prose. Require a
  // person to inspect disputed claims instead of rewarding blanket acceptance.
  const inspect = candidate.findings.filter(c => c.needsAttention).map(c => c.id);
  const delta = (a: number | null, b: number | null) => a === null || b === null ? null : b - a;
  return {
    identicalInputs: base.inputId === candidate.inputId,
    noRegression: regressions.length === 0 && incomplete.length === 0,
    regressions, improvements, incomplete, inspect,
    costDeltaUsd: delta(base.spec.costUsd, candidate.spec.costUsd),
    secondsDelta: delta(base.spec.elapsedSeconds, candidate.spec.elapsedSeconds),
    baseline: { spec: base.spec, summary: base.summary },
    candidate: { spec: candidate.spec, summary: candidate.summary },
  };
}

/** Rank recurring failure modes for the next experiment. Duplicate response
 * bundles are one observation, even when they have different run names. */
export function diagnoseRuns(runs: { name: string; report: Report }[]) {
  const first = runs[0];
  if (!first || runs.length < 2) throw new Error('Select at least two runs');
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const issues = new Map<string, { id: string; slice: string; problem: string; runs: string[] }>();
  for (const { name, report } of runs) {
    assertComparable(first.report, report);
    if (seen.has(report.inputId)) {
      duplicates.push(name);
      continue;
    }
    seen.add(report.inputId);
    const note = (c: { id: string; slice: string }, problem: string) => {
      const key = c.id + '/' + problem;
      const issue = issues.get(key) ?? { id: c.id, slice: c.slice, problem, runs: [] };
      issue.runs.push(name);
      issues.set(key, issue);
    };
    for (const c of report.findings) {
      if (c.failure) note(c, c.failure);
      if (c.falseKeep) note(c, 'failed answer kept');
      if (c.invalidCitation) note(c, 'invalid citation');
      for (const issue of keepEvidenceIssues(c)) note(c, issue);
      if (c.failure !== 'missing' && c.decision === 'missing') note(c, 'missing challenge');
      if (!c.failure && c.decision !== 'missing' && c.decision !== 'keep') note(c, 'inspect prose');
    }
    for (const c of report.controls) {
      if (c.passed) continue;
      if (c.decision !== 'missing' && !c.grounded) note(c, 'unsupported diagnosis');
      if (c.decision === 'missing' || c.decision === 'uncertain') note(c, c.decision);
      else if (c.flawed && c.decision === 'keep') note(c, 'flaw kept');
      else if (!c.flawed && c.decision === 'challenge') note(c, 'valid claim challenged');
      else if (!c.diagnosed) note(c, 'wrong diagnosis');
    }
  }
  return {
    distinctInputs: seen.size, duplicates,
    issues: [...issues.values()].sort((a, b) => b.runs.length - a.runs.length || a.id.localeCompare(b.id)),
  };
}
