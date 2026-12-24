import { framework } from '@deep-fryer/contract';
import { z } from 'zod';
import { frame } from './corpus.js';
import { digest } from './experiments.js';
import { isolate, packet, readRows } from './packets.js';
import { issues, reviewInstructions, reviewers, reviewResponse } from './review.js';

// Curate from public evidence. Never accept a database row, staff note or caller-supplied ID.
const text = z.string().trim().min(1).max(1200)
  .refine(value => !/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/i.test(value), 'Remove UUIDs');
const passage = z.strictObject({ source: text.max(200), locator: text.max(200), text });
const example = z.strictObject({
  dimension: z.string().refine(s => framework.dimensions.some(d => d.slug === s), 'Unknown dimension'),
  question: text, claim: text,
  passages: z.array(passage).min(1).max(8),
  required: z.array(z.number().int().positive()).min(1).max(4),
  issues: z.array(z.enum(issues).exclude(['uncertain'])).min(1).max(4),
}).refine(c => new Set(c.issues).size === c.issues.length && (c.issues.length === 1 || !c.issues.includes('none')),
  'Use none alone or distinct acceptable defects')
  .refine(c => new Set(c.required).size === c.required.length && c.required.every(i => i <= c.passages.length),
    'Required passages must be distinct one-based indices into this case');
const suite = z.strictObject({ cases: z.array(example).min(2).max(100) })
  .refine(s => s.cases.some(c => c.issues.includes('none')) && s.cases.some(c => !c.issues.includes('none')),
    'Include both a valid control and a flawed claim');

export function holdout(input: unknown, strategy: string, responses?: unknown) {
  const reviewer = z.enum(reviewers).parse(strategy);
  const data = suite.parse(input);
  // IDs and ordering depend only on public fields, never on the expected diagnosis or curation order.
  const cases = data.cases.map(({ dimension, question, claim, passages }) => {
    const id = 'h' + digest({ dimension, question, claim }).slice(0, 10);
    return { id, question, claim, context: frame(dimension),
      passages: passages.map((p, i) => ({ id: id + 'p' + (i + 1), ...p })) };
  });
  const labels = new Map(cases.map((c, i) => [c.id, data.cases[i]!]));
  if (labels.size !== cases.length) throw new Error('Duplicate claim for the same question and dimension');
  const expected = packet('holdout', reviewInstructions(reviewer), cases.sort((a, b) => a.id.localeCompare(b.id)));
  if (responses === undefined) return isolate(expected);
  if (!Array.isArray(responses)) throw new Error('Return an array of isolated responses');
  const rows = readRows(responses, expected, reviewResponse);
  const results = cases.map(c => {
    const label = labels.get(c.id)!;
    const flawed = !label.issues.includes('none');
    const row = rows.get(c.id);
    const decision = row?.decision ?? 'missing';
    const required = label.required.map(i => c.passages[i - 1]!.id);
    const invalid = row?.citations.filter(id => !c.passages.some(p => p.id === id)) ?? [];
    const omitted = required.filter(id => !row?.citations.includes(id));
    const diagnosed = !!row && label.issues.some(issue => issue === row.issue);
    const passed = diagnosed && invalid.length === 0 && omitted.length === 0;
    return { id: c.id, dimension: c.context.slice, flawed, decision, expectedIssues: label.issues,
      required, invalid, omitted, diagnosed, passed, response: row ?? null };
  });
  const flawed = results.filter(c => c.flawed);
  const valid = results.filter(c => !c.flawed);
  return {
    reviewer, suiteId: digest({ data, cases }), packetId: expected.packetId,
    summary: {
      total: results.length, passed: results.filter(c => c.passed).length,
      flawed: flawed.length, missedDefects: flawed.filter(c => !c.passed).length,
      falseKeeps: flawed.filter(c => c.decision === 'keep').length,
      valid: valid.length, falseChallenges: valid.filter(c => c.decision === 'challenge').length,
      groundedKeeps: valid.filter(c => c.passed).length,
      missing: results.filter(c => c.decision === 'missing').length,
      uncertain: results.filter(c => c.decision === 'uncertain').length,
      invalidCitations: results.filter(c => c.invalid.length).length,
      missingEvidence: results.filter(c => c.response && c.omitted.length).length,
    }, cases: results,
  };
}
