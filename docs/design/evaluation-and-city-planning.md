---
title: Continuous research evaluation and city action plans
repo: deep-fryer
status: in-progress
owner: Codex
created: 2026-12-23
nodes: ["research-evidence-lab", "web-app", "city-planning", "research-evaluation", "theme", "pages-snapshot", "progress-engine", "policy-analysis", "shared-contract"]
ticket_prefix: cycle
---

# Learn from review and act on the evidence

[PR 76](https://github.com/jglasskatz/deep-fryer/pull/76) extends the [evidence lab](research-evidence-lab.md) and the governing plan proposed in SPEC v5. Staff need to see where corrections recur, compare changes on the same questions and assign follow-up work. Maintain separate boundaries for offline experiments, actual staff decisions and published outcomes. No automatic approvals, paid runs or public changes.

[Experiment protocol](../research-experiments.md) · [City staff guide and validation](../city-action-plan.md). The four cards are implemented on the review branch. The separate [lab-02](research-evidence-lab.md#lab-02-establish-a-private-independently-adjudicated-comparison-set) still needs independently adjudicated unseen cases.

## Cards

## cycle-01 Save and compare repeatable research evaluations
<!-- keel:status=building -->
<!-- keel:ticket={"id":"cycle-01","scopes":["packages/research/src/lab","scripts/research-experiments.ts","scripts/seed-evaluation-demo.mjs",".github/workflows/ci.yml","pnpm-lock.yaml","patches/@keel_flow__core@1.0.0.patch","package.json","docs","architecture/data.ts","apps/web","packages/db"]} -->
<!-- keel:who=Codex -->

P0. Extend lab-01 and lab-10 with named runs, persistent replay, comparable baselines and case-level regression checks. Keep failed and omitted answers visible.

**Acceptance check: A01.** A researcher can run the pilot, substitute fresh answers and reviews, reload history and compare like-for-like cases. A deliberately degraded candidate fails a noninteractive check. Experiments never send information to a model provider or mutate tenant data.

**Evidence**. The [registry tests](../../packages/research/src/lab/experiments.test.ts) exercise replay, data integrity, isolation and omissions. Reversing the bundled pair fails on the missing independent NYC study in q11. CI replays both directions and uses the Node version required by the installed Keel verifier only for the final verification step.

The committed evidence archive brings this checkout to about 841 MiB. Keel 1.0.0 stops after 512 MiB even on a clean checkout. A [repository patch](../../patches/@keel_flow__core@1.0.0.patch) raises the streamed total to 1 GiB. It keeps the 20 MiB untracked limit, content and executable mode checks, and before-and-after source verification. Reassess the patch at the next Keel upgrade.

## cycle-02 Compare real decisions across research runs
<!-- keel:status=building -->
<!-- keel:ticket={"id":"cycle-02","scopes":["apps/web/app/[tenant]/admin/research","apps/web/lib/research-evaluation.ts","apps/web/lib/research-evaluation.test.ts","apps/web/components/admin/ResearchEvaluation.tsx","apps/web/components/admin/ResearchEvaluation.test.tsx"]} -->
<!-- keel:who=Codex -->

P0. Use the existing editor-only review labels to identify recurring mistakes and compare paired findings across runs without exposing reviewer identities or notes. Distinguish verifier misses, corrections, approvals and insufficient evidence.

**Acceptance check: A02.** A city editor can choose two runs, see counts and changes, filter by dimension, inspect causes and open the underlying review. An unlabelled run or an unmatched indicator never counts as an improvement. No private records enter a public export.

**Evidence**. [Comparison tests](../../apps/web/lib/research-evaluation.test.ts) cover eligible pairs, incomplete samples and access. The browser test found an air-quality regression despite higher total approvals.

## cycle-03 Store municipal follow-ups with tenant and role checks
<!-- keel:status=building -->
<!-- keel:ticket={"id":"cycle-03","scopes":["packages/db","apps/web/lib/city-plan-actions.ts","apps/web/lib/city-plan-data.ts","apps/web/lib/city-plan-actions.test.ts","apps/web/lib/city-plan-types.ts"]} -->
<!-- keel:who=Codex -->

P0. Persist a shared register of actions tied to published local evidence. Editors create and revise actions. Staff viewers may read them. Audit changes and reject cross-tenant references and stale updates.

**Acceptance check: A03.** A second staff member can reload an action after a save. Validation tests cover roles, tenant isolation and conflicting changes. Task completion never changes the measured Doughnut.

**Evidence**. The [role tests](../../packages/db/src/city-actions.test.ts) and [server action tests](../../apps/web/lib/city-plan-actions.test.ts) run against PostgreSQL and check isolation, concurrency and audit entries.

## cycle-04 Prepare an evidence-backed council agenda
<!-- keel:status=building -->
<!-- keel:ticket={"id":"cycle-04","scopes":["apps/web/app/[tenant]/admin","apps/web/components/admin","apps/web/lib","docs","architecture/data.ts"]} -->
<!-- keel:who=Codex -->

P0. Connect goals, evidence gaps and policy work to accountable departments and dates. Provide a private city plan and a printable briefing with selected items and data caveats.

**Acceptance check: A04.** A staff user can find a missing or off-track measure, assign an action, track progress and prepare a council brief. Review on narrow and wide screens. Print only selected records and never publish, email or change a portrait.

**Evidence**. [Council packet tests](../../apps/web/lib/city-plan.test.ts) cover selection, retired references, source mismatch and due dates. The local browser check saved and reloaded two departmental actions, closed one and printed only that action.
