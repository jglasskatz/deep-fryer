# Map evaluation onto existing Keel records

Use the owning installation's operation discovery and `keel artifacts schema OPERATION` before a
write. Capability availability differs between local and shared transports. Do not use another
transport to bypass a denied operation. Missing tools are a blocker, not proof a write succeeded.

- **Existing design/card:** keep the stable design ticket or recommendation identity. Use supported
  comments/draft edits for an agent recommendation. `TriageDecisionSchema` already represents
  `needs-your-call`, `act`, `held`, `backlog`, `archived`, options with benefits/drawbacks,
  selected option, blockers and next action. Those are human triage semantics: an evaluator may
  recommend a disposition but must not manufacture a human triage event. `proceed` does not
  automatically become `act`; no outcome sets Done or acceptance evidence.
- **Durable question:** existing `publication-create` / `question-add` use `QuestionInputSchema`:
  stable ID, body, named person/role recipient, due date or null, revision-pinned source excerpt,
  and recommendations. Search/read first to update an existing question instead of duplicating it.
  Put concrete consequences in the recommendation detail. Do not add the evaluator's fields to
  this strict input schema. `question-comment` can record an agent reply with causal parents.
  Human answers/acknowledgements use the operator UI; resolving a question does not approve work.
- **Managed run waiting for input:** use existing `question-wait` only when available and authorized,
  linked to that run's publication. Waiting requires confirmed runtime stop; an uncertain stop is
  held. Continue independent work without claiming the blocked run resumed.
- **Design/architecture decision:** keep the approved summary or existing ADR/design section as the
  canonical decision. Retain status and supersession links when a decision changes; attach the
  outcome/confirmation evidence instead of rewriting the original rationale. `keel build start` already supports conversation → summary → approval → spec.
  It is not necessary for a routine bug fix with an unchanged contract. An evaluator recommendation
  cannot skip its approval gate, and changed normative scope needs the existing review process.
- **Engineering failure:** retain failed/unrun check evidence and next diagnosis in the current
  card. Do not ask the operator to bless a false green result or weaken acceptance to remove a blocker.

Source contracts in the Keel repository: `packages/schema/src/card-triage.ts`,
`packages/schema/src/inbox.ts`, `packages/build-mode/src/distill.ts` and
`docs/guides/native-artifacts.md`. These paths describe the source checkout, not guaranteed installed
files. The installed CLI's schema and capability results govern actual calls.
