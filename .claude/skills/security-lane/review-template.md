# Security lane review: <topic>

<!-- Fill every field. Delete none. Order is spec § 8. One file; immutable once posted. -->

## 1 · Header (spec § 8.1)

| Field | Value |
|---|---|
| `spec` | `<path>` at `<sha>`, content hash `<git hash-object>` |
| `change` | `<repository>` `<base sha>`..`<head sha>` · or `<path>` at `<sha>`, replacing `<path>` at `<sha>` · or estate record `<path>` at `<sha>`, dated `<date>` |
| `rule pack` | `<path>` at `<sha>` · or `none` |
| `register` | `<path>` at `<sha>` · or `NOT READ` |
| `inputs` | see table |
| `triggers` | `T<n>`, ... |
| `tier` | SMALL / REAL |
| `lands at` | `DP-<n>` or `merge` (spec § 3 step 1) |
| `round` | `<n>`; previous head `<sha>` if n > 1 |
| `runner` | `<harness and model, or person>` · start `<UTC>` · end `<UTC>` |
| `blind` | yes / no · given: `<list>` · pack and register pinned before any review of this change: yes / no |

Inputs:

| Input | Path | Sha or date | Status |
|---|---|---|---|
| | | | READ / NOT READ |

## 2 · Prior state (spec § 8.2)

Register rows that overlap: `<id> · <sev> · <state> · <due>` ...
Rulings applied: `<id>` ...
Inputs not applied: `<id> · cited at <path:line@sha> · effect if applied · question Q<n>` ...

## 3 · Checklist (spec § 8.3)

| Id | Result | Evidence (`path:line@sha`) | The rule's own check sentence |
|---|---|---|---|
| | Met / Met (text) / Not met / N/A (scope words) / UNKNOWN | | |

## 4 · Findings and conditions (spec § 8.4)

| Id | Level | Test | Evidence (`path:line@sha`) | Rule | Smallest fix | Owner | Due | Found by |
|---|---|---|---|---|---|---|---|---|
| F1 | HIGH / MED / LOW | H1..H4 / M1..M4 / L1..L3 | | | | | `DP-<n>` or step | this run |

| Id | Record | By whom | Before | Discharges |
|---|---|---|---|---|
| C1 | | | | F<n> / row id |

**VERDICT: <HOLD | HOLD, escalated | FAIL | UNKNOWN / NOT RUN | SIGNED with conditions | SIGNED> at <head sha> · round <n> · HIGH <h> · MED <m> · LOW <l> · rule V<#>**

Forecast (binds nothing): <optional one line>

Void rule: this verdict stops binding when the head moves (except a main-branch merge whose diff stays outside the reviewed files), when a finding appears that it does not name, when a condition is broken, or when the second run's comparison is not posted before `<due point>`.

## 5 · Not checked (spec § 8.5)

| What | Why | Instrument that could |
|---|---|---|
| | | |

Spec ambiguities met in this run (two readings, the line, the reading used):

## 6 · Questions and answers (spec § 8.6)

Questions to owners:

| Id | Owner | Decision asked | Options and their effect on the verdict | Recommendation (marked as such) |
|---|---|---|---|---|
| Q1 | | | | |

Answers to the change's numbered items:

| Id | Item | Tag | Rule id or owner | Answer |
|---|---|---|---|---|
| A1 | | [rule] / [judgement] / [owner: <who>] / [not applied] | | |

## 7 · Signature (spec § 8.7)

`<runner>` · `<harness>` · `<UTC>`

This review was produced by the procedure in `<spec path>` at `<sha>`. A different result from
the same inputs is a defect in that file.
