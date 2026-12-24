import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { challengePacket } from './challenge.js';
import { compareRuns, diagnoseRuns, digest, evaluateRun } from './experiments.js';
import { ExperimentStore, loadManifest, pilotInputs } from './experiments-store.js';
import { gatherPacket } from './gather.js';
import { isolate } from './packets.js';
import * as packets from './packets.js';
import { reviewPacket } from './review.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'df-experiment-')); });
afterEach(() => { rmSync(dir, { force: true, recursive: true }); });

function run(arm: 'scoped' | 'keyword' = 'scoped') {
  const { spec, responses } = pilotInputs(arm);
  return evaluateRun(spec, responses);
}

function batch(input: unknown) {
  return input as { packetId: string; rows: { id: string; [key: string]: unknown }[] };
}

describe('research experiment history', () => {
  it('persists replayable non-overwriting snapshots and keeps the pilot idempotent', () => {
    const store = new ExperimentStore(join(dir, 'runs'));
    expect(store.history()).toEqual([]);
    const one = store.pilot('keyword');
    const two = store.pilot('scoped');
    const reopened = new ExperimentStore(join(dir, 'runs'));
    expect(reopened.pilot('scoped')).toEqual(two);
    expect(reopened.history()).toEqual([one, two]);
    expect(reopened.replay('pilot-keyword').report).toEqual(run('keyword'));
    expect(one.inputId).not.toBe(two.inputId);
    expect(one.suiteId).toEqual(two.suiteId);
    expect(() => reopened.record('pilot-override', pilotInputs('scoped'))).toThrow(/reserved/);
    expect(() => reopened.record('../escape', pilotInputs('scoped'))).toThrow();
  });

  it('accepts a local manifest and refuses duplicate names or tampering', () => {
    const store = new ExperimentStore(join(dir, 'runs'));
    const { spec, responses } = pilotInputs('scoped');
    for (const [name, data] of Object.entries(responses)) {
      writeFileSync(join(dir, name + '.json'), JSON.stringify(data));
    }
    const manifest = join(dir, 'run.json');
    const config = { ...spec, answers: 'answers.json', seeded: 'seeded.json', challenge: 'challenge.json' };
    writeFileSync(manifest, JSON.stringify(config));
    const saved = store.record('trial', loadManifest(manifest));
    expect(saved.summary.structuredPasses).toBe(12);
    expect(() => store.record('trial', pilotInputs('keyword'))).toThrow(/EEXIST/);
    expect(store.history()).toEqual([saved]);
    writeFileSync(manifest, JSON.stringify({ ...config, answers: '../answers.json' }));
    expect(() => loadManifest(manifest)).toThrow();
    const file = join(dir, 'runs/trial.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"structuredPasses":12', '"structuredPasses":0'));
    expect(() => store.replay('trial')).toThrow(/Damaged/);
  });

  it('compares frozen scores after an instruction change but keeps strict replay strict', () => {
    const store = new ExperimentStore(dir);
    store.record('before', pilotInputs('keyword'));
    const original = packets.packet;
    const generator = vi.spyOn(packets, 'packet').mockImplementation((task, instructions, cases) =>
      original(task, task === 'gather' ? instructions + '\nCheck for conflicting sources.' : instructions, cases));
    try {
      const input = pilotInputs('keyword');
      input.spec.revision = 'new-prompt';
      batch(input.responses.answers).packetId = gatherPacket('keyword').packetId;
      store.record('after', input);
      expect(() => store.replay('before')).toThrow(/generator changed/);
      const warn = vi.fn();
      const before = store.inspect('before', warn);
      const after = store.inspect('after', warn);
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Using saved scores'));
      expect(before.report.packets.gather).not.toBe(after.report.packets.gather);
      expect(compareRuns(before.report, after.report).noRegression).toBe(true);
      expect(diagnoseRuns([before, after]).distinctInputs).toBe(2);
    } finally {
      generator.mockRestore();
    }
  });

  it('refuses changed scoring and packet corruption even when a saved report is allowed', () => {
    const store = new ExperimentStore(dir);
    store.record('before', pilotInputs('keyword'));
    const path = join(dir, 'before.json');
    const { checksum: _, ...data } = JSON.parse(readFileSync(path, 'utf8'));
    const inspect = () => {
      writeFileSync(path, JSON.stringify({ ...data, checksum: digest(data) }));
      store.inspect('before', () => {});
    };
    data.report.summary.structuredPasses = 100;
    expect(inspect).toThrow(/Scoring drift/);
    data.issued.gather.instructions = 'changed';
    expect(inspect).toThrow(/Damaged packet/);
    data.scoringVersion++;
    expect(inspect).toThrow(/Suite changed/);
  });

  it('compares exact cases and never converts unknown totals to zero', () => {
    const base = run('keyword');
    const improved = run();
    expect(compareRuns(base, improved)).toMatchObject({
      improvements: ['q11 missing evidence', 'q11 structured failure'],
      regressions: [], noRegression: true, costDeltaUsd: null,
    });
    expect(compareRuns(improved, base)).toMatchObject({
      regressions: ['q11 missing evidence', 'q11 structured failure'],
      inspect: ['q11'], noRegression: false,
    });
    const { spec, responses } = pilotInputs('scoped');
    const priced = (costUsd: number) => evaluateRun({ ...spec, costUsd }, responses);
    expect(compareRuns(priced(4), priced(3)).costDeltaUsd).toBe(-1);
    expect(() => priced(-1)).toThrow();
  });

  it('detects a missed planted defect and a keep on a failed researcher answer', () => {
    const { spec, responses } = pilotInputs('keyword');
    const keep = { decision: 'keep', issue: 'none', revision: null };
    Object.assign(batch(responses.seeded).rows[0]!, keep);
    Object.assign(batch(responses.challenge).rows[10]!, keep);
    const result = compareRuns(run('keyword'), evaluateRun(spec, responses));
    expect(result.noRegression).toBe(false);
    expect(result.regressions).toContain('r01 flaw kept');
    expect(result.regressions).toContain('q11 failed answer kept');
    expect(result.inspect).toContain('q11');
  });

  it('flags each lost evidence group even if every researcher answer still passes', () => {
    const { spec, responses } = pilotInputs('scoped');
    const reviews = batch(responses.challenge).rows;
    reviews[2]!.citations = ['p05'];
    reviews[10]!.citations = ['p11'];
    const partial = evaluateRun(spec, responses);
    expect(partial.summary).toMatchObject({ structuredPasses: 12, keepsMissingEvidence: 2, needsAttention: 2 });
    expect(compareRuns(run(), partial)).toMatchObject({
      noRegression: false, regressions: ['q03 keep missing p01', 'q11 keep missing p13'], inspect: ['q03', 'q11'],
    });
    reviews[10]!.citations = ['p13'];
    const swapped = evaluateRun(spec, responses);
    expect(compareRuns(partial, swapped)).toMatchObject({
      noRegression: false, regressions: ['q11 keep missing p11'], improvements: ['q11 keep missing p13'],
    });
    expect(diagnoseRuns([{ name: 'first', report: partial }, { name: 'next', report: swapped }]).issues[0])
      .toEqual({ id: 'q03', slice: 'food', problem: 'keep missing p01', runs: ['first', 'next'] });
  });

  it('detects a loss of seeded citation support when the diagnosis improves', () => {
    const { spec, responses } = pilotInputs('scoped');
    const review = batch(responses.seeded).rows[0]!;
    review.issue = 'scope';
    const wrong = evaluateRun(spec, responses);
    Object.assign(review, { issue: 'denominator', citations: ['p01'] });
    const unsupported = evaluateRun(spec, responses);
    expect(compareRuns(wrong, unsupported)).toMatchObject({
      noRegression: false, regressions: ['r01 unsupported diagnosis'], improvements: ['r01 diagnosis failure'],
    });
    expect(compareRuns(unsupported, wrong)).toMatchObject({
      noRegression: false, regressions: ['r01 diagnosis failure'], improvements: ['r01 unsupported diagnosis'],
    });
  });

  it('cannot improve by omitting a hard question, a critique or a control', () => {
    const { spec, responses } = pilotInputs('keyword');
    batch(responses.answers).rows.splice(10, 1);
    batch(responses.challenge).rows.splice(9, 2);
    batch(responses.challenge).packetId = challengePacket(spec.arm, responses.answers).packetId;
    batch(responses.seeded).rows.pop();
    const trimmed = evaluateRun(spec, responses);
    expect(compareRuns(run('keyword'), trimmed)).toMatchObject({
      noRegression: false, improvements: [],
      incomplete: ['q10 challenge','q11 answer','q11 challenge','r18 seeded review'],
    });
    expect(compareRuns(trimmed, run()).noRegression).toBe(false);
  });

  it('groups recurring problems and counts copied bundles once', () => {
    const base = run('keyword');
    const { spec, responses } = pilotInputs('keyword');
    batch(responses.seeded).rows.pop();
    const result = diagnoseRuns([
      { name: 'first', report: base }, { name: 'copy', report: base },
      { name: 'next', report: evaluateRun(spec, responses) },
    ]);
    expect(result.distinctInputs).toBe(2);
    expect(result.duplicates).toEqual(['copy']);
    expect(result.issues[0]).toMatchObject({ id: 'q11', problem: 'retrieval', runs: ['first', 'next'] });
    expect(result.issues[1]).toMatchObject({ id: 'r18', problem: 'missing', runs: ['next'] });
  });

  it('separates isolated runs, reading controls and changed suites', () => {
    const { spec, responses } = pilotInputs('scoped');
    function split(packets: ReturnType<typeof isolate>, response: unknown) {
      return packets.map(p => ({ packetId: p.packetId, rows: batch(response).rows.filter(r => r.id === p.cases[0]!.id) }));
    }
    const answers = split(isolate(gatherPacket('scoped')), responses.answers);
    const isolated = evaluateRun(spec, {
      answers, seeded: split(isolate(reviewPacket('doughnut')), responses.seeded),
      challenge: split(isolate(challengePacket('scoped', answers)), responses.challenge),
    });
    expect(isolated.summary).toEqual(run().summary);
    expect(() => evaluateRun(spec, { ...responses, answers })).toThrow(/isolated/);
    expect(() => compareRuns(run(), isolated)).toThrow(/Incomparable/);
    expect(() => compareRuns(run(), { ...run(), suiteId: 'other' })).toThrow(/Incomparable/);
    const control = evaluateRun({ ...spec, arm: 'reading' }, { answers: [], seeded: [], challenge: [] });
    expect(control.summary.retrievedAll).toBeNull();
    expect(() => compareRuns(isolated, control)).toThrow(/Incomparable/);
  });
});
