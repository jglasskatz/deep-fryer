---
title: Evidence gathering for Doughnut portraits and policy studies
repo: deep-fryer
status: draft
owner: Codex
created: 2026-12-23
nodes: ["research-evidence-lab", "shared-contract", "research-verify-gate", "policy-analysis", "dimension-researcher"]
ticket_prefix: lab
---

# Which evidence changes the answer?

Extend the [strategy measurement protocol](../measurement.md) and SPEC §8 with a reproducible test of source selection. The first question is whether a researcher given a fixed reading budget can find the *right* number, preserve a conflicting result and decline a causal claim. A citation that happens to contain a number can still refer to a different population.

**Scope.** Use the existing research package and offline test suite. The first experiment is isolated from worker execution, billing, stored findings, approval and publication. The remaining cards describe experiments and proposed product changes. No default strategy, production prompt or public portrait changes here. The existing cfg cards still own configurability and provisioning.

**Decision rule.** Keep the current worker until a candidate improves supported answers on unseen tasks without adding fabricated citations, false causal claims or worse gap detection. Report differences by task, budget and failure type. A better score on this public set only justifies a holdout trial.

**Current work.** [Pilot results and replay guide](../research-lab.md). The two building cards are implemented on the review branch. The remaining eight are planned. Start editorial review (lab-09) in parallel with holdout design (lab-02) and receipt capture (lab-03).

## Cards

## lab-01 Reproduce evidence failures in a fixed, offline research environment
<!-- keel:status=building -->
<!-- keel:ticket={"id":"lab-01","scopes":["packages/research/src/lab","scripts/research-lab.ts","package.json","architecture/data.ts","docs/measurement.md","docs/research-lab.md","docs/design/research-evidence-lab.md"]} -->
<!-- keel:who=Codex -->

**P0 · Research measurement.** Pair social and ecological indicators with policy cases from the same places. Include distractors, duplicated upstream evidence, contradictory endpoints and questions that should remain unanswered. Compare keyword retrieval with a scope-aware search at the same passage budget. Supply the required evidence directly as a reading control. Separate the answer key from the model packet.

**Acceptance check: A01.** A clean checkout can reproduce both retrieval arms and score external responses without credentials or a database. Tests fail on omitted tasks, unsupported inferences, invented or inaccessible citations, wrong units and lost conflicting evidence. Record sources, observed results and limits.

**Evidence**

- [Researcher runs and review responses](../../packages/research/src/lab/pilot) and [offline regression tests](../../packages/research/src/lab/lab.test.ts). The scope-aware run recovered the missing independent study on q11.

## lab-02 Establish a private, independently adjudicated comparison set
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"lab-02","scopes":["docs/research-lab.md","packages/research/src/lab"]} -->

**P0 · Calibration.** Depends on lab-01. A subject reviewer and a second reviewer independently label an unseen sample stratified by ring, jurisdiction, source format and answerability. Include translated material, weak data availability and spillovers. Store licensed texts and labels outside the public repo and search index. Keep a versioned disagreement log and a public manifest of counts only.

**Acceptance check: A02.** Every task has a dated locator, scope, allowed interpretation and explicit exclusion reason. Report agreement before reconciliation, unresolved cases, contamination checks and label version. Freeze the split before comparing methods. Include plausible errors that survived the existing verifier, and use one case per reader session to avoid giving away closely related answers.

## lab-03 Replay worker searches with a fixed budget and evidence trail
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"lab-03","scopes":["apps/worker/src/research-audit.ts","apps/worker/src/tasks","packages/research/src/measure.ts","scripts/measure-strategies.ts"]} -->

**P0 · Instrumentation.** Depends on lab-01. Convert redacted tool receipts into a chronological record of query, ranked candidates, opens, exclusion reasons, capture hash, original publisher, tokens and cost. Reuse the egress policy and immutable exhibits. Keep credentials, user queries and tenant content out of fixtures.

**Acceptance check: A03.** Replaying one indicator run and one policy run offline reproduces the same opened passages. A failed fetch, a duplicate and an unpriced model remain visible. No network, tenant writes or additional provider spend on replay.

## lab-04 Test source selection for indicators before increasing model spend
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"lab-04","scopes":["packages/research/src/strategies.ts","packages/research/src/plan.ts","packages/civic-data/src","scripts/eval-california-golden.ts"]} -->

**P1 · Portraits.** Depends on lab-02 and lab-03. Test a versioned opt-in strategy that resolves the denominator, year and geographic boundary first, checks the relevant civic table, then searches missing fields within existing tier and scale rules. Preserve margins of error, suppressed cells and the distinction between estimates, targets and observations.

**Acceptance check: A04.** Run the blocked-source California benchmark and holdout at equal cost, including paired city/county cases and an allowed regional fallback. Report verified yield, construct errors, missed primaries, coverage and cost. Reject leaked runs and never edit frozen strategy versions.

## lab-05 Test disconfirming searches for policy effects
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"lab-05","scopes":["packages/core/src/policy-impact-graph.ts","apps/worker/src/policy-evidence.ts","apps/worker/src/tasks","scripts/policy-study.test.mjs"]} -->

**P1 · Policy analysis.** Depends on lab-02 and lab-03. Reserve part of the existing budget for amendments, null results, implementation gaps, distribution and displacement. Link estimates by endpoint, observation window, population, comparator and upstream study. Preserve conflicting estimates individually.

**Acceptance check: A05.** Replay the ten NYC and Santa Cruz policy cases plus holdouts. Separate no demonstrated change from unknown. An output cannot move a welfare wedge, a forecast cannot become an observation, and repeating a study cannot confer independent confirmation. Record incremental cost and contrary evidence missed.

## lab-06 Recover evidence lost between discovery, synthesis and verification
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"lab-06","scopes":["packages/research/src/triage","apps/worker/src/archived-exhibits.ts","packages/research/src/verify.ts","apps/web/lib/review-data.ts"]} -->

**P1 · Review.** Depends on lab-03. Compare passing precise source windows and table headings with passing summaries. Preserve the independent verifier's blindness to researcher reasoning. Treat inaccessible evidence, a nearby number and a supported claim as separate states.

**Acceptance check: A06.** Trace each failure to retrieval, reading or handoff using the same evidence. Mutating the year, geography, sign or denominator triggers review. No heuristic clears an existing verifier flag. Measure false passes against human labels.

## lab-07 Measure repeatability, selection bias and cost before rollout
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"lab-07","scopes":["scripts/measure-strategies.ts","packages/research/src/eval-labels.ts","docs/strategy-findings.md"]} -->

**P2 · Decision.** Depends on lab-04, lab-05 and lab-06. Pin provider versions, prices, token caps and verification policy. Pair repeated trials, reverse source ordering, remove one intervention at a time and separate web drift from model variation. Cross general and Doughnut review with access to independent search, include a no-review control and count both corrections and new errors introduced in rewrites. Obtain a spending ceiling before running paid trials.

**Acceptance check: A07.** Report paired wins, losses, missing responses, uncertainty clustered by study or place, adverse outcomes, wall time and dollars per supported answer. Document a keep, revise or retire decision per strategy, with a rollback path and a named human decision before defaults change.

## lab-08 Refresh disputed cases without rewriting history
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"lab-08","scopes":["docs/research-lab.md","scripts/research-verify.ts","packages/research/src/eval-labels.ts"]} -->

**P2 · Maintenance.** Depends on lab-02. Triage revised agency series, superseded law, inaccessible exhibits and reviewer reversals. Record publication, effective and observation dates separately. Retain each earlier as-of answer and its evidence hash.

**Acceptance check: A08.** A paired amendment case changes only after the operative date. Refreshing a label preserves reproducibility of both historical runs and never changes an approved portrait.

## lab-09 Review the six NYC congestion pricing statements
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"lab-09","scopes":["site/data/portraits.json","scripts/research-overlays.test.mjs","research/policy-study-2026-10-26/qa"]} -->

**P0 · Editorial review, independent of the infrastructure work.** At baseline 06c8b16 the city and all five boroughs repeat the same unqualified 22% PM2.5 reduction in their air pollution actions. Trace those occurrences to their shared source. Compare the [six-month daily maximum estimate](https://www.nature.com/articles/s44407-025-00037-2) with [NYC Health's annual evaluation](https://a816-dohbesp.nyc.gov/IndicatorPublic/data-features/congestion-pricing-report/). Check the separate revenue claim against legal authority.

**Acceptance check: A09.** A reviewer checks all six occurrences, distinguishes endpoints, dates, geography and uncertainty, and records a disposition for the revenue clause. Route proposed copy through the existing review and snapshot process. Preserve the historical evidence, approvals and measured annual indicator.

## lab-10 Test an independent Doughnut reviewer against plausible mistakes
<!-- keel:status=building -->
<!-- keel:ticket={"id":"lab-10","scopes":["packages/research/src/lab","scripts/research-lab.ts","docs/research-lab.md","docs/design/research-evidence-lab.md","architecture/data.ts"]} -->
<!-- keel:who=Codex -->

**P0 · Research measurement.** Extends lab-01. Can the evidence be correct while the answer is wrong for this slice? Give a second reader the question, finding, framework context and exhibits, with no transcript, answer key or previous verdict. Compare ordinary source checking and a Doughnut-specific challenge on matched inputs. Include well-bounded claims so indiscriminate rejection loses.

**Acceptance check: A10.** Record challenges caught, valid findings challenged, uncertain or missing decisions, supporting evidence and diagnoses. Exercise geography, denominator, social shortfall versus ecological overshoot, causal attribution, unsupported spillovers and contradictory results. Keep an explicit route to correct or seek evidence. A review is advisory and cannot publish, clear a verifier flag or edit a score.

**Evidence**

- [Seeded review and live answer handoff](../research-lab.md#results-and-limits). Both prompts caught all ten seeded defects without challenging the eight bounded answers. The independent review of the keyword run flagged q11. No strategy change is justified by this sample alone.
