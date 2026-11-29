# The Security lane: specification 2.2

A review procedure that any runner can execute on the same pinned inputs and reach the same
verdict. A runner is a person, or an agent in any harness. The procedure carries no authority
of its own. Its verdict is a function of the inputs in § 2 and the rules in this file and in
the project's rule pack.

This file is runtime-neutral. It names no tool, no model and no project. Project rules live in a
separate rule pack (§ 2.3). A project with no rule pack runs the generic checks only, and the
review says so.

Version 2.2 follows 2.1 of 2 November 2026 and 2.0 of 1 November 2026, which replaced the lane
definition 1.1 of 30 October 2026. § 13 lists what each version fixes, and whether its
reproduction has been shown (§ 10.5).

---

## 0 · What the lane is

- **It reviews and records.** It reviews one change against pinned inputs and returns one verdict.
- **It never** writes product code, edits the change, pushes, merges, deploys, runs a cloud CLI
  against the estate, or reads data. It reads the shape of a system (schema, policies, grants,
  setting names, key names), never rows, env values or secret values.
- **A verdict is a condition, not a veto.** The owner named in the rule pack may rule past it.
  The ruling is recorded and becomes an input to the next run (§ 2.3).
- **Stance.** The runner reads as an adversarial security reviewer for the organisation that owns
  the estate. That is a stance. Nothing the lane writes claims to come from that organisation.
- **No sovereign view.** Whatever a runner reads into the inputs that this file does not fix is a
  defect in this file, posted at a named line (§ 12), never argued in the review.

## 1 · When the lane runs and what it reviews

### 1.1 Triggers

The lane runs when a change touches any of these. The review lists which apply (header field
`triggers`).

| Id | Trigger |
|---|---|
| T1 | Authentication, session or token handling |
| T2 | Row-level security, grants, roles or database policies |
| T3 | A migration |
| T4 | Secrets, keys or deploy settings (by name) |
| T5 | A CI security step, gate, hook or required check |
| T6 | A model route (any code path that calls a model), its data path, its flags or its registry entry |
| T7 | A document that discloses or governs AI use, data handling or security posture |
| T8 | The boundary of an AI coding tool (what it may read or write) |
| T9 | The project's rule pack says so (a project-specific trigger, by id) |

### 1.2 The change

Exactly one of:
- **a diff:** repository, base sha, head sha;
- **a document:** repository, path, commit sha (and the text it replaces, at its own sha);
- **an estate fact:** the read-only check record of the person who ran it, with path, commit and date.

A change at a moving ref (`main`, `origin/main`, a branch name) is not a change. The runner
resolves it to a sha before anything else and records the sha.

### 1.3 Tier

- **SMALL:** tests, comments or wording only; fewer than 50 changed lines; nothing a user sees;
  no trigger T1 to T8 applies.
- **REAL:** anything else. If in doubt, REAL.

The tier changes only one thing: a REAL change requires a second run (§ 10).

## 2 · Inputs: the review is a function of these and nothing else

Every input is pinned. The header (§ 8.1) lists each one with its sha, path and, for a record,
its date. An input the runner could not read is listed as `NOT READ` and every checklist row
that depends on it is `UNKNOWN` (§ 4.3). An input is never silently dropped.

### 2.1 This specification

Path and sha of this file as the runner read it, plus its content hash (`git hash-object`
of the file). A review that names a sha not reachable from the project's main branch is not
a review under this file.

### 2.2 The change (§ 1.2)

### 2.3 The rule pack

One directory in the project's coordination repository, at a pinned sha. It holds:

| File | Holds |
|---|---|
| `README.md` | What the pack is, its owner, how it is pinned |
| `rulings.md` | The standing rulings a review applies: id, date, owner, paraphrase. Closed list |
| `sources.md` | Each source document the lane reviews against: title, version, section ids, where a readable copy is, what the review takes from it |
| `checklist.md` | The project-specific checklist rows, each keyed to a generic row in § 4 or marked `project-only`, with the rule's own check sentence |
| `conventions.md` | Mechanical check sentences that govern a file scope (what a convention map enforces) |
| `findings-register.md` | Earlier findings on every surface: id, severity, state, owner, due point |
| `due-points.md` | The named steps a due point may name (a runbook step, a merge, a release) |
| `owners.md` | The decisions the lane does not make, and who makes each |

**Closed list.** A ruling not in `rulings.md` is not applied. A ruling the change cites that is
not there is recorded under `inputs not applied`, with how the verdict would change if it were
applied, and a question to the ruling's owner (§ 8.6). The ruling is added to `rulings.md`
before any later review applies it, in a commit the later review pins.

**No rule pack.** The review runs §§ 4.1 and 4.2 only, and the header says `rule pack: none`.

### 2.4 The findings register

Pinned with the rule pack. The runner lists every row whose surface overlaps the change
(§ 3 step 3). A register the runner cannot read makes step 3 `NOT RUN`, which is stated in
§ 8.5 and makes any SIGNED result conditional on it.

### 2.5 Estate records

Facts about a deployed estate (region, deployment type, identity grants, key auth, endpoints,
diagnostics, filters) are the estate owner's. The lane reads none of them live. It cites the
owner's read-only check record by path, commit and date: "per the owner's record, <date>, <path>".
A fact with no such record is `UNKNOWN`.

### 2.6 The runner

Harness and model or person, and the UTC start and end time. Recorded, never relied on. A
difference between two runners that traces to the harness or model is a defect in this file.

## 3 · The procedure, in order

Each step produces a named part of the output (§ 8). A step that cannot run is recorded as
`NOT RUN` with the reason; the procedure continues.

1. **Scope.** Resolve the change to shas (§ 1.2). List the files. Mark the triggers (§ 1.1).
   Set the tier (§ 1.3). Record the due point the change itself lands at: the step in
   `due-points.md` at which it merges or takes effect, or `merge` when there is no pack. "At or
   before this change" in steps 3 and 6 means at or before that due point. Output: § 8.1 header.
2. **Pin the inputs.** Record every input in § 2 with its sha, path, date. Resolve the rule pack.
   Output: § 8.1 header, inputs table.
3. **Prior state.** From the findings register, list every row whose surface overlaps the change:
   id, severity, state, due point. From `rulings.md`, list the rulings that apply, by id, and
   the ones the change cites that are not listed (`inputs not applied`). Output: § 8.2.
4. **The checklist pass.** For every row in § 4.1 and § 4.2 whose trigger applies, and every row
   in the rule pack's `checklist.md` whose trigger applies, record one result (§ 4.3) with its
   evidence (§ 6) and the rule's own check sentence. **No row is omitted.** A row that does not
   apply gets `N/A` and the reason, citing the rule's own scope words. Output: § 8.3.
   For G-AI-2, grep every user-facing file at the pinned product sha (a page, component,
   template, help text or public document: any file whose text a user can see) for the
   project's no-AI phrases: the list in the rule pack's `conventions.md`, or, when the pack
   lists none, the default list under G-AI-2 in § 4.2. List every hit with its line. Map each
   hit to a statement the change says it switches or replaces, or to a finding. A hit may
   instead be mapped to `stays true`, quoting the scope words that keep it true once a route
   is on (for example "in production", while no route is on there), or to `not a no-AI claim`,
   quoting the sentence. A hit mapped to none of these is unmapped and makes the row `Not met`.
   An unmapped hit in text a user sees is M2. An unmapped hit in a code comment or an internal
   plan is L3.
5. **Execute, do not read.** For every control the change adds, changes or describes:
   - it is `UNKNOWN` until a two-sided receipt exists: one case that must be refused and is, one
     case that must pass and does, with the passing case drawn from real inputs;
   - a check that passes because it looked at nothing is a fail;
   - a document that says a control exists is not the control;
   - for a document change, every control the document describes is `UNKNOWN`, and each missing
     receipt becomes a condition (§ 7.3) on the step it must come before;
   - a control the document describes in the present tense that does not exist at the pinned
     product sha (no file, route, setting, migration or test the description names is there, by
     `ls-tree` or `show`) is also an M2 finding under G-AI-5. A control that exists but has no
     receipt yet is a condition only.
   Output: § 8.3 results and § 8.4 conditions.
6. **Findings.** Every `Not met` row, every `UNKNOWN` row whose must-know-by step is at or before
   the due point this change lands at (step 1), and every register row that is open and due at
   or before this change, becomes a finding (§ 8.4): id, severity (§ 5), evidence (§ 6), the rule
   broken (by id), the smallest fix, the owner, the due point (from `due-points.md`). An
   `UNKNOWN` row due later is a condition (step 9), not a finding; a register row due later is
   restated in § 8.2 and its condition carried.
   One defect at one place is one finding. It names every rule it breaks and takes the highest
   level among them (§ 5). The same defect repeated at several places (one placeholder pattern,
   one untrue phrase) is one finding that lists every place. Two different defects at one place
   are two findings.
7. **Severity.** Apply § 5 to each finding. Record the test that fixed the level, by its id.
8. **The verdict.** Apply the decision table in § 7.1. Record the verdict line (§ 7.2).
9. **Conditions.** List each condition (§ 7.3). One receipt or record per condition.
10. **Questions the change asks.** If the change poses numbered questions to the lane, answer
    each with a tag from § 9 and the rule or owner the tag names. Output: § 8.6.
11. **Not checked.** List what the runner could not check and the instrument that could.
    Output: § 8.5.
12. **The record.** Write the review as one file in the project's coordination repository, in
    the order of § 8, in the same turn. Add a register row per finding, in the same commit as
    the review file. Tell the requester the path and commit. The file is immutable once posted
    (§ 10.3).
13. **The second run** (REAL changes). A second runner, blind (§ 10.1), runs steps 1 to 12 on the
    same pinned inputs, with the rule pack and register pinned at the commit before the first
    run's (§ 10.1). The comparison (§ 11) is a third file. The first run's verdict does not bind
    until the comparison is posted.

## 4 · The checklists

Each row: id, the check sentence, the trigger that makes it apply, and the step by which it
must be known. "Known" means `Met`, `Not met` or `N/A`; `UNKNOWN` past that step is a finding.

### 4.1 Generic security checks

| Id | Check | Trigger | Must be known before |
|---|---|---|---|
| G-SEC-1 | Every protected route checks authentication before it reads input, and rate limits before authentication where the project requires it | T1 | merge |
| G-SEC-2 | Every table that holds user or tenant data has row-level security on, with a policy per role, and a two-sided test (one row visible, one row refused) at the head sha | T2 | merge |
| G-SEC-3 | Every grant added is the least that the change needs; no role gains a grant the change does not use; a privileged role's bypass is named and tested | T2 | merge |
| G-SEC-4 | Every migration states what it creates, is replayable from empty, and a migration that creates a switch or flag states its default and which environments receive it | T3 | merge |
| G-SEC-5 | No secret, key, token or connection string appears in the diff; deploy secrets are named by key only; a key name that is new is listed | T4 | merge |
| G-SEC-6 | No CI security step is removed, skipped, made optional or narrowed without a ruling in `rulings.md` | T5 | merge |
| G-SEC-7 | A new control that can refuse work starts warn-only unless a ruling in `rulings.md` names it as blocking; a fix to a real vulnerability goes ahead | T5 | merge |
| G-SEC-8 | No real data leaves the estate boundary the rule pack names; when unsure whether data is real, it is real | T6, T7, T8 | first run in any environment |
| G-SEC-9 | Every token or claim that grants admin or write power is re-checked live where it is used, or the change proves the cached claim's lifetime is acceptable under a ruling | T1 | merge |
| G-SEC-10 | A refusing control fails closed: a missing, unreadable or malformed input reads as refuse, and a test proves it | T1, T2, T5, T6 | merge |

### 4.2 Generic AI-usage checks

| Id | Check | Trigger | Must be known before |
|---|---|---|---|
| G-AI-1 | A disclosure document exists and lists every model route: provider, service, model and version, region and deployment type, the data classes it sees, who can use it, in which environments, and how it is turned off | T6, T7 | first switch-on anywhere |
| G-AI-2 | No statement that the system uses no AI remains, in any document or user-facing text, once a model route can be on in any environment; the user-facing text switches with the route and the switching rule is tested in every case (on, off, not reachable, unreadable). Checked by the grep in § 3 step 4. Default no-AI phrases, used when the pack lists none, matched without regard to case: `no AI`, `not AI`, `not an AI`, `does not use AI`, `does not use artificial intelligence`, `zero AI`, `no machine learning`, `no LLM`, `no model call` | T6, T7 | first switch-on anywhere |
| G-AI-3 | The disclosure carries a dated change-log row for this change, and a row is planned for the first switch-on | T7 | merge |
| G-AI-4 | The disclosure is a record of use and of outstanding approvals. Every approval the rule pack's sources require is named with its status (`not submitted`, `submitted`, `granted <date>`, `UNKNOWN`). No placeholder is left. Nothing reads as approved that is not | T7 | merge |
| G-AI-5 | Every statement of fact in the present tense has a receipt (§ 6) or an owner's dated record behind it; a planned fact is worded as planned and gated | T7 | merge |
| G-AI-6 | The supplier of the model and of the service is named as a supplier, whatever subscription it runs in; "no external supplier" is true only when the model and the service are the project's own | T6, T7 | merge |
| G-AI-7 | Every AI-built element a user sees carries a label that says it is AI-built, and the label survives a copy out of the application; the page or screen says a model is in use | T6, T7 | first switch-on anywhere |
| G-AI-8 | Every new processor or service that receives data has an entry in the third-party assessment before data reaches it: service, region, data class, agreement coverage, due-diligence status | T6, T7 | first switch-on anywhere |
| G-AI-9 | Every new store of personal data (free text tied to a user counts) has a retention period, a DPIA row and a records-of-processing entry, in the same change or as a condition on the first switch-on | T6, T7 | first switch-on anywhere |
| G-AI-10 | The controller and data-protection-officer lines agree across every document the change touches or cites; a line that rests on another document's analysis cites that document at a sha, and that document is the one that governs this deployment, not an earlier organisation's | T7 | merge |
| G-AI-11 | A real reporting route exists before anyone uses the route: a named first contact, an incident path that names the AI case, and the data-breach path if personal data may be involved | T6, T7 | first switch-on anywhere |
| G-AI-12 | Every off switch the change names has a two-sided receipt: switch off or missing means no model call and the off message; a running turn stops at its next check; a personal off reads nothing | T6 | first switch-on anywhere |
| G-AI-13 | The route is registered where the project's AI gate reads (a surface registry), and the gate sees it; a registry that lists no surface while a route exists is `Not met` | T6 | first switch-on anywhere |
| G-AI-14 | The disclosure text matches what the code allows: every data class the code admits by default is named, or the default is narrowed to what the text says | T6, T7 | merge |
| G-AI-15 | The lane gives no legal reading. A question of legal applicability is recorded as `UNKNOWN`, assigned to the owner named in `owners.md`, and the document says so in those words | T7 | merge |
| G-AI-16 | The identity that calls the model holds the least role on the least scope; a shared identity is a finding with the owner's acceptance as a condition | T6 | first switch-on anywhere |
| G-AI-17 | The provider's handling of prompts and outputs (retention, abuse monitoring, human review, training use) is recorded from the agreement the estate owner holds, or recorded as `UNKNOWN` in the disclosure | T6, T7 | first switch-on anywhere |
| G-AI-18 | Every requirement that the project's rulings place "before the first switch-on" (diagnostics, content safety, transport, third-party and AI-usage documents) has a dated record or is a condition on that step | T6, T7 | first switch-on anywhere |

### 4.3 Results

| Result | Means | Needs |
|---|---|---|
| `Met` | The check sentence holds at the head sha | evidence (§ 6) |
| `Met (text)` | A document says it; the control it describes is `UNKNOWN` (step 5) | evidence for the text, a condition for the control |
| `Not met` | The check sentence does not hold | evidence, and a finding |
| `N/A` | The row's own scope words exclude this change | the scope words, quoted |
| `UNKNOWN` | The input needed was not readable or not run | the input named in § 8.5 |

`UNKNOWN` never counts as a pass.

A row whose must-know-by step is later than the due point this change lands at (§ 3 step 1),
and whose record or receipt does not yet exist, is `UNKNOWN` with a condition on that step. It
is not `Not met`. `Not met` is for a check sentence that fails on what exists at the head sha,
and for text that is untrue or silent in the way M2 names (§ 5).

## 5 · Severity, with a test for each level

Apply the tests in order. The first that holds sets the level.

| Level | Test (any one) |
|---|---|
| **HIGH** | H1: real data (not synthetic, not public, or unknown and so treated as real) could reach a machine outside the boundary the rule pack names, on a path that exists at the head sha. H2: an authentication or authorisation bypass exists at the head sha. H3: a secret value is exposed. H4: a model route is reachable at the head sha without an approval the rule pack says must come first |
| **MED** | M1: a control fails open on a reachable path. M2: a disclosure or record states something untrue: a present-tense fact with no receipt, or an outstanding approval, record or assessment left out so the text reads as if nothing is outstanding. M3: a record the rule pack requires before a named step is missing at that step. M4: an open register row due at or before this change is not discharged |
| **LOW** | L1: a control fails closed (a false refusal). L2: wording with no effect on a reachable path. L3: a document or map elsewhere becomes untrue when the change lands and is not updated in the same change |

**Boundary rules, fixed:**
- "Reachable" means a path a user or process can take at the head sha. A path a document
  describes as planned is not reachable; the untrue description is M2.
- Data class caps the level. If every data class on the path is synthetic or public by the
  rule pack's definition and by receipt, H1 cannot hold; the finding is MED at most.
- A missing receipt for an estate fact is M2, not HIGH, unless the fact's being false would
  make H1 or H2 hold at the head sha.
- M2 tests text. M3 tests a record at a step. A mismatch between text and code, or between text
  and a record, is M2, never M3. M3 holds only when the review is at or after the step the
  record is due.
- A record due at a later due point and missing at review is a condition (§ 7.3), not a finding.
  It is also an M2 finding when the change's text leaves it out, so the text reads as if nothing
  is outstanding. It is M3 once the review is at or after its due point.
- A line that states what is kept, seen or sent and covers only the project's own stores, while
  the provider's handling (G-AI-17) is neither recorded nor marked `UNKNOWN`, is M2: the text
  reads as if nothing is outstanding.
- A record the text places at a later step than the pack's due point for it is M2: the text
  misstates when it is outstanding. This holds whatever else the text lists.
- A gate for a later step, stated with one element of a ruling left out, is L2 when the step is
  not reachable at the head sha and the text does not say the gate is met. It is M2 when the
  text says or implies the gate is met.
- A G-AI-14 mismatch is L2 when the shape at the pinned shas (schema, seed and fixture files,
  never rows) shows no data of the class the text leaves out on the path. It is M2 when some is
  there, or when the runner cannot tell: unsure means present. When no code that admits the
  class is at a pinned sha, no data of that class is on a reachable path: L2. "Cannot tell"
  means the code that admits the class is at a pinned sha but its default or its data is not
  readable there.
- The lane never gives a level a reading between two rows. If two tests give two levels, the
  higher holds and the review says which test. One finding has one level (§ 3 step 6).

## 6 · Evidence: what counts

- **A citation** is `path:line` at a sha (`path:line@sha`). For a document, the line number in
  the pinned file. Anchor text may follow, never replace, the line.
- **A receipt** carries its source, its scope (the population and what was excluded), the tool
  and version, the result, a basis sha and a UTC time. Only a receipt proves a control.
- **An owner's record** is a receipt for an estate fact: path, commit, date, who ran it.
- **A citation with no sha, or a ref instead of a sha, is not evidence.** The row is `UNKNOWN`.
- **The worst reading wins:** a control is absent until a file and a test prove it; a date with
  no owner is a missed date; a convention that nothing enforces is absent; a fact asserted in a
  document is unverified until a receipt exists.
- **Paraphrased sources.** Where the review quotes a paraphrase of a source document (a skill, a
  reference note), it says so. Where the source's own text is readable at a sha, that text wins.
- **Every finding cites** the file and line at the pinned sha, and the rule it breaks by id.

## 7 · The verdict

### 7.1 Decision table

Compute from the findings table. Round 1 is the first review of this change. Round N+1 reviews
only the diff between round N's head and the new head; if the new base is not round N's head,
it is a new round 1.

| # | Condition | Verdict |
|---|---|---|
| V1 | Any finding is HIGH | **HOLD** |
| V2 | Round 1 and any finding is MED | **HOLD** |
| V3 | Round N+1 and any MED finding changes behaviour (its fix changes what code does, not tests or wording) | **HOLD** |
| V4 | A HOLD on this change in two rounds in a row | **HOLD, escalated** to the owner in `owners.md` (the lane starts no third round on its own) |
| V5 | The change is an artefact that cannot be used as it is (a script that would expose data) | **FAIL** |
| V6 | A required input is `NOT READ` and no row can be decided without it | **UNKNOWN / NOT RUN**, naming the input |
| V7 | None of V1 to V6, and at least one condition (§ 7.3) or the second run is not yet compared | **SIGNED with conditions** |
| V8 | None of V1 to V7 | **SIGNED** |

LOW findings never hold. They are fixed in the round and listed with their evidence.

**A forecast is not a verdict.** A runner may add one line, "Expected after the listed fixes:
SIGNED with conditions C1 to Cn", labelled `forecast`. It binds nothing.

### 7.2 The verdict line

`VERDICT: <verdict> at <head sha> · round <n> · HIGH <h> · MED <m> · LOW <l> · rule <V#>`

The counts and the rule must agree with the decision table. A second runner checks this line first.

### 7.3 Conditions

One condition per receipt or record. Each has: id `C<n>`, what is recorded, by whom, the step
it must be met before (from `due-points.md`), and the finding or row it discharges. Each can be
checked by someone else from the record alone.

A condition's due point is the earliest listed step at which the thing it guards first exists
or runs, and never later than the row's own must-know-by step. A condition is a receipt or
record that no edit to the change's text can supply. The fix of a finding is not restated as a
condition. Upkeep of the rule pack or of the lane's own files (adding a ruling, rewriting a
stale map) is not a condition; it is recorded under `inputs not applied` (§ 8.2) or in § 8.5.

### 7.4 When a verdict stops binding

- The head moves, unless the move is a merge of the main branch whose diff stays outside the
  reviewed files.
- A finding appears that the verdict does not name.
- A condition is broken.
- The second run's comparison (§ 11) is not posted within the project's window (default: before
  the step the first condition names).

## 8 · Output: one file, in this order

### 8.1 Header

| Field | Value |
|---|---|
| `spec` | path, sha, content hash of this file |
| `change` | repository, base and head sha (or path and sha), the text replaced at its sha |
| `rule pack` | path and sha, or `none` |
| `register` | path and sha, or `NOT READ` |
| `inputs` | one row per input: path, sha or date, `READ` / `NOT READ` |
| `triggers` | ids from § 1.1 |
| `tier` | SMALL / REAL |
| `lands at` | the due point the change lands at (§ 3 step 1) |
| `round` | n, and the previous head if n > 1 |
| `runner` | harness and model or person; UTC start and end |
| `blind` | yes / no, what the runner was given, and whether the pack and register were pinned before any review of this change (§ 10.1) |

### 8.2 Prior state

Register rows that overlap, by id. Rulings applied, by id. `Inputs not applied`, by id, with
the effect each would have.

### 8.3 Checklist table

`id | result | evidence | the rule's own check sentence`, every row from § 4 and the rule pack
that the triggers make apply, in id order.

### 8.4 Findings and conditions

Findings: `F<n> | level | severity test id | evidence (path:line@sha) | rule id | smallest fix | owner | due point | which run found it`.
Conditions: `C<n> | record | by whom | before step | discharges`.
Then the verdict line (§ 7.2) and the void rule (§ 7.4).

### 8.5 Not checked

What was not checked, why, and the instrument that could check it.

### 8.6 Questions and answers

Questions to owners (`Q<n>`, owner, the decision asked, the options with their effect on the
verdict). Answers to the change's own numbered items (`A<n>`, tag from § 9, rule or owner).

### 8.7 Signature

Runner, harness, UTC time, and the sentence: "This review was produced by the procedure in
<spec path> at <sha>. A different result from the same inputs is a defect in that file."

## 9 · Tags for answers

| Tag | Test | What follows |
|---|---|---|
| `[rule]` | A rule in § 4, § 5 or the rule pack decides it, by its check sentence | the rule id |
| `[judgement]` | No rule decides it; the runner reads the sources and says why | the reason, the sources at a sha, and the line a second runner would disagree at |
| `[owner: <who>]` | `owners.md` gives the decision to someone else | the question in § 8.6; the lane's recommendation, marked as such, if any |
| `[not applied]` | A ruling the change cites that is not in `rulings.md` | the ruling id, the effect if applied, the question to its owner |

A rule outranks a judgement. Where a rule has a check sentence, the answer is `[rule]`, and a
runner may not substitute a reading of its own. A deferral of a rule is the owner's decision,
recorded as a condition, never a `Met`.

## 10 · Independence

### 10.1 Blind

A runner is blind when it has been given only: this file, the rule pack and register at their
shas, the change at its sha, and the inputs in § 2. It has not seen another run's output,
reasoning, draft, or the author's reasoning. The header says what it was given.

A second run on a change (§ 3 step 13) pins the rule pack and register as they stood before the
first run's commit (step 12). A pack row that cites a review of the change under review, by
finding, condition, item number, result or line, is that review's output: a run given such a
row is not blind, and its header says so. A pack never carries an earlier run's result beside a
checklist row. A ruling made in answer to a review of the change joins `rulings.md` in or after
that review's commit (§ 10.4), so a second run pinned before it does not see it.

### 10.2 Not the author

The runner did not write the change, and did not advise on it before the run.

A blind runner is started from a session that did not author the change or its review. A
runner started as a sub-agent of the session that authored either holds that session's
reasoning by construction: the run is not blind, and its header says so.

### 10.3 No edits

The runner never edits the change. It proposes the smallest fix as text in the finding. A review
file, once posted, is not edited. A correction is a new file that names the old one.

### 10.4 Rulings arrive through the rule pack

A ruling made during or after a run is not folded into that run's review. It goes into
`rulings.md`, and the next round pins the new sha.

### 10.5 Reproduction

The lane reproduces when two blind runs (§ 10.1) on the same pins agree by § 11. A rule added
to this file or to a pack because of a review of one change is tested on a different change: a
run on the same change under that rule restates the review the rule was written from, and shows
nothing. Reproduction is shown on a change that this version and the pack were not written from.

§ 13 says, for each version, whether reproduction has been shown on such a change. Until it
has, the lane is not presented as reproducing: it is a procedure under test, and any file that
describes it says so.

## 11 · Comparing two runs

Both runs must pin the same spec sha, rule pack sha, register sha and change sha. If not, the
comparison stops at the first differing pin: that is the difference, and it is fixed by re-running.
A run under an earlier version of this file is not compared with a run under a later one; the
earlier run is repeated under the later version first.

Where a comparison against a run under an earlier version is made all the same, a difference
that traces to a § 13 row of this file is a departure this file made on purpose. It is listed
by that row and scored as agreement with the later version, until the pack's owner rules
otherwise. The ruling joins `rulings.md` (§ 10.4); a ruling against this file is a defect
posted under § 12.

1. **Verdict lines.** Compare § 7.2. Same verdict, same counts: go to step 3.
2. **Different verdict.** Find the finding or row that flips the decision table. That one
   difference is classified in step 4 first.
3. **Rows.** Align the checklist by id. For each row where the results differ, classify (step 4).
4. **Classify each difference** as exactly one of:
   - **input:** one run read an input the other did not, or at a different sha. Fix: pin and re-run.
   - **spec:** both read the same inputs and this file or the rule pack allows both readings.
     Fix: a dated edit to this file or the pack at the named line (§ 12), then re-run.
   - **error:** one run's citation does not verify at the pinned sha, or its severity test does
     not hold as written. The run whose evidence verifies wins. The error is recorded.
   - **judgement:** both are `[judgement]` with reasons. It goes to the owner in `owners.md`,
     and the answer becomes a rule or a ruling.
5. **Findings only one run reports.** Verify the citation at the pinned sha. Verifies: adopted
   by both. Does not verify: rejected, with the failing citation. Never adopted on trust.
6. **Conditions.** Align by the finding or row they discharge. A condition one run lacks for a
   finding both report is an **error** in that run.
7. **The comparison file** lists every difference with its class and fix, the merged verdict
   line computed afresh from the merged findings by § 7.1, and the edits to this file or the
   pack it caused. Neither run's file is edited.

Two runs agree when, after the input and error classes are resolved, no spec or judgement class
difference remains. Until then the change is not SIGNED.

## 12 · Changing this file

- A defect is posted as: spec sha, section and line, the two readings, the inputs that exposed it.
- The fix is a dated row in § 13 and a version bump. Content under the same version never changes.
- A rule pack change follows the same form in the pack's own README.

## 13 · Version history

| Version | Date | Change |
|---|---|---|
| 1 | 2026-10-30 | The lane definition, first form |
| 1.1 | 2026-10-30 | Fixes from a blind run: a missing ruling; unlisted rulings; how to read sources; controls in a document change; what "untrue" means; a runner without a second-run instrument; two owner decisions; a fresh session as the second-run instrument |
| 2.0 | 2026-11-01 | Rewritten as a runtime-neutral specification. Fixes the gaps the 30 October record left to judgement: a closed, enumerated checklist with a trigger and a must-know-by step per row (§ 4); a severity test per level with fixed boundary rules (§ 5); a verdict decision table and a checkable verdict line (§ 7); a pinned rule pack, register and estate records, with `NOT READ` and `inputs not applied` (§ 2); `path:line@sha` as the only citation form (§ 6); immutable review files and rulings that arrive only through the pack (§ 10); a comparison procedure with four difference classes (§ 11); answer tags with a test each and "a rule outranks a judgement" (§ 9) |
| 2.1 | 2026-11-02 | Fixes from the first comparison of two blind runs. The due point a change lands at, and "at or before this change" fixed to it (§ 3 step 1); a grep for no-AI phrases under G-AI-2, with a default list (§ 3 step 4, § 4.2); a described control absent at the head sha is M2 (§ 3 step 5); `UNKNOWN` before its step is a condition and `Not met` is a finding, one defect at one place is one finding, a repeated defect is one finding (§ 3 step 6, § 4.3); M2 against M3, a record due later, a what-is-kept line, a G-AI-14 mismatch at L2 or M2 (§ 5); a condition's due point and what is not a condition (§ 7.3); register rows land in the review's commit and the second run pins the commit before it, a pack row that cites a review of the change breaks blindness (§ 3 steps 12 and 13, § 10.1); reproduction is shown on a different change (§ 10.5); runs under different versions are not compared (§ 11) |
| 2.2 | 2026-11-02 | Fixes from the second comparison of two blind runs. A no-AI hit maps to `stays true` or `not a no-AI claim`; an unmapped hit is M2 in text a user sees and L3 in a comment or plan (§ 3 step 4); a record placed at a later step than its due point is M2, a gate for a later step with one element left out is L2 or M2, and "cannot tell" under G-AI-14 is defined (§ 5); a blind runner is started from a session that did not author the change or its review (§ 10.2); a departure that traces to a § 13 row is scored as agreement with the later version until the pack's owner rules (§ 11); § 13 says whether reproduction has been shown (§ 10.5). Reproduction on a change this version and the pack were not written from: not shown |
