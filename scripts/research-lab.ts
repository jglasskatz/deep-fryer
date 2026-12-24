import { readFileSync, statSync } from 'node:fs';
import { isolate, type packet } from '../packages/research/src/lab/packets.js';
import { arms, gatherPacket, retrievalReport, scoreGather } from '../packages/research/src/lab/gather.js';
import { reviewers, reviewPacket, scoreReview } from '../packages/research/src/lab/review.js';
import { challengePacket, inspectChallenge } from '../packages/research/src/lab/challenge.js';

function choice<T extends string>(choices: readonly T[], name: string | undefined) {
  const value = choices.find(x => x === name);
  if (!value) throw new Error('Choose one of ' + choices.join(', '));
  return value;
}

function read(path: string): unknown {
  const file = statSync(path);
  if (!file.isFile() || file.size > 256 * 1024) throw new Error('Expected a JSON file of at most 256 KiB');
  return JSON.parse(readFileSync(path, 'utf8'));
}

function run(args: string[]) {
  const single = args.at(-1) === '--isolate';
  if (single) args.pop();
  const emit = (p: ReturnType<typeof packet>) => single ? isolate(p) : p;
  const [mode, name, input, review] = args;
  if (single && args.length !== (mode === 'challenge' ? 3 : 2)) throw new Error('Use --isolate only when generating packets');
  if (args.length === 0) return [retrievalReport('keyword'), retrievalReport('scoped')];
  if (mode === 'gather' && (args.length === 2 || args.length === 3)) {
    const arm = choice(arms, name);
    return input === undefined ? emit(gatherPacket(arm)) : scoreGather(arm, read(input));
  }
  if (mode === 'review' && (args.length === 2 || args.length === 3)) {
    const reviewer = choice(reviewers, name);
    return input === undefined ? emit(reviewPacket(reviewer)) : scoreReview(reviewer, read(input));
  }
  if (mode === 'challenge' && (args.length === 3 || args.length === 4)) {
    const arm = choice(arms, name);
    const answers = read(input!);
    return review === undefined ? emit(challengePacket(arm, answers)) : inspectChallenge(arm, answers, read(review));
  }
  throw new Error('See docs/research-lab.md for gather, review and challenge commands');
}

try {
  console.log(JSON.stringify(run(process.argv.slice(2)), null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Research lab failed');
  process.exitCode = 1;
}
