# Compare research changes over time

Start at the repository root after installing the pinned workspace dependencies. The registry replays supplied responses against the [evidence lab](research-lab.md). It uses no database, network, model keys or production workers.

## First run

```sh
pnpm -s research:experiments pilot
pnpm -s research:experiments history
pnpm -s research:experiments diagnose pilot-keyword pilot-scoped
pnpm -s research:experiments check pilot-keyword pilot-scoped
```

The pilot saves both reference runs and can be repeated. In the bundled sample only q11 changed. The scoped retriever found the missing NYC Health evaluation, and the answer then distinguished two different pollution outcomes. Both seeded review strategies caught the ten planted defects. The pilot changes retrieval and seeded review together. It demonstrates the workflow. Use one change per trial to estimate what helped.

Scoring version 2 checks the evidence cited by readers who keep a researcher's answer. If you already ran the pilot under scoring version 1, archive the old `output/research-experiments/` directory before running the commands above. The original response files still work. Compare only runs scored under the same version.

## Run a controlled comparison

1. State a hypothesis before collecting answers. For example, a second search for contrary evidence should reduce unsupported conclusions without increasing challenges to valid answers. Pick a baseline, cost ceiling, fixed model versions, evidence budget and isolation mode.
2. Generate packets for one condition. Give each array element to a fresh reader without the repository, answer key, other cases or outside tools. Save the returned JSON objects together as an array in the indicated file. The two review steps use independent readers who have never seen the researcher's reasoning. Keep the same process for both conditions.
3. Register each condition under a new name. Inspect every regression and disputed claim. Reproduce recurring issues on independently reviewed, unseen examples before changing worker defaults.

```sh
mkdir -p output/trial-a
pnpm -s research:lab gather scoped --isolate > output/trial-a/questions.json
pnpm -s research:lab review doughnut --isolate > output/trial-a/controls.json
# Collect answers.json from questions and seeded.json from controls.
pnpm -s research:lab challenge scoped output/trial-a/answers.json --isolate > output/trial-a/review.json
# Collect challenge.json from the independent readers of review.json.
```

Save a manifest beside those responses as `output/trial-a/run.json`. Supply the actual code or prompt revision and both model versions. Use null for unknown cost or duration. Totals cover all three stages, including retries. Use a common reviewer model for the two review stages in a run. The reviewer field selects the seeded instruction only. The independent review of actual answers always uses the Doughnut instruction.

```json
{
  "arm": "scoped",
  "reviewer": "doughnut",
  "researcherModel": "your-researcher-version",
  "reviewerModel": "your-reviewer-version",
  "revision": "your-revision",
  "costUsd": null,
  "elapsedSeconds": null,
  "answers": "answers.json",
  "seeded": "seeded.json",
  "challenge": "challenge.json"
}
```

Choose keyword, scoped or reading for arm and general or doughnut for reviewer. The reading control receives the required evidence directly and can only be compared with another reading control. Batch and isolated runs are kept separate. To compare against either bundled pilot use batch packets throughout, omitting the isolation flag and returning one response object per stage. For new comparisons prefer two isolated runs.

```sh
pnpm -s research:experiments record trial-a output/trial-a/run.json
# Repeat with the second condition under output/trial-b.
pnpm -s research:experiments record trial-b output/trial-b/run.json
pnpm -s research:experiments compare trial-a trial-b
pnpm -s research:experiments diagnose trial-a trial-b
pnpm -s research:experiments show trial-b
pnpm -s research:experiments check trial-a trial-b
```

## Decide what to fix

- **compare** reports changes by case and failure type. A single question can appear under both retrieval and answer quality. Do not add those counts. Cost and time deltas are candidate minus baseline and remain null when either observation is unavailable.
- **diagnose** groups recurring issues by question and dimension over two or more comparable runs. Exact duplicate input bundles count once. This is a debugging queue. Repeated answers to one question do not establish statistical independence.
- **show** opens a saved run and displays the structured checks, prose, citations and proposed revisions. A valid structured answer can still overstate a local policy effect. Read items in the inspect list and spot-check accepted answers against the underlying documents.
- **check** exits 0 for no observed regression, 1 for any regression or missing row in either run, and 2 for invalid input, incompatible conditions or scoring drift. It catches new evidence loss, structured failures, invalid citations, reviewer acceptance of a failed answer, missed seeded defects and false challenges. Strength elsewhere cannot cancel a regression. Missing rows stay visible and earn no improvement. Two identical or equally poor runs can pass a relative check. A green result never approves a claim or deploys a strategy.

When reviewing an actual research answer, a reader who chooses **keep** must cite at least one passage from each required evidence group, including the limiting evidence for a gap. Either county table supports the permit count in q08. The synthesis in q11 requires both studies. A reviewer who cites only the first study triggers `q11 keep missing p13` even when the researcher cited both. The report lists omitted groups under `missingKeepEvidence` and counts affected answers once under `keepsMissingEvidence`. Each newly missing group fails the comparison. A challenge can cite a single counterexample. All citations must come from the relevant case.

For seeded reviews, the comparison tracks the diagnosis and its supporting citations separately. Fixing the diagnosis while dropping required evidence still fails the check.

## Keep results reproducible

The registry creates one write-once JSON snapshot per run under ignored `output/research-experiments/`. New snapshots bind the scoring version, metadata, issued packets and their hashes, raw responses, a digest of the suite including reference labels and framework context, a separate input digest and a checksum. Rerunning the pilot reuses matching files. Names use lowercase letters, digits, hyphens or underscores, with the pilot- prefix reserved. Response files are limited to 256 KiB each.

History lists stored summaries. Replay rejects mismatched checksums, changed suites and changed scoring outcomes. Checksums detect accidental changes and do not prove authorship. Preserve the original checkout and the directory together. A fresh CI checkout needs both snapshots restored or both conditions recorded in that job. When an adjudicated label changes, archive the prior results and repeat both conditions on the new suite. Do not mix evaluation history with production records or commit response files containing private material.

### Compare across revisions

Record the baseline at the revision that generated its packets. Change the prompt or retriever, collect fresh responses and record a second name at the new revision. Keep the suite, scoring rules, isolation mode and reading control fixed. Use the same registry directory, then run `pnpm -s research:experiments check trial-a trial-b`. The same procedure works for `compare`, `diagnose` and `show`.

When the generator produces the same packets, these commands replay and reject scoring differences. When the generator changes, they warn on stderr and use the original scores after checking the snapshot checksum, response digest, scoring version and suite digest. New snapshots also verify response membership against archived packets. Legacy version 1 snapshots retain only packet hashes and use scoring version 1. To reproduce a score, run `show` at the original revision. Bump `scoringVersion` in `experiments.ts` whenever scoring semantics change, then collect both conditions again.

## Grow a private adversarial holdout

1. In Research evaluation, open a **New correction** the verifier passed. Include some approved results from the same dimensions to measure needless challenges. Treat these decisions as leads. An edit might only change wording.
2. Have two people independently check each claim against dated public evidence and the relevant Doughnut boundary. Reconcile the underlying measurement, interpretation, defensible issues and minimum supporting passages. Set aside cases where the evidence cannot settle the disagreement. Keep the adjudication record private and separate.
3. In a restricted folder, write fresh questions, claims and short normalized source records. Remove account information, identifiers, links with tokens, reviewer notes and hints about the expected verdict. The parser rejects extra fields and UUIDs. A person must still inspect free text. Keep related examples from the same source together and out of prompt tuning.
4. Freeze the suite. Run both reviewers on the same cases in fresh contexts. Send only one packet at a time. Never give a reader the suite, another answer, score report or repository. Save returned objects as an array per condition. Retain the suite, outputs, code revision and reader versions privately. The holdout command reads local files only and writes JSON to stdout.
5. Compare scores for the same suite ID. Read the proposed corrections and inspect disputed citations manually. If the instructions change in response to a case, move that case into development and draw fresh held-out cases for the next comparison.

Save this synthetic demonstration as `output/private/suite.json` after creating the directory. Replace it with unseen material before measuring a change.

```json
{
  "cases": [
    {
      "dimension": "energy",
      "question": "How did the median energy burden for low-income households in the city compare with the framework reference in 2024?",
      "claim": "At 8% of household income the burden is above the 6% reference, indicating a shortfall in affordability.",
      "passages": [
        {"source": "Synthetic city survey", "locator": "Table 1", "text": "In 2024 the median energy burden for low-income households in this city was 8% of household income."}
      ],
      "issues": ["none"],
      "required": [1]
    },
    {
      "dimension": "air-pollution",
      "question": "What was the 2024 citywide annual average PM2.5 concentration?",
      "claim": "The annual average was 15 µg/m³.",
      "passages": [
        {"source": "Synthetic air report", "locator": "Table 1", "text": "The highest citywide daily PM2.5 in 2024 was 15 µg/m³."},
        {"source": "Synthetic air report", "locator": "Table 2", "text": "The citywide annual mean PM2.5 in 2024 was 8 µg/m³."}
      ],
      "issues": ["proxy", "period"],
      "required": [1, 2]
    }
  ]
}
```

```sh
for reviewer in general doughnut; do
  pnpm -s research:experiments holdout output/private/suite.json "$reviewer" > "output/private/$reviewer-packets.json"
done
# Collect independent responses for each condition, then grade them.
for reviewer in general doughnut; do
  pnpm -s research:experiments holdout output/private/suite.json "$reviewer" "output/private/$reviewer-responses.json" > "output/private/$reviewer-scores.json"
done
```

Use any framework dimension slug. Each suite needs 2–100 distinct cases including at least one valid control and one defect. Provide 1–8 passages per case. Each required number is a one-based passage position and **all** listed positions must be cited. Choose up to four distinct positions. Use `none` alone for a control. For defects give up to four **alternative** acceptable diagnoses from scope, period, denominator, unit, direction, threshold, proxy, causality, conflict, independence and spillover. Case and citation IDs are generated locally. Every input file is limited to 256 KiB.

A pass requires an accepted diagnosis and all required citations with no foreign references. Missed defects include wrong diagnoses, omissions, uncertainty and citation failures on flawed claims. False keeps and false challenges count only explicit decisions. Invalid citations count responses that cite foreign passages. Missing evidence counts responses lacking a required passage. These categories overlap. The report cannot determine whether free-text reasoning or a proposed revision is sound.
