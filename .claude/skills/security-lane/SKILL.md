---
name: security-lane
description: The Security lane. A review procedure that any runner (Claude Code, Codex, another agent or a person) executes on the same pinned inputs to reach the same verdict on one change. Use when a change touches authentication, row-level security, grants, migrations, secrets, CI security steps, a model route or its data path, an AI-usage or security document, or an AI coding tool's boundary; when a project's rule pack names a trigger; or when a second blind run or a comparison of two runs is wanted.
allowed-tools: Read, Grep, Glob, Bash(git *)
source: keel@1.0.0
---

# Security lane

The lane reviews one change and returns one verdict. The verdict is a function of pinned inputs
and the rules in `spec.md` (this directory) and in the project's rule pack. The lane holds no
authority of its own, edits nothing, and never reads data.

Read `spec.md` in full before the first step. It is the contract. This page is the map of it.

## Files here

| File | What it is |
|---|---|
| `spec.md` | The specification: triggers, inputs, procedure, checklists, severity tests, evidence rules, the verdict decision table, the output form, answer tags, independence, how two runs are compared |
| `review-template.md` | The output file skeleton. Fill every field; delete none |
| `rule-pack.md` | How a project binds a rule pack, how a runner finds and pins it, what is taken from each file at which step, what a missing file does, and the shape of each file |

## Where the project's rules are

A project binds the lane with `.keel/security-lane.json` at the root of its coordination
repository:

```json
{
  "rulePack": "docs/security-lane",
  "register": "docs/security-lane/findings-register.md",
  "duePoints": "docs/security-lane/due-points.md",
  "reviews": "handoffs"
}
```

`rulePack` is a directory holding `README.md`, `rulings.md`, `sources.md`, `checklist.md`,
`conventions.md`, `findings-register.md`, `due-points.md` and `owners.md` (spec § 2.3). The pack
is pinned at the repository's HEAD sha when the run starts. Without the file, the lane runs the
generic checks (spec § 4.1, § 4.2) only and the review header says `rule pack: none`.
`rule-pack.md` has the resolution order, the per-file reading and what a missing file does.

## The procedure, in one page

Each step is spec § 3; the numbers match.

1. **Scope.** Resolve the change to shas. List the files. Mark the triggers (T1 to T9). Set the
   tier: SMALL only when nothing a user sees changes, fewer than 50 lines, and no trigger T1 to T8
   applies; otherwise REAL. Record the due point the change itself lands at (`due-points.md`, or
   `merge`); "at or before this change" means at or before it.
2. **Pin.** Fill the header's inputs table: this spec (path, sha, `git hash-object`), the change,
   the rule pack, the register, every source read, every estate record (path, commit, date), the
   runner. `NOT READ` for anything you could not read.
3. **Prior state.** From the register: every row whose surface overlaps the change. From
   `rulings.md`: the rulings that apply, by id; and `inputs not applied` for any ruling the change
   cites that is not listed.
4. **Checklist.** One result per applicable row from § 4.1, § 4.2 and the pack's `checklist.md`:
   `Met`, `Met (text)`, `Not met`, `N/A` (with the rule's scope words) or `UNKNOWN`. No row omitted.
   The rule's own check sentence beside the result. For G-AI-2, grep every user-facing file at
   the pinned product sha for the no-AI phrases (the pack's `conventions.md`, or the spec's
   default list) and map every hit to the change's switch list, to a finding, to `stays true`
   (scope words quoted) or to `not a no-AI claim`. An unmapped hit is M2 in text a user sees
   and L3 in a comment or an internal plan.
5. **Execute, do not read.** Every control the change adds or describes is `UNKNOWN` until a
   two-sided receipt exists. For a document, each missing receipt becomes a condition. A control
   described in the present tense that does not exist at the pinned product sha is also an M2
   finding (G-AI-5).
6. **Findings.** From every `Not met`, every `UNKNOWN` whose must-know-by step is at or before the
   change's due point, and every open register row due at or before this change. An `UNKNOWN` due
   later is a condition, not a finding. One defect at one place is one finding, at the highest
   level of the rules it breaks; the same defect at several places is one finding that lists them.
   Each: `F<n>`, level, test id, `path:line@sha`, rule id, smallest fix, owner, due point.
7. **Severity.** Spec § 5: the first test that holds sets the level; data class caps it; reachable
   means at the head sha.
8. **Verdict.** Spec § 7.1 decision table. Write the verdict line:
   `VERDICT: <verdict> at <head sha> · round <n> · HIGH <h> · MED <m> · LOW <l> · rule <V#>`.
9. **Conditions.** One receipt or record per condition: `C<n>`, record, by whom, before which due
   point (the earliest step at which what it guards first exists or runs), what it discharges. A
   finding's fix and upkeep of the pack are not conditions.
10. **Questions and answers.** `Q<n>` to owners; `A<n>` to the change's own numbered items, each
    with one tag: `[rule]`, `[judgement]`, `[owner: <who>]`, `[not applied]`. A rule outranks a
    judgement.
11. **Not checked.** What, why, and the instrument that could.
12. **Record.** One new file in the project's review location, in the template's order, in this
    turn, with the register rows for its findings in the same commit. Immutable once posted. A
    runner with no write tool (the plugin's agent) returns the whole review with the file name on
    its first line; whoever dispatched it writes the file unchanged.
13. **Second run.** For a REAL change, a blind second runner repeats 1 to 12 on the same pins,
    with the pack and register pinned at the commit before the first run's. A pack row that
    cites a review of the change breaks blindness (spec § 10.1). A blind runner is started from
    a session that did not author the change or its review (spec § 10.2). The comparison
    (spec § 11) is a third file. The first verdict binds only after it. Reproduction of the
    lane itself is shown on a change the spec and pack were not written from; spec § 13 says
    whether it has been (spec § 10.5).

## What the lane never does

Writes product code; edits the change; pushes, merges or deploys; runs a cloud CLI; reads rows,
env values or secret values; gives a legal reading; applies a ruling not in `rulings.md`; signs
with a HIGH or, in round 1, a MED; edits a posted review; reads another run's output before its
own is posted.

## What the harness enforces

In Claude Code, run every git command the spec and the rule pack name through the plugin's
read-only git wrapper, with the same subcommand and arguments:

```
git <subcommand> [options] [revisions] [-- paths]
```

The subcommands are `rev-parse`, `show`, `log`, `diff`, `ls-tree`, `cat-file`, `hash-object`,
`grep` and `status`; put `--repo=<dir>` first to read another repository (the top level of its
work tree; `status` runs only in the working directory). Write arguments as
plain words or quoted strings. Use Read, Grep and Glob for files in the working tree. The no-AI
phrase sweep is `grep -n -i -e '<phrase>' <sha> -- <paths>` through the wrapper.

What Claude Code itself enforces, as opposed to what this page asks:

- **The pre-approval.** `allowed-tools` pre-approves Read, Grep, Glob and that one command,
  with the plugin's path filled in. It restricts nothing: any other command goes through the
  session's own permission rules, as it would without the skill. A Bash rule is a prefix
  match, so a raw git grant such as `git grep *` would also pre-approve `git grep -O<program>`
  and `git log *` would pre-approve `git log --output=<file>`; the skill grants no raw git.
- **The wrapper** (`scripts/security-lane-git.mjs`). It runs only the subcommands above and
  refuses every option it does not list, any global option (`-c`, `-C`, `--git-dir`,
  `--work-tree`, `--exec-path`), every option that runs a program or writes (`-O`,
  `--open-files-in-pager`, `--output`, `--ext-diff`, `--textconv`, `--filters`,
  `--show-signature`, `%G` formats with or without a `%+`, `%-` or `% ` modifier, `-w`,
  `--no-index`), and an option hidden as another option's value. It runs git with no shell, a
  fresh environment, no global or system config, no user-wide attributes file, and config that
  turns off the pager, fsmonitor, hooks, gpg, submodule recursion and network transports, shows
  a submodule change as one line (`--submodule=short`, so no child diff runs with the
  submodule's own config), and refuses a bare repository that git would otherwise find by
  discovery (`safe.bareRepository=explicit`), so a directory a commit lays out as a git dir is
  never used as a repository. It runs git by an absolute path found on PATH before anything is
  spawned: only absolute PATH entries count, and a git inside the working directory, the
  `--repo` directory or any work tree enclosing either is skipped (as written and with symlinks
  resolved), so a change cannot commit the git the wrapper runs; the child's PATH keeps only the
  entries that passed, and with no such git the call is refused. It runs only inside a git work tree (`hash-object` may also run
  outside one), and `--repo` must be the top level of one. A diff names two revisions or one
  range, each of which must resolve, never the work tree or a file. `status` runs only in the
  working directory, with attributes from the empty tree instead of the work tree's
  `.gitattributes`, so no committed file can select a clean filter for it. `hash-object` hashes
  the file's bytes (`--no-filters`), which for a file with no clean filter or line-ending
  attribute is the hash plain `git hash-object` gives.

  What the wrapper does not bound: git still reads the repository's own `.git/config`, which no
  commit can write, for any setting it does not override; so `status` runs a clean filter only
  when that config defines one and the repository's own `.git/info/attributes` selects it.
- **The agent.** The plugin's `security-lane` agent has no write tool, and the plugin's
  PreToolUse hook (`scripts/security-lane-guard.mjs`, in `hooks/hooks.json`) denies every Bash
  call the agent makes except the wrapper, named by its absolute path (a relative one could
  name a different file in the directory Bash runs in) and run by the node running the guard,
  also named by its absolute path (its `process.execPath`, or a path that resolves to it, and
  outside the repository under review). A bare `node` is denied: the shell looks it up on PATH,
  where an empty, `.` or relative entry would find a `node` the change committed and run it in
  place of the wrapper. The denial names both paths, so the agent's calls take the form
  `<node> <plugin>/scripts/security-lane-git.mjs <args>` in place of the `node` shown above.
  Not enforced: the hook command (`node "<plugin>/scripts/security-lane-guard.mjs"`) resolves
  `node` through PATH, because hooks.json cannot portably name node by an absolute path, so a
  committed `node` found there runs in place of the guard and the call falls through to the
  session's permissions; and the inline pre-approval above resolves `node` through PATH
  when the skill or the command runs in the main session, where the guard decides nothing.
  Both rest on the session's PATH, not the harness. The guard fails open: if it times out (10 s), if node
  is missing or the script crashes before it prints a decision, or if the session runs no plugin
  hooks, Claude Code lets the call through to the session's own permission rules and mode. See
  the agent file for what that bounds.

Everything else in this file is prose: the procedure, blindness, the evidence form, the verdict,
and "never read env or secret values" (the Read tool reads any file the session can). If this
skill runs inline in a session, only the pre-approval above applies to it. A person or another
harness running the spec has none of these bounds.

## Running it outside Claude Code

The spec is a plain markdown file. A Codex task, another agent's handoff, or a person starts
with the pre-filled header (the pins) and the sentence "Run the procedure in `spec.md`; write
the result in the form of `review-template.md`". Nothing else differs between harnesses. A
difference between two runners that traces to the harness is a defect in `spec.md`, posted at
its line (spec § 12).
