# Does the evidence answer the Doughnut question?

**Pilot, 23 December 2026 · [Keel cards lab-01 and lab-10](design/research-evidence-lab.md)**

The most useful change in this pilot was giving an independent reviewer a chance to find evidence the researcher missed. A generic accuracy check and a Doughnut-specific challenge tied on the seeded cases. Keep both for a harder comparison before changing any worker or review default.

## What changed the answer

A researcher asked about congestion pricing in Manhattan found a [journal article](https://www.nature.com/articles/s44407-025-00037-2) and [Cornell's account of it](https://news.cornell.edu/stories/2025/12/congestion-pricing-improved-air-quality-nyc-and-suburbs). Both describe one study. The researcher correctly declined to infer the result of an independent evaluation from those two records. A second search supplied the [NYC Health evaluation](https://a816-dohbesp.nyc.gov/IndicatorPublic/data-features/congestion-pricing-report/). The reviewer flagged the omission and requested this distinction.

| Evidence | Supported reading | Inference to reject |
| --- | --- | --- |
| Fraser et al., Results and Fig. 1 | Average daily PM2.5 peaks inside the zone were estimated to be 22% lower in January–June 2025 than in a modeled scenario without the toll. | A 22% decrease in annual exposure for all New Yorkers |
| NYC Health, Conclusions | The controlled 2025 versus 2024 analysis found no significant attributable neighborhood pollution difference within the zone. | A proven zero effect, or a direct refutation of a different endpoint |
| [NYC annual mean, row 979167](https://data.cityofnewyork.us/resource/c3uy-2p5r.json?unique_id=979167) | Citywide mean PM2.5 was about 6.26 µg/m³ in 2024, above the framework reference of 5. | Evidence that the 2025 program achieved the annual air boundary |

**Suggested copy for review.** One study estimated lower daily pollution peaks in the toll zone during the first six months. A city evaluation covering the year found no significant neighborhood pollution change attributable to the program. A change in annual exposure remains uncertain on this evidence.

Six action items in the city and borough portraits share the abbreviated 22% claim. [lab-09](design/research-evidence-lab.md#lab-09-review-the-six-nyc-congestion-pricing-statements) tracks the editorial review. No published indicator or action was edited.

## Results and limits

Six fresh agent contexts each received one batch with no scorer, other agent history or verdicts. Two acted as researchers, two reviewed their outputs, and two independently rated seeded claims. Each received only its normalized evidence packet and instructions to use records from the relevant case. These were separate invocations of the same assistant family. The seed rubric was defined before review. On inspection, two housing cases (r03 and r12) were updated to accept either county table reporting 103 permits. This changed no pilot verdict. The [six response files](../packages/research/src/lab/pilot) preserve the outputs and packet hashes. They include errors on purpose.

| Fixed pilot | Result | What the score means |
| --- | --- | --- |
| Keyword overlap | 11/12 complete, 12/13 required evidence groups, 11/12 structured answers passed | Two passages per question. The missing group was NYC Health in q11. |
| Scope and source reranking | 12/12 complete, 13/13 groups, 12/12 structured answers passed | Same two-passage budget. Both researchers correctly left both evidence gaps open. |
| Review of researcher answers | Keyword q11 challenged, no other challenges across the two batches | The reviewer saw a second retrieval pass. A missing result or deterministic failure still requires attention even if the reviewer accepts the answer. |
| General fact-check | 10/10 defects challenged with an accepted diagnosis and required evidence, 0/8 sound claims challenged | No uncertain or omitted decisions. Four citations beyond the minimum evidence. |
| Doughnut challenge | 10/10 defects challenged with an accepted diagnosis and required evidence, 0/8 sound claims challenged | Same records, targets, issue list and output format. Only the review instruction changed. Four citations beyond the minimum evidence. |

**Interpret cautiously.** These are public regression examples, manually normalized by an agent, with provisional labels. This is one run per condition. The same batch exposed related questions to each reader. Instructions and citation checks constrain cross-case use, but cannot prevent clues. Both review prompts already expose the framework and possible defects. A tie at this ceiling cannot establish equivalence. There is no human accuracy estimate, provider comparison, dollar estimate or evidence of a general gain on live searches. The experiment changes multiple retrieval features together. It cannot isolate the impact of one feature.

The model sees short records instead of archived pages. The machine checks exact structured answers, permissible evidence and rubric categories. It cannot validate free prose, detect every misleading emphasis or certify a rewrite. Review the text. Keep human adjudication, archived-source verification, and the [campaign measurements](measurement.md) in place.

## Compare the next version

[Save named experiments and test for regressions](research-experiments.md). The staff [research evaluation and city planning guide](city-action-plan.md) explains how an editor can identify mistakes worth turning into a new test.

## Reproduce and extend

From the repo root with the pinned pnpm and dependencies installed, these commands run locally. The lab never opens URLs, invokes a provider, queues jobs or changes review status.

```sh
pnpm -s research:lab
pnpm --filter @deep-fryer/research exec vitest run src/lab/lab.test.ts
pilot=packages/research/src/lab/pilot
pnpm -s research:lab gather keyword "$pilot/response-keyword.json"
pnpm -s research:lab gather scoped "$pilot/response-scoped.json"
pnpm -s research:lab review general "$pilot/response-general.json"
pnpm -s research:lab review doughnut "$pilot/response-doughnut.json"
pnpm -s research:lab challenge keyword "$pilot/response-keyword.json" "$pilot/check-keyword.json"
pnpm -s research:lab challenge scoped "$pilot/response-scoped.json" "$pilot/check-scoped.json"
```

For a new trial, generate the packets below. Send **one array element at a time** to a fresh reader without the repo, search access or other cases. Collect the returned JSON objects in an array. Each response has a packetId and a rows array. Put responses under ignored output/ and never commit private material.

```sh
mkdir -p output
pnpm -s research:lab gather scoped --isolate > output/questions.json
pnpm -s research:lab review doughnut --isolate > output/seeded.json
# After collecting responses in output/answers.json and output/seeded-reviews.json
pnpm -s research:lab gather scoped output/answers.json
pnpm -s research:lab review doughnut output/seeded-reviews.json
pnpm -s research:lab challenge scoped output/answers.json --isolate > output/review.json
# Give the new packets to independent readers, then collect their decisions
pnpm -s research:lab challenge scoped output/answers.json output/reviews.json
```

Omit `--isolate` to reproduce the original batch format. The packet digest detects input drift and mismatched runs. It does not authenticate a reviewer. Unknown IDs, repeated rows, invalid shapes and stale packets fail validation. Missing rows count against the planned denominator. Scores are diagnostics, so inspect the report even on exit 0. Run the regression tests for pass/fail assertions.

- **gather** uses [13 records](../packages/research/src/lab/corpus.ts) and [12 questions](../packages/research/src/lab/gather.ts). Keyword counts distinct overlapping words of at least three alphanumeric characters. Scoped adds three points each for exact place and observation year, one for a table or study, and reserves a second study from another upstream for an explicit comparison. These are heuristic weights. The reading control supplies required passages directly to separate interpretation errors from retrieval failures. It is excluded from retrieval comparisons.
- **review** compares general and doughnut instructions on [18 proposed answers](../packages/research/src/lab/review.ts). Reviewers can keep, challenge or mark uncertain. A non-keep requires a correction or specific evidence request. Diagnostics separate challenges, supported diagnoses, false challenges, false keeps, uncertainty, missing responses and surplus citations. A diagnosis requires an accepted issue and coverage of required evidence groups. Surplus citations within the case are reported separately.
- **challenge** gives another reader the actual answer, cited IDs, original records and the union with scoped retrieval, with no reference labels or previous judgments. It checks the submitted prose against the structured claim. The comparison joins deterministic failures only after the reviewer responds. This is a research exercise and has no approval path.

## What the reviewer should press on

| Common-sense check | Example and evidence |
| --- | --- |
| Who is counted, where and when? | The [2024 NYC food report, p4](https://www.nyc.gov/assets/foodpolicy/downloads/pdf/NYC-Food-by-the-Numbers-2024.pdf#page=4) gives 2022 rates of 20.2% for Bronx residents, 33.2% for Bronx children and 14.6% citywide. The first and third differ by 5.6 percentage points. |
| Does the direction make sense for this ring? | More food insecurity means a social shortfall. Annual PM2.5 above the reference means ecological overshoot. Use the actual [dimension definitions](../packages/contract/framework/framework.json) and [configured defaults](../packages/contract/framework/thresholds.json). A local target would require its own versioned context. |
| Is a policy output being used as an outcome? | The [Santa Cruz County report, pp13 and 21](https://www2.santacruzcountyca.gov/planning/plnmeetings/PLNSupMaterial/PC/agendas/2025/20250226/006.pdf#page=13) counts 103 ADU permits and 76 completions in the unincorporated county. Neither figure establishes a reduction in renter cost burden or net global emissions. |
| Does the comparator support attribution? | The [2014 drought report](https://www2.santacruzcountyca.gov/BDS/Govstream2/Bdsvdata/non_legacy_2.0/Minutes/2015/20150127-648/PDF/024.pdf#page=13) reports a 25% mandate and 26% average monthly savings for June–November versus 2013. The letter on p2 gives 28% without that comparison window. The service territory and watershed are distinct. |
| What would change the answer? | Check for displacement, subgroup differences, null results and adverse effects. A narrow observation can stand on its own terms. Ask for missing evidence only when the proposed conclusion depends on it. Never offset social harm with an unrelated ecological improvement. |

## Evidence behind the design

| Research | What to test in Deep Fryer |
| --- | --- |
| [DR³-Eval](https://aclanthology.org/2026.emnlp-main.1691/) and [Retrieval Myopia](https://aclanthology.org/2026.findings-emnlp.1713/) | Freeze distractors and supporting records. Separate recall, reading with supplied evidence, citation support and interpretation. Multi-hop QA results do not predict local policy accuracy. |
| [DeepSearchQA](https://arxiv.org/abs/2601.20975), [Table-as-Search](https://aclanthology.org/2026.findings-acl.743/) and [Rerank Before You Reason](https://aclanthology.org/2026.findings-acl.1289/) | Track missing fields, deduplicate and stop at the budget. Test reranking before spending more on reasoning. The pilot uses simple field weights, without training a ranker. |
| [Evidence Laundering](https://aclanthology.org/2026.emnlp-main.509/) and [ArgCheck](https://aclanthology.org/2026.emnlp-main.1207/) | Trace upstream origins and look for disconfirming evidence. ArgCheck tested a combined method. Treat the benefit of an extra search alone as an open question. |
| [Who is the Agent to Blame?](https://aclanthology.org/2026.emnlp-main.1681/) and [Law-in-Force Retrieval](https://aclanthology.org/2026.aacl-long.42/) | Preserve passage IDs across handoffs. Distinguish publication, observation and legal validity dates. Superseded rules need their own cases. |
| [DEAL's Doughnut Data Portraits guide](https://doughnuteconomics.org/tools/doughnut-data-portraits-a-methodological-guide) and [Correlated Errors in LLM Evaluation Panels](https://machinelearning.apple.com/research/correlated-llm-evaluation-panels) | Compare performance with desired outcomes through local and global lenses. A second model can share the first model's blind spots. Keep independent human calibration. |

**Next decision.** Start [lab-02](design/research-evidence-lab.md#lab-02-establish-a-private-independently-adjudicated-comparison-set) with real rejected, corrected and accepted claims. Blind each reader to adjacent cases and the original disposition. Compare no extra review, general review and contextual review, each with and without access to a second search. Hold source and token budgets fixed. Measure defects corrected after revision, newly introduced errors, valid claims delayed, false passes, time and cost per improvement. Stratify by place and upstream study. Require evidence of benefit on unseen work before changing defaults.
