import { linkSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { challengePacket } from './challenge.js';
import { finding, gatherPacket } from './gather.js';
import { readRows } from './packets.js';
import { reviewPacket, reviewRow } from './review.js';
import { digest, evaluateRun, runSpec, scoringVersion, suiteId, type Responses, type RunSpec } from './experiments.js';

const file = z.string().regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.json$/).max(160);
const manifest = runSpec.extend({ answers: file, seeded: file, challenge: file });
const nameSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'Use a lowercase run name with letters, digits, - or _');
const inputLimit = 256 * 1024;

export function read(path: string, max = inputLimit): unknown {
  const info = statSync(path);
  if (!info.isFile() || info.size > max) throw new Error('Expected a bounded JSON file at ' + path);
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function loadManifest(path: string) {
  const { answers, seeded, challenge, ...spec } = manifest.parse(read(path));
  const folder = dirname(realpathSync(path));
  function load(name: string) {
    const src = realpathSync(join(folder, name));
    if (dirname(src) !== folder) throw new Error('Response files must be beside the manifest');
    return read(src);
  }
  return { spec, responses: { answers: load(answers), seeded: load(seeded), challenge: load(challenge) } };
}

export function pilotInputs(arm: 'keyword' | 'scoped') {
  const reviewer = arm === 'keyword' ? 'general' : 'doughnut';
  const load = (name: string) => read(fileURLToPath(new URL('./pilot/' + name + '.json', import.meta.url)));
  const spec: RunSpec = {
    arm, reviewer, revision: 'pilot-2026-12-23',
    researcherModel: 'unrecorded', reviewerModel: 'unrecorded',
  };
  return { spec, responses: {
    answers: load('response-' + arm), seeded: load('response-' + reviewer), challenge: load('check-' + arm),
  } };
}

export interface RunInput { spec: RunSpec; responses: Responses }

function snapshot(name: string, { spec, responses }: RunInput) {
  const report = evaluateRun(spec, responses);
  const issued = {
    gather: gatherPacket(spec.arm), review: reviewPacket(spec.reviewer),
    challenge: challengePacket(spec.arm, responses.answers),
  };
  const data = { version: 2 as const, scoringVersion, name, recordedAt: new Date().toISOString(), report, responses, issued };
  return { ...data, checksum: digest(data) };
}

type Current = ReturnType<typeof snapshot>;
type Snapshot = Current | (Omit<Current, 'version' | 'scoringVersion' | 'issued'> & { version: 1 });

function verify(saved: Snapshot) {
  const { report, responses } = saved;
  if (report.suiteId !== suiteId() || (saved.version === 1 ? 1 : saved.scoringVersion) !== scoringVersion) {
    throw new Error('Suite changed. Replay at the original revision.');
  }
  if (digest(responses) !== report.inputId) throw new Error('Damaged response bundle');
  if (saved.version === 1) return; // Original format stored only the three packet hashes.
  const { issued } = saved;
  for (const stage of ['gather', 'review', 'challenge'] as const) {
    const { packetId, ...payload } = issued[stage];
    if (digest(payload) !== packetId || report.packets[stage] !== packetId) throw new Error('Damaged packet ' + stage);
  }
  readRows(responses.answers, issued.gather, finding);
  readRows(responses.seeded, issued.review, reviewRow);
  readRows(responses.challenge, issued.challenge, reviewRow);
}

function brief({ name, recordedAt, report }: Snapshot) {
  const { spec, suiteId, inputId, mode, summary } = report;
  return { name, recordedAt, spec, suiteId, inputId, mode, summary };
}

/** One file per run. Publish a complete snapshot with an exclusive link even when two jobs race. */
export class ExperimentStore {
  constructor(private readonly root = resolve('output/research-experiments')) {}

  private path(name: string) {
    return join(this.root, nameSchema.parse(name) + '.json');
  }

  private load(name: string) {
    const saved = read(this.path(name), inputLimit * 4) as Snapshot;
    const { checksum, ...data } = saved;
    if ((data.version !== 1 && data.version !== 2) || data.name !== name || digest(data) !== checksum) {
      throw new Error('Damaged or renamed experiment ' + name);
    }
    return saved;
  }

  private append(name: string, input: RunInput) {
    const path = this.path(name);
    const saved = snapshot(name, input);
    const content = JSON.stringify(saved);
    if (Buffer.byteLength(content) > inputLimit * 4) throw new Error('Experiment exceeds 1 MiB');
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    const staging = join(this.root, '.' + randomUUID());
    writeFileSync(staging, content, { flag: 'wx', mode: 0o600 });
    try {
      linkSync(staging, path);
    } finally {
      unlinkSync(staging);
    }
    return brief(saved);
  }

  record(name: string, input: RunInput) {
    if (name.startsWith('pilot-')) throw new Error('The pilot- prefix is reserved');
    return this.append(name, input);
  }

  pilot(arm: 'keyword' | 'scoped') {
    const name = 'pilot-' + arm;
    const input = pilotInputs(arm);
    try {
      return this.append(name, input);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const existing = this.replay(name);
      if (digest(existing.report) !== digest(evaluateRun(input.spec, input.responses))) {
        throw new Error('Recorded pilot differs from bundled pilot. Preserve this history and use a fresh directory.');
      }
      return brief(existing);
    }
  }

  history() {
    try {
      return readdirSync(this.root).filter(f => f.endsWith('.json'))
        .map(f => brief(this.load(f.slice(0, -5))))
        .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.name.localeCompare(b.name));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT' && (err as NodeJS.ErrnoException).path === this.root) return [];
      throw err;
    }
  }

  replay(name: string) {
    return this.inspect(name);
  }

  // Strict by default. Only a changed packet generator allows a caller to opt
  // into reading old scores. Never fall back on scoring or validation errors.
  inspect(name: string, warn?: (message: string) => void) {
    const saved = this.load(name);
    verify(saved);
    const { packets, spec } = saved.report;
    // Challenge generation validates the original answers against the gather
    // packet, so check that packet first and short-circuit on a mismatch.
    if (packets.gather !== gatherPacket(spec.arm).packetId ||
        packets.review !== reviewPacket(spec.reviewer).packetId ||
        packets.challenge !== challengePacket(spec.arm, saved.responses.answers).packetId) {
      const message = name + ': packet generator changed. Cannot replay at this revision.';
      if (!warn) throw new Error(message);
      warn(message + ' Using saved scores from ' + spec.revision + ' (scoring version ' + scoringVersion + ').');
      return saved;
    }
    const current = evaluateRun(spec, saved.responses);
    if (digest(current) !== digest(saved.report)) throw new Error('Scoring drift. Replay at the original revision.');
    return saved;
  }
}
