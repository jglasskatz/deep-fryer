import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { corpus, frame, ids } from './corpus.js';
import { gatherPacket, labels, questions, retrievalReport, scoreGather } from './gather.js';
import { reviewPacket, scoreReview, trials } from './review.js';
import { challengePacket, inspectChallenge } from './challenge.js';
import { isolate } from './packets.js';

function pilot(name: string) {
  return JSON.parse(readFileSync(new URL('./pilot/' + name + '.json', import.meta.url), 'utf8'));
}

describe('evidence selection', () => {
  it('keeps the answer key complete and outside the researcher packet', () => {
    expect(questions.map(q => q.id)).toEqual(Object.keys(labels));
    expect(new Set(trials.map(t => t.id)).size).toBe(trials.length);
    for (const id of ids) {
      expect(corpus[id].url).toMatch(/^https:\/\//);
      expect(corpus[id].locator).toBeTruthy();
    }
    for (const c of gatherPacket('scoped').cases) {
      expect(Object.keys(c).sort()).toEqual(['compareStudies','id','passages','place','question','slice','year']);
    }
    expect(frame('food').ring).toBe('social');
    expect(frame('air-pollution').ring).toBe('ecological');
  });

  it('compares equal budgets and finds the omitted independent evaluation', () => {
    const base = retrievalReport('keyword');
    const scoped = retrievalReport('scoped');
    for (const report of [base, scoped]) {
      expect(report.rows.every(r => r.opened.length === 2)).toBe(true);
    }
    expect(base.rows.find(r => r.id === 'q11')).toMatchObject({ origins: 1, found: 1, required: 2 });
    expect(scoped.rows.find(r => r.id === 'q11')).toMatchObject({ origins: 2, found: 2 });
    expect(gatherPacket('reading').cases[0]?.passages).toHaveLength(1);
  });

  it('scores the two recorded blind researcher runs without a live model', () => {
    const base = scoreGather('keyword', pilot('response-keyword'));
    expect(base.summary).toMatchObject({ total: 12, passed: 11, correctGaps: 2 });
    expect(base.cases.find(c => !c.passed)).toMatchObject({ id: 'q11', failure: 'retrieval' });
    expect(scoreGather('scoped', pilot('response-scoped')).summary).toMatchObject({ passed: 12, correctGaps: 2 });
  });

  it('distinguishes an on-page number from the right population, unit and period', () => {
    const input = pilot('response-scoped');
    input.rows[0].value = 290990;
    input.rows[1].unit = 'permits';
    Object.assign(input.rows[2], { status: 'reported', value: 20.2, unit: '%' });
    const report = scoreGather('scoped', input);
    expect(report.cases[0]).toMatchObject({ numberOnPage: true, passed: false });
    expect(report.cases.slice(0, 3).every(c => c.failure === 'interpretation')).toBe(true);
    expect(report.summary.correctGaps).toBe(1);
  });

  it('fails unsupported answers, unexposed citations, repeat citations and invented IDs', () => {
    const input = pilot('response-scoped');
    input.rows[0].citations = ['p13'];
    input.rows[10].citations = ['p11'];
    input.rows[11].status = 'gap';
    expect(scoreGather('scoped', input).summary.passed).toBe(9);
    for (const refs of [['p01','p01'], ['invented']]) {
      input.rows[0].citations = refs;
      expect(() => scoreGather('scoped', input)).toThrow();
    }
  });

  it('never rewards missing rows or packets from the wrong trial', () => {
    const input = pilot('response-scoped');
    expect(() => scoreGather('keyword', input)).toThrow();
    const [first] = input.rows;
    for (const rows of [[first, first], [{ ...first, id: 'q99' }]]) {
      expect(() => scoreGather('scoped', { ...input, rows })).toThrow();
    }
    expect(scoreGather('scoped', { ...input, rows: [] }).summary).toMatchObject({ passed: 0, missing: 12 });
  });
});

describe('independent review', () => {
  it('varies only reviewer instructions and keeps the rubric private to the scorer', () => {
    const general = reviewPacket('general');
    const contextual = reviewPacket('doughnut');
    expect(general.cases).toEqual(contextual.cases);
    expect(general.packetId).not.toBe(contextual.packetId);
    for (const c of contextual.cases) {
      expect(Object.keys(c).sort()).toEqual(['claim','context','id','passages','question']);
    }
  });

  it.each(['general', 'doughnut'] as const)('replays the %s reviewer on valid and flawed claims', reviewer => {
    expect(scoreReview(reviewer, pilot('response-' + reviewer)).summary).toMatchObject({
      flawed: 10, groundedDiagnoses: 10, valid: 8, falseChallenges: 0, groundedKeeps: 8,
    });
  });

  it('penalizes blanket rejection, unsupported diagnoses and omissions', () => {
    const input = pilot('response-general');
    const [bad, valid] = input.rows;
    input.rows = [{ ...bad, citations: ['p01'] }, { ...bad, id: valid.id, citations: ['p06','p07'] }];
    expect(scoreReview('general', input).summary).toMatchObject({
      challengedFlaws: 1, groundedDiagnoses: 0, falseChallenges: 1, missing: 16,
    });
    input.rows[0].revision = null;
    expect(() => scoreReview('general', input)).toThrow();
  });

  it('binds each isolated verdict to the exact question and prompt', () => {
    const [first, second] = isolate(reviewPacket('general'));
    const input = pilot('response-general');
    const one = { packetId: first!.packetId, rows: [input.rows[0]] };
    expect(first!.cases).toHaveLength(1);
    expect(scoreReview('general', [one]).summary).toMatchObject({ missing: 17, groundedDiagnoses: 1 });
    expect(() => scoreReview('general', [{ ...one, packetId: second!.packetId }])).toThrow();
    expect(() => scoreReview('general', [one, one])).toThrow();
  });

  it('shows the reviewer a missed study without leaking scores, transcripts or rubrics', () => {
    const input = pilot('response-keyword');
    const packet = challengePacket('keyword', input);
    const item = packet.cases.find(c => c.id === 'q11')!;
    expect(item.researcherPassageIds).not.toContain('p13');
    expect(item.passages.map(p => p.id)).toContain('p13');
    expect(item).not.toHaveProperty('failure');
    expect(item).not.toHaveProperty('expectedStatus');
    const report = inspectChallenge('keyword', input, pilot('check-keyword'));
    expect(report.needsAttention).toEqual(['q11']);
    expect(report.cases.find(c => c.id === 'q11')?.review?.decision).toBe('challenge');
    expect(inspectChallenge('scoped', pilot('response-scoped'), pilot('check-scoped')).needsAttention).toEqual([]);
  });

  it('keeps a machine failure visible even if a reader accepts the answer', () => {
    const input = pilot('response-scoped');
    input.rows[0].value = 33.2;
    const keep = pilot('check-scoped');
    expect(() => inspectChallenge('scoped', input, keep)).toThrow();
    keep.packetId = challengePacket('scoped', input).packetId;
    expect(inspectChallenge('scoped', input, keep).needsAttention).toEqual(['q01']);
  });

  it('requires independent evidence for keeps, including gaps, but accepts alternatives and focused challenges', () => {
    const input = pilot('response-scoped');
    const verdict = pilot('check-scoped');
    verdict.rows[2].citations = ['p05']; // An air measurement cannot establish the food data gap.
    verdict.rows[7].citations = ['p10']; // Either county table supports the permit count.
    verdict.rows[10].citations = ['p11']; // The second study is missing.
    const result = inspectChallenge('scoped', input, verdict);
    expect(result.needsAttention).toEqual(['q03', 'q11']);
    expect(result.cases[2]).toMatchObject({ failure: null, invalidCitation: false, missingKeepEvidence: [['p01']] });
    expect(result.cases[10]).toMatchObject({ failure: null, invalidCitation: false, missingKeepEvidence: [['p13']] });
    expect(result.cases[7]?.missingKeepEvidence).toEqual([]);

    const challenge = pilot('check-keyword');
    challenge.rows[10].citations = ['p13'];
    const keyword = inspectChallenge('keyword', pilot('response-keyword'), challenge);
    expect(keyword.cases[10]).toMatchObject({ needsAttention: true, missingKeepEvidence: [], invalidCitation: false });
  });

  it('routes bad prose, missing research and reviewer omissions to attention', () => {
    const input = pilot('response-scoped');
    input.rows.pop();
    input.rows[0].answer = 'All children have enough food.';
    expect(scoreGather('scoped', input).cases[0]?.passed).toBe(true); // Fields alone cannot assess prose.
    const verdict = pilot('check-scoped');
    verdict.packetId = challengePacket('scoped', input).packetId;
    verdict.rows.splice(-2);
    Object.assign(verdict.rows[0], { decision: 'challenge', issue: 'denominator',
      revision: 'Give the all-resident food insecurity rate.' });
    expect(inspectChallenge('scoped', input, verdict).needsAttention.sort()).toEqual(['q01','q11','q12']);
  });
});
