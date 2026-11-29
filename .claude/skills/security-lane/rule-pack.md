# Loading a project's rule pack

The reference half of the `security-lane` skill for the rule pack: how a project binds one,
how a runner finds and pins it, what the runner takes from each file at which step, what a
missing file does to the review, and the shape of each file. The rules themselves are in
`spec.md` § 2.3, § 2.4 and § 10.4; this page does not change them.

## 1 · The binding file

A project binds the lane with one file at the root of its coordination repository:

`.keel/security-lane.json`

```json
{
  "rulePack": "docs/security-lane",
  "register": "docs/security-lane/findings-register.md",
  "duePoints": "docs/security-lane/due-points.md",
  "reviews": "handoffs"
}
```

| Key | Meaning | Default when absent |
|---|---|---|
| `rulePack` | Directory holding the pack files (§ 3), relative to the repository root | none: the lane runs the generic checks only |
| `register` | The findings register the lane reads at step 3 | `<rulePack>/findings-register.md` |
| `duePoints` | The list of named steps a due point may name | `<rulePack>/due-points.md` |
| `reviews` | Directory where a review file is posted (spec § 3 step 12) | `handoffs` |

The coordination repository is where reviews, rulings and the register live. It is often not
the product repository. The product repository receives no lane file.

## 2 · How a runner finds and pins the pack

In this order. The first that applies wins; the header records which.

1. **A pre-filled header.** If the dispatcher gave a header naming the pack's path and sha, use
   it as given. Do not re-resolve it.
2. **The working directory's binding file.** Read `.keel/security-lane.json`. Pin the pack at
   the repository's HEAD: `git rev-parse HEAD`. If `git status --porcelain -- <rulePack>` shows
   any change, the pack is not pinned: record it `NOT READ (uncommitted changes)` and treat every
   pack row as `UNKNOWN`.
3. **A pack handed over as plain files** (a snapshot that is not a git checkout). Pin each file
   by its content hash, `git hash-object <file>`, and list every file with its hash in the
   header's inputs table. The header's `rule pack` field then reads `<path>, by file hash`.
4. **Nothing.** The header says `rule pack: none`, and the review runs spec § 4.1 and § 4.2 only.

A pack is read at one sha for the whole run. A ruling or register row that changes during the
run is not folded in (spec § 10.4); the next round pins the new sha.

A second run on the same change (spec § 3 step 13) pins the pack and the register at the commit
before the first run's commit, so the first run's register rows and any ruling made in answer to
it are not in its inputs. The dispatcher says so in the pre-filled header's `blind` field. A pack
handed over as plain files (case 3) is handed over as it stood before the first run.

## 3 · What the runner takes from each file, and when

| File | Step (spec § 3) | What is taken | What the review shows |
|---|---|---|---|
| `README.md` | 2 | The pack's owner and its change table; that the sha pinned is the one being read | the pack row of the inputs table |
| `rulings.md` | 3 | The closed list of rulings, by id; which apply to this change | § 8.2 `Rulings applied`; `inputs not applied` for any ruling the change cites that is not here |
| `sources.md` | 4 | For each source document: title, version, section ids, where a readable copy is; whether the coordination repository holds the text or a paraphrase | each checklist row's "the rule's own check sentence"; a paraphrase is marked as one (spec § 6) |
| `checklist.md` | 4 | Every project row whose trigger applies, with its check sentence and must-know-by step; project triggers (`T9`) | § 8.3, one result per row, in id order, after the generic rows |
| `conventions.md` | 4 | Mechanical check sentences that govern a file scope | a row per convention whose scope the change touches |
| `findings-register.md` | 3, 6 | Every row whose surface overlaps the change; every open row due at or before this change | § 8.2 prior state; a finding per open row not discharged (M4) |
| `due-points.md` | 6, 9 | The ids a due point may name, and their order | every finding's and condition's `Due` / `Before` field |
| `owners.md` | 10 | The decisions the lane does not make, and who makes each | `Q<n>` questions and `[owner: <who>]` tags (spec § 9) |

A runner reads the whole pack before step 4. It does not read a file for the first time in the
middle of the checklist pass.

## 4 · A missing or unreadable file

The pack is never silently narrowed. Each gap has a fixed effect:

| Missing | Effect |
|---|---|
| the whole pack | `rule pack: none`; generic rows only |
| `rulings.md` | No ruling is applied. Every ruling the change cites is `[not applied]`, with its effect and a question to the pack's owner |
| `sources.md` | Every project row's check sentence is quoted from `checklist.md` and marked as a paraphrase |
| `checklist.md` | Generic rows only; the header inputs table lists the file `NOT READ` |
| `conventions.md` | No convention row; the file is listed `NOT READ` |
| `findings-register.md` | Step 3 is `NOT RUN`, stated in § 8.5; any SIGNED verdict is conditional on it (spec § 2.4) |
| `due-points.md` | Every due point is a LOW finding (L3) and the runner uses the spec's own must-know-by step for the row |
| `owners.md` | Every owner decision becomes a `Q<n>` to "the pack's owner" from `README.md`; if that is also missing, to the requester |

## 5 · The shape of each file

Column order is fixed so two runners cite the same thing by the same id. A pack may add
columns after these; it never removes or reorders them.

- `README.md`: what the pack is; its owner; how it is pinned; a `Files` table; a `Changing the
  pack` table with one dated row per change. Content under one row never changes.
- `rulings.md`: `# | id | date | paraphrase | used by`. Closed list. A row is never edited; a
  later ruling that changes an earlier one is a new row naming the one it replaces. A second
  table lists rulings the change cited that were not applied, with the effect if applied.
- `sources.md`: one section per source: title, version, then `section | what the lane takes
  from it | used by`, then where a readable copy is. Cite by title and section; do not copy a
  source's text at length.
- `checklist.md`: a project triggers table (`id | trigger`), then
  `id | generic row | check | source | trigger | known before`. Each row keys to a generic row
  in spec § 4 or says `project-only`. A rows-marked-N/A table may follow, with the scope words.
- `conventions.md`: `id | map key | check sentence | scope | quoted at | used by`, and a short
  section on how a runner applies them. Then a `No-AI phrases` list: the phrases the G-AI-2 grep
  (spec § 3 step 4) looks for in this project, one per line, and the file scope it greps. With
  no list, the runner uses the spec's default phrases.
- `findings-register.md`: `id | sev | state | finding | due | restated at | used by`. State is
  one of `open`, `decided`, `discharged`. A reconstructed row says so. `restated at` names the
  record the row was written from, which is never a review of a change still under review.
- `due-points.md`: `id | step | what it is | source`, then the order of the steps.
- `owners.md`: `id | owner | decision | used by`, then what stays with the runner.

## 6 · What a pack must not hold

A pack is read by every runner, in every harness, and is often shared outside the project. It
holds rules, ids and citations, not the material they point at:

- no policy or standard text copied at length; cite by title, version and section;
- no hostnames, addresses, endpoint names, resource or subscription identifiers, account names
  or email addresses;
- no secret values, key values or connection strings, and no key names beyond those the
  checklist needs;
- no real data of any class, and no rows from any store;
- no row, result or citation from a review of a change that is still under review: the register
  rows a review adds join the pack in that review's own commit (spec § 3 step 12), a second run
  on the change pins the commit before it (spec § 10.1), and a ruling made in answer to the
  review joins `rulings.md` in or after that commit (spec § 10.4);
- no column that records an earlier run's result beside a checklist row, and no citation of a
  review's finding, condition, item number or line in a `used by`, `source` or `quoted at`
  column. Provenance of a reconstructed row is kept in a file outside the pack.

A pack that breaks the first four is itself a finding (G-SEC-5, H3 if a secret value is present)
on the commit that added it. A pack that breaks the last two makes any run that read it not
blind (spec § 10.1); the run's header says so.

## 7 · Changing a pack

A change is a commit to the coordination repository with a dated row in the pack's `README.md`
change table. A review never edits the pack. A review that finds the pack ambiguous records both
readings in § 8.5 and uses the worse one for the change (spec § 0, § 12); the fix is a pack
commit the next round pins.
