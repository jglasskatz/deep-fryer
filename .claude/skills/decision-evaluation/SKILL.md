---
name: decision-evaluation
description: Evaluate a meaningful fork, uncertain requirement, or blocked next action in Keel work; decide whether to investigate, proceed within existing authority, or ask the responsible person. Reuse existing cards, questions and decision records. Use at planning, handoff and material scope changes, not for every code edit.
source: keel@1.0.0
---

# Decision evaluation

Reduce human coordination burden without silently choosing policy for the team. A recommendation
is advisory: it does not grant permissions, approve a design, change shared rules or mark work done.
Passing the output schema validates structure only, never the recommendation or its authority.
This method supplements the owning project's rules and the operator's current task.

## Evaluate before interrupting

- Read the actual task, relevant canonical card/design, source revisions and earlier decisions.
  Search existing open work and questions before creating another. Separate verified human direction,
  agent proposals and unknown legacy authorship. An adopted agent-authored standard is still binding.
- Identify who may decide this scope, who contributes expertise and who needs to be informed.
  The person available to answer is not necessarily the decision owner; use existing ownership
  and approval rules rather than assigning authority through this evaluation.
- State the concrete fork and who is affected. If this is a test failure, missing evidence or a fact
  you can safely inspect, investigate it rather than asking the user to choose an answer.
- Check whether an authorized reversible implementation choice preserves scope, public contracts,
  shared behavior and safety boundaries. Consider actual rollback effort and the number of people
  or systems affected, not just whether a change can technically be reverted. If so, proceed and record the assumption only when useful
  for handoff. Reversibility alone does not authorize publishing, spending or changing access.
- Ask the responsible person when alternatives change goals, acceptance, shared conventions,
  externally visible behavior, architecture commitments or permissions, unless their existing
  direction already decides the choice. Present the evidence for that direction rather than asking
  again. Unknown authority remains unknown; never infer approval from a label in a message.
- Separate a preference question from an authorization request and an external blocker. Continue
  independent authorized work while the dependent action is held. Silence and elapsed time are not
  consent. Recheck freshness before carrying out a delayed answer.

## Make the decision cheap

Lead with your recommendation and its concrete consequence. Give the realistic alternatives,
including delaying or keeping the current behavior when relevant. State what each option enables,
what it prevents or costs, who can decide, and what must wait. Explain what evidence could change
one's mind, the cheapest bounded check that could resolve uncertainty, and whether waiting for it
is worth the delay. For material changes, inspect prior art before proposing new machinery.
Do not create a numeric confidence or weighted score without a defensible basis.

Use a short message for a simple decision. This is a proportionate synthesis of existing
[decision methods](references/method-basis.md), not a demand for a full RFC on every choice. For durable handoff or machine consumption, use the
advisory [evaluation format](references/evaluation.schema.json). Its four outcomes are:

- `proceed`: existing authority is sufficient for the bounded next action.
- `investigate`: safely resolve a material factual uncertainty before choosing.
- `ask`: a named person's choice or explicit authorization is required.
- `blocked`: an external dependency prevents the next action; another preference answer will not fix it.

A single evaluation concerns one next action. Split independent forks rather than turning a blocked
step into a stop for the whole project. Permission is checked at execution regardless of this result.

## Keep one record

Read [record mapping](references/record-mapping.md) when saving a result. Update the existing card,
design/ADR or publication question using its observed revision and supported operation. The JSON
format is a handoff aid, **not an API request, new database schema or second decision ledger**.
Do not invent human answers, set human decision fields as an agent, or equate an inbox resolution
with approval. Preserve the decision maker separately from the agent recording a recommendation.

Revisit at a material new fact, source revision, failed assumption, changed permission or completed
blocker. Do not repeatedly interrupt the user with an unchanged question. Keep evidence links and
machine detail on the same record; human summaries lead with consequence, blocker and next action.

## Unattended runs

When running unattended (`KEEL_RUN=unattended` or `CLAUDE_CODE_SESSION_ATTENDED=0`), follow Keel's
principles, ask the orchestrator first (with the question at the head of your return), and when
modifying code without an active `Card:` reference record `Question:`, `Decision:`, `Impact:`, and
`Asked:` (or a `provisional` `agent:<session>` decision table row) in the diff so `keel verify`'s
`unattended-decision-record` principle can verify the audit trail.
