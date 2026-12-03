---
title: Deep research configurability — dimensions, metrics, thresholds & custom indicators
repo: deep-fryer
status: draft
owner: Joe
created: 2026-12-03
nodes: ["any-city-build", "shared-contract", "research-worker", "web-app"]
ticket_prefix: cfg
---

# Deep research configurability — dimensions, metrics, thresholds & custom indicators

**Goal.** Let `/start` users drill down under an **Advanced** toggle into every layer of a research run — dimensions, individual metrics/indicators, targets/thresholds & rationales, recency/scale/source tiers, research strategy, and user-defined custom metrics or custom dimensions — while fixing the underlying config/scoring weaknesses exposed across provisioning, planning, waivers, and worker scoring.

**Status of this doc.** Draft created on 3 December 2026 after auditing the config pipeline end-to-end. Cards are `planned`; awaiting operator decision ("build now, or spec first?") before switching a card to `building` and editing application code.

---

## Code weaknesses exposed by config audit

1. **Custom metrics & custom dimensions lose `key` and `threshold_ref` (`apps/web/lib/dimension-admin-actions.ts`, `apps/web/components/admin/DimensionEditor.tsx`, `apps/web/lib/planned-indicators.ts`, `packages/research/src/plan.ts`, `apps/worker/src/session.ts`):**
   - `createDimension` creates custom indicators with `{ name, unit: '' }` — no stable `key` slug and no `scoring.threshold_ref`.
   - `DimensionEditor` adds blank indicators (`{ name: '', unit: '', target: null }`) with no field for `key`, `threshold_ref`, scoring direction (`higher_is_better` / `lower_is_better` / `band`), or `scale`; `Level %` stays `readOnly` and `target` edits do not write back to `threshold_overrides`.
   - `plannedIndicatorsForDimension` falls back to `threshold_ref: ''` for non-framework indicators, so `renderThresholds` emits `"no framework threshold — scoring happens in review"` and `rescoreIndicatorPayload` skips scoring even when an override was saved under `<dimSlug>.<indSlug>`.
   - Custom dimensions saved with 0 indicators still produce a dimension session in `renderPlan()` with an empty `indicator_list`.

2. **`/start` onboarding drops custom dimensions, metric edits, and portrait policies (`apps/web/lib/waiver-actions.ts`):**
   - `startHostedPortraitCheckout` calls `provisionTenant()`, which seeds all 21 framework rows unconditionally (never creating custom dimension rows and never archiving/omitting unselected dimensions when picking a custom subset).
   - `inArray(dimensions.slug, data.selectedDimensions)` only finds framework rows; custom dimension slugs fail lookup or get dropped.
   - `createPlannedRunIn` receives neither custom indicator lists, `threshold_overrides`, `recency` / `scale_policy` / `source_priority`, `reviewerNotes`, nor `strategy`; `startHostedPortraitCheckout` only mutates `run.plan.models` after planning.

3. **Waivers do not preserve full advanced config (`packages/db/src/schema.ts`, `apps/web/lib/waiver-actions.ts`):**
   - `research_waiver_requests` only stores `dimensionMode`, `selectedDimensions`, `modelOptionId`, and `carbonFree`. Reviewing/approving a waiver grants credits but cannot auto-provision the detailed metrics, thresholds, or custom dimensions requested.

4. **Run cost estimation ignores indicator chunking and strategy (`packages/core/src/credits.ts` vs `apps/web/components/admin/NewRunForm.tsx`):**
   - `NewRunForm` sums `dimensionResearchSessions(indicatorCount)` across dimensions (`> MAX_INDICATORS_PER_RESEARCH_SESSION` splits into multiple sessions) and scales by strategy (`standard` / `hybrid` / `deep`), whereas `estimateConfiguredRun()` multiplies flat `dimensionCount * rawUsdPerDimension`.

5. **Settings threshold overrides assume manual framework ref strings (`apps/web/components/admin/SettingsForms.tsx`):**
   - Custom metric threshold overrides require typing raw string keys that are unlinked from `DimensionEditor` / `plannedIndicatorsForDimension`.

---

## Cards

## cfg-01 Unified portrait & run configuration contract + scoring bridge
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"cfg-01","scopes":["packages/core/src/credits.ts","packages/core/src/credits.test.ts","packages/core/src/validators.ts","packages/core/src/scoring.ts","apps/web/lib/planned-indicators.ts"]} -->

Define a typed, size-bounded `AdvancedPortraitConfig` schema shared by `/start`, `/admin/waivers`, provisioning, planning, and cost estimation:
- Selected framework dimension slugs + per-dimension indicator toggle/edit list (slug, name, unit, target, direction, scale, rationale) + per-dimension research notes (`reviewerNotes`).
- User-defined custom dimensions (`ring`, `name`, `slug`, `description`, indicators with `unit`, `target`, `direction`, `scale`, `rationale`).
- Research policies (`strategy`: `standard | hybrid | deep`, `recency.default_max_age_years` + per-dimension overrides, `scale_policy.default_accepted` + per-dimension overrides, `source_priority.tiers`).
- Update `plannedIndicatorsForDimension` so indicators derive stable `slug`s and fallback `<dimSlug>.<indSlug>` `threshold_ref`s cleanly whenever an override or custom threshold exists, and prevent planning 0-indicator sessions.
- Update `estimateConfiguredRun()` to account for `dimensionResearchSessions(indicatorCount)` per dimension and chosen research strategy.

**Acceptance check.** Pure schema + estimator + `plannedIndicatorsForDimension` unit tests verify: custom dimension indicators carry non-empty `slug`, `unit`, and `threshold_ref` (`<dim>.<ind>`); `resolveThreshold` + `rescoreIndicatorPayload` score custom metrics deterministically; 0-indicator dimensions are rejected cleanly; dense (`>5` metrics) dimensions count multi-session cost accurately.

## cfg-02 Persist & apply advanced config in provisioning, `/start` checkout, and waivers
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"cfg-02","scopes":["packages/db/src/schema.ts","packages/db/migrations/0030_advanced_portrait_config.sql","packages/db/src/provision.ts","packages/db/src/billing.ts","apps/web/lib/waiver-actions.ts"]} -->

Wire `AdvancedPortraitConfig` cleanly through DB & onboarding:
- Add nullable jsonb `advanced_config` column to `research_waiver_requests` in migration `0030`.
- Extend `provisionTenant` / helper `applyAdvancedPortraitConfig(tx, { tenantId, config })` so `/start` persists customized `tenant_config` (`source_priority`, `recency`, `scale_policy`, `threshold_overrides`), updates/prunes indicators on framework dimensions, inserts user-defined custom dimensions + draft v1 indicators with populated `key` + `scoring.threshold_ref`, and plans `createPlannedRunIn` with exact `dimensionIds`, `reviewerNotes`, and `strategy` before setting `plan.models`.
- Ensure waivers preserve `advanced_config` for operator inspection in `/admin/waivers`.

**Acceptance check.** Integration/unit tests verify provisioning a portrait with (a) deselected indicators, (b) overridden target + rationale, (c) a custom metric inside a framework dimension, and (d) a brand-new custom dimension produces matching `tenant_config`, `dimensions`, `dimension_versions`, and `research_runs.plan` prompts with `threshold_ref` and unit intact.

## cfg-03 Fix existing admin gaps (`DimensionEditor`, `createDimension`, and `NewRunForm`)
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"cfg-03","scopes":["apps/web/lib/dimension-admin-actions.ts","apps/web/components/admin/DimensionEditor.tsx","apps/web/components/admin/NewRunForm.tsx","apps/web/lib/actions.ts"]} -->

Fix the weaknesses exposed in post-creation admin pages too:
- Update `createDimension` to generate stable indicator `key` slugs, accept `unit` + threshold (`target`, `function`, `scale`, `rationale`) per seeded indicator (instead of blank `unit: ''`), and write corresponding `threshold_overrides` entries in `tenant_config`.
- Update `DimensionEditor` so adding/editing an indicator lets owners set its `unit`, scoring `function` / `target` / `scale` / `rationale`, and automatically populates/preserves `key` & `scoring.threshold_ref` (`<dimSlug>.<indSlug>`) on save.
- Keep `NewRunForm` session count & cost synchronized cleanly with per-dimension indicator counts.

**Acceptance check.** Form validation & server-action tests verify adding a custom metric or custom dimension in admin preserves `key`, `unit`, and `threshold_ref` across save -> plan -> `renderThresholds`.

## cfg-04 Advanced drill-down & custom metric/dimension builder on `/start`
<!-- keel:status=planned -->
<!-- keel:ticket={"id":"cfg-04","scopes":["apps/web/components/onboarding/StartResearchFlow.tsx","apps/web/app/start/page.tsx"]} -->

Keep `/start` simple by default while exposing full drill-down power under **Advanced research configuration**:
- Default view stays uncluttered (Place + Standard vs Custom dimensions + Model/Carbon-Free).
- Expandable **Advanced configuration** panel inside Step 2 & Step 3 lets users:
  - Toggle individual indicators within each dimension, customize metric unit/target/direction (`higher_is_better` / `lower_is_better` / `band`)/rationale, or add a custom metric to any framework dimension.
  - Create custom dimensions (`+ Add custom dimension`: Social Foundation or Ecological Ceiling, name, slug, metrics + targets/units).
  - Tune **Research policies**: strategy (`standard` / `hybrid` / `deep`), recency window (`max_age_years`), accepted geographic scale order, source priority tiers, and per-dimension research notes.
  - See live session count and updated cost estimate as indicators, custom dimensions, or strategy change, and persist draft state safely across sign-in redirects (`sessionStorage`).

**Acceptance check.** Interactive browser & component tests verify standard flow remains 1-click while opening Advanced allows toggling metrics, adding a custom metric & custom dimension, updating strategy/recency/scale, observing live `$` estimate updates, and submitting both Checkout and Waiver requests with full config intact.
