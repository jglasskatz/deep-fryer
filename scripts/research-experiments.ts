import { compareRuns, diagnoseRuns } from '../packages/research/src/lab/experiments.js';
import { ExperimentStore, loadManifest, read } from '../packages/research/src/lab/experiments-store.js';
import { holdout } from '../packages/research/src/lab/experiments-holdout.js';

const store = new ExperimentStore();
const inspect = (name: string) => store.inspect(name, message => console.warn('Warning:', message));

function run(args: string[]) {
  const [command, first, second] = args;
  if (command === 'holdout' && first && second && (args.length === 3 || args.length === 4)) {
    return holdout(read(first), second, args[3] === undefined ? undefined : read(args[3]));
  }
  if (command === 'pilot' && args.length === 1) {
    const baseline = store.pilot('keyword');
    const candidate = store.pilot('scoped');
    return { runs: [baseline.name, candidate.name], comparison: compareRuns(
      store.replay(baseline.name).report, store.replay(candidate.name).report,
    ) };
  }
  if (command === 'diagnose') return diagnoseRuns(args.slice(1).map(inspect));
  if (command === 'history' && args.length === 1) return store.history();
  if (command === 'record' && first && second && args.length === 3) return store.record(first, loadManifest(second));
  if (command === 'show' && first && args.length === 2) return inspect(first);
  if ((command === 'check' || command === 'compare') && first && second && args.length === 3) {
    const result = compareRuns(inspect(first).report, inspect(second).report);
    if (command === 'check' && !result.noRegression) process.exitCode = 1;
    return { runs: [first, second], ...result };
  }
  throw new Error('Expected pilot | holdout SUITE general|doughnut [RESPONSES] | history | diagnose RUN RUN... | record NAME MANIFEST | show NAME | compare BASE CANDIDATE | check BASE CANDIDATE');
}

try {
  console.log(JSON.stringify(run(process.argv.slice(2)), null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid experiment');
  process.exitCode = 2;
}
