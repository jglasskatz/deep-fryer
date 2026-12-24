# A city staff guide to evidence and action

Use **Admin → City action plan** to assign follow-up work on published measures. Use **Admin → Research evaluation** to check what the research process gets wrong. Both pages belong to the authenticated web application. Neither is part of the public portrait or the static Pages site.

## Prepare a council discussion

1. Open **Evidence**. Select **Off track or worsening** or **Data gaps**, or search for a measure. Read the observation year, unit, geography, source and target before assigning work. The plan compares observations with a matching indicator key, unit and geographic scale. This can leave fewer comparable years than the public history. **Check target** means staff should confirm the target unit before comparing it with the observation. When an edited value has a separate supporting source, open both links. A trend and a shortfall are different questions. A measure can be improving and still fall short.
2. Select **Add action**. Name a specific deliverable, a responsible department and a due date. For example, ask Housing to verify the renter denominator against a city table before recommending an intervention. The title, department, deadline and status can appear in a brief. Staff notes are visible to other staff on the portrait.
3. Return to **Actions** to filter by status or search by department. Editors can revise work or mark it completed. Deadlines before the displayed UTC day are overdue unless the action is complete. When a colleague saves first, reload and reconcile their edit. A retired indicator keeps its action history and displays a warning.
4. Select **Include in brief** for the items on the agenda. Open **Council brief** to review the current evidence and print or save a PDF. The selection lasts until reload and survives filtering. The print view omits staff notes, unselected records and controls. A sample portrait keeps its synthetic notice. Source URLs print with the references. Review the brief before sharing it.
5. Ask who benefits and who might bear costs, including outside the city. Name the outcome that would count as success and when it can next be measured. If policy analysis is enabled, editors can follow the link to investigate proposals separately. Completing a task cannot move a Doughnut indicator. A new measurement still needs research, review and publication.

Viewers can read the register and prepare a brief. Editors and owners can write. The current publication supplies the evidence at the time of viewing. Save a dated PDF to preserve the exact version presented. The city table stores no public posts and sends no reminders.

## Investigate research failures

Open **Research evaluation** as an editor. Select two finished runs and compare the same indicators. Use the dimension and cause filters to inspect the baseline and candidate decisions. Follow a decision into the review queue to check the source. The comparison uses the most recent decision on a finding. Changed units or scales, ambiguities, malformed records, gaps and absent findings cannot earn improvements. When one edit, rejection or research request covers several findings, the dashboard keeps them visible outside the calculation. The history has no explicit batch ID. It groups the same reviewer, dimension, run, action and timestamp to the millisecond, so concurrent actions may also be withheld. At the 5,000-label limit the comparison is withheld.

A correction following a verifier pass merits a closer look. A correct number can still refer to the wrong population or fail to support an inference about a policy. Check for bulk approvals, selection effects and shifts in data year or definition before concluding that a strategy improved. These are operational indicators of staff agreement. Independent human adjudication is still needed to measure accuracy.

For a recurring problem, [curate a private test](research-experiments.md#grow-a-private-adversarial-holdout) with both flawed and sound answers. Inspect the underlying evidence again, remove private material, freeze the rubric and compare fresh readers. The lab does not pull tenant data or send it to providers. A strategy change should survive the existing cases and a fresh unseen comparison before rollout.

## Reproduce the demo

Use a disposable, empty local PostgreSQL database, the repository's pinned pnpm and installed dependencies. The database owner needs the repository's normal migration privileges. Use local development authentication only, without production configuration. The demo uses the existing synthetic publisher, which makes the local Coastview portrait visible on this development server. Never point it at a real organization.

```sh
createdb city_cycle_test
export DATABASE_URL=postgres://localhost/city_cycle_test
node --import tsx packages/db/src/migrate.ts
node --import tsx scripts/create-tenant.ts --slug coastview --name 'City of Coastview' --owner staff@example.invalid --region California
node --import tsx scripts/seed-demo-data.ts --org coastview
ALLOW_MUTATING_UI_FIXTURES=1 node --import tsx scripts/seed-evaluation-demo.mjs
pnpm --filter @deep-fryer/web exec next dev --hostname 127.0.0.1 --port 4159
```

Adjust the local PostgreSQL user and port as needed. Create and seed the portrait once. The evaluation fixture checks for the sample flag and is safe to rerun. It creates two completed synthetic runs and 15 simulated staff decisions. It schedules no worker jobs. The simulated sources have no live evidence files.

| Try it | Expected result |
| --- | --- |
| [Compare runs](http://127.0.0.1:4159/coastview/admin/research/evaluation) | Six comparable indicators. Approvals rise from 3/6 to 4/6. Two outside the comparison. |
| Filter to Air pollution | A new correction following a verifier pass. An annual mean was confused with a daily peak. |
| [Open the plan](http://127.0.0.1:4159/coastview/admin/plan) | Create a Housing action and an Air Pollution action. Reload and mark Housing complete. The measurement stays the same. |
| Select only Housing and print | The brief contains the synthetic label, the assigned department, the due date, the status and the measured outcome. No second action or staff notes appear. |

The offline [experiment registry](research-experiments.md) also works without PostgreSQL. To run the database-backed regression checks on a migrated test database, use the commands below.

```sh
pnpm --filter @deep-fryer/db exec vitest run src/city-actions.test.ts
pnpm --filter @deep-fryer/web exec vitest run lib/city-plan.test.ts lib/city-plan-actions.test.ts lib/research-evaluation.test.ts
pnpm --filter @deep-fryer/research exec vitest run src/lab
```
