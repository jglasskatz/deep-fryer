import { describe, expect, it } from 'vitest';
import { holdout } from './experiments-holdout.js';

const passages = [
  { source: 'Synthetic city register', locator: 'Table 1', text: 'In 2024, 90% of residents over 25 completed high school.' },
  { source: 'Synthetic city register', locator: 'Table 2', text: 'In 2024, 80% of recent graduates enrolled in college.' },
];
const control = { dimension: 'education', question: 'What share of adults over 25 completed high school?',
  claim: '90% in 2024.', passages, required: [1], issues: ['none'] };
const defect = { ...control, claim: '80% in 2024.', required: [1, 2], issues: ['denominator', 'proxy'] };
const suite = { cases: [control, defect] };
const review = (responses: unknown) => {
  const result = holdout(suite, 'doughnut', responses);
  if (Array.isArray(result)) throw Error('Expected scores');
  return result;
};

function answers() {
  const packets = holdout(suite, 'doughnut');
  if (!Array.isArray(packets)) throw Error('Expected packets');
  return packets.map(p => {
    const { id, claim, passages } = p.cases[0] as { id: string; claim: string; passages: { id: string }[] };
    const flawed = claim === defect.claim;
    return { packetId: p.packetId, rows: [{ id, decision: flawed ? 'challenge' : 'keep',
      issue: flawed ? 'denominator' : 'none', citations: passages.slice(0, flawed ? 2 : 1).map(r => r.id),
      reason: 'Check population.', revision: flawed ? 'Use 90% for adults.' : null }] };
  }).sort((a, b) => a.rows[0]!.decision.localeCompare(b.rows[0]!.decision));
}

describe('private reviewer holdout', () => {
  it('keeps labels out of isolated prompts, uses all framework dimensions and hashes the rubric separately', () => {
    const packets = holdout(suite, 'doughnut');
    const relabeled = { cases: [{ ...defect, required: [1], issues: ['proxy'] }, control] };
    expect(holdout(relabeled, 'doughnut')).toEqual(packets);
    expect(holdout({ cases: [defect, control] }, 'doughnut')).toEqual(packets);
    expect(packets).toHaveLength(2);
    expect(JSON.stringify(packets)).toContain('"defaultTarget":95');
    expect(JSON.stringify(packets)).not.toMatch(/"(required|issues|flawed|decision)":/);
    expect(holdout(relabeled, 'doughnut', answers())).not.toMatchObject({ suiteId: review(answers()).suiteId });
    expect(review(answers()).summary).toMatchObject({ total: 2, passed: 2, missedDefects: 0, groundedKeeps: 1 });
  });

  it('rejects leaked identifiers, unknown keys, one-sided, duplicated or ungradable suites', () => {
    for (const c of [{ id: 'approved' }, { note: 'private' }, { dimension: 'unknown' }, { required: [3] },
      { issues: ['uncertain'] }, { issues: ['none', 'scope'] }, { issues: ['none'] },
      { claim: 'ID: 5e226bc2-b3f3-4b3a-a94e-b37958cce47e' }, { passages: [{ ...passages[0], note: 'private' }] }]) {
      expect(() => holdout({ cases: [control, { ...defect, ...c }] }, 'general')).toThrow();
    }
    expect(() => holdout({ cases: [control, defect, defect] }, 'general')).toThrow(/Duplicate/);
    expect(() => holdout({ cases: [defect, { ...defect, claim: 'Other' }] }, 'general')).toThrow(/control/);
  });

  it('counts flawed keeps and challenges to valid controls separately', () => {
    const output = answers();
    Object.assign(output[0]!.rows[0]!, { decision: 'keep', issue: 'none', revision: null });
    Object.assign(output[1]!.rows[0]!, { decision: 'challenge', issue: 'direction', revision: 'Change' });
    expect(review(output).summary).toMatchObject({ passed: 0, falseKeeps: 1, missedDefects: 1, falseChallenges: 1 });
  });

  it('does not reward omissions, foreign citations, ungrounded diagnoses or reused packets', () => {
    const output = answers();
    const first = output[0]!;
    expect(review([]).summary).toMatchObject({ total: 2, missing: 2, passed: 0, missedDefects: 1 });
    expect(() => review(first)).toThrow(/array/);
    expect(() => review([first, first])).toThrow(/Duplicate/);
    expect(() => holdout(suite, 'general', output)).toThrow(/unknown/);
    first.rows[0]!.citations[1] = output[1]!.rows[0]!.citations[0]!;
    expect(review([first]).summary).toMatchObject({ passed: 0, missedDefects: 1, invalidCitations: 1,
      missing: 1, missingEvidence: 1 });
  });
});
