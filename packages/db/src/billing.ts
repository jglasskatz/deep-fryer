import { and, desc, eq, gte, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import {
  DEFAULT_MIN_CREDIT_START_CENTS,
  POLICY_ANALYSIS_SESSIONS,
  RESEARCH_PROVIDERS,
  checkResearchQuota,
  computeCreditChargeCents,
  defaultOperatorResearchConfig,
  effectiveLimits,
  standing,
  standingMessage,
  weightedSessionCredits,
  type FirstDoughnut,
  type OperatorResearchConfig,
  type ResearchPlan,
  type ResearchProvider,
  type ResearchQuotaCheck,
  type StrategyName,
} from '@deep-fryer/core';
import type { DbExecutor } from './client.js';
import {
  deploymentSettings,
  dimensions,
  donations,
  organizationApiKeys,
  organizationCreditLedger,
  organizationMembers,
  organizations,
  policyAnalyses,
  portraitHostSubmissions,
  researchFundingEnum,
  researchRuns,
  researchWaiverRequests,
  subscriptions,
  tenantMembers,
  tenants,
  type Organization,
  type OrganizationCreditLedgerRow,
  type PortraitHostSubmissionRow,
  type ResearchWaiverRequestRow,
  type Subscription,
  type WaiverKind,
  type WaiverStatus,
} from './schema.js';

/**
 * Billing reads (SPEC-v4 §3). Usage is computed from research runs rather
 * than kept in a separate ledger: runs are durable records already, so the
 * number on the billing page is reconstructable from the audit trail.
 */

export async function subscriptionFor(
  db: DbExecutor,
  organizationId: string,
): Promise<Subscription | null> {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.organizationId, organizationId));
  return row ?? null;
}

/**
 * Lock the organization's subscription row for the rest of the transaction.
 * The research gate takes this lock before reading usage so two concurrent
 * applies cannot both pass a quota that only fits one of them.
 */
export async function lockSubscription(
  tx: DbExecutor,
  organizationId: string,
): Promise<Subscription | null> {
  const [row] = await tx
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.organizationId, organizationId))
    .for('update');
  return row ?? null;
}

/**
 * Research sessions of the plan's allowance an organization has used since
 * `since` — the start of its current billing period: its research runs
 * applied since then and its policy analyses created since then, counting
 * only those the research gate funded from the plan (`funding = 'plan'`,
 * stored on the row when the gate let it through — migration 0012). Runs
 * still queued or running count their full planned session list (a
 * reservation); finished runs count only sessions that did not fail — the
 * customer never pays for our infrastructure failures. A policy analysis is
 * one session unless it failed.
 *
 * There is no upper bound, on purpose. The period's recorded end is only as
 * fresh as the last Stripe sync; bounding the count by it would leave every
 * spend after a stale end uncounted — an allowance that never runs down.
 * Counting everything since the period began charges such spends to the
 * period on record, so the gate still stops at the allowance (and core
 * standing stops a row that stays stale past STRIPE_SYNC_GRACE_MS). When the
 * period does renew, `since` moves to the new start.
 *
 * Sessions paid for with the organization's own Anthropic API key are not
 * part of this number, before or after the key is removed: they never ran on
 * the plan (SPEC-v7 §4). researchSessionsOnOrganizationKey counts them, for
 * the billing page.
 */
export async function researchSessionsUsed(db: DbExecutor, organizationId: string, since: Date): Promise<number> {
  return researchSessionsFunded(db, organizationId, since, 'plan');
}

/**
 * Research sessions since `since` that ran (or are reserved to run) on the
 * organization's own Anthropic API key — the same counting rules as
 * researchSessionsUsed, for the other funding. Informational: no allowance
 * applies to them; the billing page lists them next to the plan's meter.
 */
export async function researchSessionsOnOrganizationKey(
  db: DbExecutor,
  organizationId: string,
  since: Date,
): Promise<number> {
  return researchSessionsFunded(db, organizationId, since, 'organization_key');
}

/** The count behind researchSessionsUsed and researchSessionsOnOrganizationKey, for one funding. */
async function researchSessionsFunded(
  db: DbExecutor,
  organizationId: string,
  since: Date,
  funding: ResearchFunding,
): Promise<number> {
  const rows = await db
    .select({
      used: sql<number>`coalesce(sum(
        ceil(
          (CASE WHEN ${researchRuns.status} IN ('planned', 'running')
            THEN jsonb_array_length(${researchRuns.plan}->'sessions')
            ELSE (SELECT count(*) FROM research_sessions s
                   WHERE s.run_id = ${researchRuns.id} AND s.status <> 'failed')
          END)
          * (CASE ${researchRuns.plan}->>'strategy'
              WHEN 'deep' THEN 3.0
              WHEN 'hybrid' THEN 1.5
              ELSE 1.0
            END)
        )), 0)::int`,
    })
    .from(researchRuns)
    .innerJoin(tenants, eq(tenants.id, researchRuns.tenantId))
    .where(
      and(
        eq(tenants.organizationId, organizationId),
        eq(researchRuns.funding, funding),
        gte(researchRuns.appliedAt, since),
      ),
    );
  // A policy analysis is one session (SPEC-v5 §2), counted from creation
  // (when it is queued) unless it failed — the same rule as research.
  const [analyses] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(policyAnalyses)
    .innerJoin(tenants, eq(tenants.id, policyAnalyses.tenantId))
    .where(
      and(
        eq(tenants.organizationId, organizationId),
        eq(policyAnalyses.funding, funding),
        ne(policyAnalyses.status, 'failed'),
        gte(policyAnalyses.createdAt, since),
      ),
    );
  return (rows[0]?.used ?? 0) + (analyses?.n ?? 0) * POLICY_ANALYSIS_SESSIONS;
}

/** Active (non-archived) portraits an organization holds. */
export async function portraitCount(db: DbExecutor, organizationId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tenants)
    .where(and(eq(tenants.organizationId, organizationId), isNull(tenants.archivedAt)));
  return row?.n ?? 0;
}

/** Distinct people with any role in the organization or any of its portraits. */
export async function seatCount(db: DbExecutor, organizationId: string): Promise<number> {
  const result = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM (
      SELECT ${organizationMembers.userId} AS user_id FROM ${organizationMembers}
        WHERE ${organizationMembers.organizationId} = ${organizationId}
      UNION
      SELECT tm.user_id FROM ${tenantMembers} tm
        JOIN ${tenants} t ON t.id = tm.tenant_id
        WHERE t.organization_id = ${organizationId}
    ) people`);
  return Number(result[0]?.n ?? 0);
}

export async function organizationForTenant(
  db: DbExecutor,
  tenantId: string,
): Promise<Organization | null> {
  const [row] = await db
    .select({ org: organizations })
    .from(tenants)
    .innerJoin(organizations, eq(organizations.id, tenants.organizationId))
    .where(eq(tenants.id, tenantId));
  return row?.org ?? null;
}

export async function organizationByStripeCustomer(
  db: DbExecutor,
  stripeCustomerId: string,
): Promise<Organization | null> {
  const [row] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.stripeCustomerId, stripeCustomerId));
  return row ?? null;
}

// ---- The organization's own API key (SPEC-v7 §4) -------------------------------
//
// The key itself is AES-256-GCM ciphertext (@deep-fryer/core/secrets) that only
// the worker decrypts (apps/worker/src/org-key.ts). Everything here reads and
// writes it without ever selecting `ciphertext`: the web app's role has no
// SELECT grant on that column (migration 0011), so these helpers work in a
// person's RLS context (userDb) as well as the system context, and a page can
// never put the ciphertext in its data by accident.

/** What may be shown about a key on file: which key (its hint) and when. */
export interface OrganizationApiKeyInfo {
  provider: ResearchProvider;
  keyHint: string;
  createdBy: string | null;
  createdAt: Date;
  validatedAt: Date | null;
}

const PROVIDER_ORDER = new Map<string, number>(RESEARCH_PROVIDERS.map((p, i) => [p, i]));

/** All provider keys on file for `organizationId`, without ciphertext, ordered canonically. */
export async function organizationApiKeysInfo(
  db: DbExecutor,
  organizationId: string,
): Promise<OrganizationApiKeyInfo[]> {
  const rows = await db
    .select({
      provider: organizationApiKeys.provider,
      keyHint: organizationApiKeys.keyHint,
      createdBy: organizationApiKeys.createdBy,
      createdAt: organizationApiKeys.createdAt,
      validatedAt: organizationApiKeys.validatedAt,
    })
    .from(organizationApiKeys)
    .where(eq(organizationApiKeys.organizationId, organizationId));
  return rows.sort(
    (a, b) => (PROVIDER_ORDER.get(a.provider) ?? 99) - (PROVIDER_ORDER.get(b.provider) ?? 99),
  );
}

/**
 * The organization's key on file (for `provider` if specified, otherwise the
 * primary key preferring `'anthropic'`), without its ciphertext; null when
 * none is stored.
 */
export async function organizationApiKeyInfo(
  db: DbExecutor,
  organizationId: string,
  provider?: ResearchProvider,
): Promise<OrganizationApiKeyInfo | null> {
  if (provider) {
    const [row] = await db
      .select({
        provider: organizationApiKeys.provider,
        keyHint: organizationApiKeys.keyHint,
        createdBy: organizationApiKeys.createdBy,
        createdAt: organizationApiKeys.createdAt,
        validatedAt: organizationApiKeys.validatedAt,
      })
      .from(organizationApiKeys)
      .where(and(eq(organizationApiKeys.organizationId, organizationId), eq(organizationApiKeys.provider, provider)));
    return row ?? null;
  }
  const all = await organizationApiKeysInfo(db, organizationId);
  return all.find((k) => k.provider === 'anthropic') ?? all[0] ?? null;
}

/**
 * Store (or replace) the organization's key for `provider` (default `'anthropic'`).
 * `ciphertext` must already be encrypted; the caller has validated the key with
 * the provider just now, so `validatedAt` is that moment. Nothing is returned —
 * in particular not the ciphertext, which the app role could not read back anyway.
 */
export async function upsertOrganizationApiKey(
  db: DbExecutor,
  values: {
    organizationId: string;
    provider?: ResearchProvider;
    ciphertext: string;
    keyHint: string;
    createdBy: string | null;
    validatedAt: Date;
  },
): Promise<void> {
  const now = new Date();
  const provider: ResearchProvider = values.provider ?? 'anthropic';
  const row = {
    ciphertext: values.ciphertext,
    keyHint: values.keyHint,
    createdBy: values.createdBy,
    // A replaced key is a new key: its "added" date is now, not the old one's.
    createdAt: now,
    validatedAt: values.validatedAt,
  };
  await db
    .insert(organizationApiKeys)
    .values({ organizationId: values.organizationId, provider, ...row })
    .onConflictDoUpdate({ target: [organizationApiKeys.organizationId, organizationApiKeys.provider], set: row });
}

/**
 * Remove the organization's key for `provider` (default `'anthropic'`).
 * Returns the hint of the key removed, or null when none was on file.
 */
export async function deleteOrganizationApiKey(
  db: DbExecutor,
  organizationId: string,
  provider: ResearchProvider = 'anthropic',
): Promise<string | null> {
  const [row] = await db
    .delete(organizationApiKeys)
    .where(and(eq(organizationApiKeys.organizationId, organizationId), eq(organizationApiKeys.provider, provider)))
    .returning({ keyHint: organizationApiKeys.keyHint });
  return row?.keyHint ?? null;
}

// ---- The research spend gate ------------------------------------------------------

/**
 * Who pays for a research spend (SPEC-v7 §4): the organization's own
 * Anthropic API key, or the plan's research-session allowance on the
 * deployment's key. The values of the `research_funding` column the decision
 * is stored in (schema.ts researchFundingEnum), so the two cannot drift.
 */
export type ResearchFunding = (typeof researchFundingEnum.enumValues)[number];

export interface ResearchGate {
  subscription: Subscription | null;
  funding: ResearchFunding;
  check: ResearchQuotaCheck;
}

/**
 * What the gate needs to apply the deployment's first-doughnut choice:
 * the choice, and whether this spend is the organization's first full build
 * (a run over every dimension of the portrait, in an organization that has
 * never had research applied).
 */
export interface FirstDoughnutFacts {
  choice: FirstDoughnut;
  firstFullBuild: boolean;
}

/** Today's rule, and the default wherever a caller passes nothing: a first doughnut needs a plan or a contract. */
export const PAID_FIRST_DOUGHNUT: FirstDoughnutFacts = { choice: 'paid', firstFullBuild: false };

/**
 * Why a first doughnut is refused where the deployment lets a group's own
 * key pay for it but no key is on file, for an organization that has no
 * subscription at all. The pages that explain the build beforehand say the
 * same (apps/web lib/billing.ts firstDoughnutRoute).
 */
export const FIRST_DOUGHNUT_ADD_KEY_MESSAGE =
  'Your first doughnut can be built on your organization’s own Anthropic API key, with no plan: an organization owner adds the key under Billing. Or choose a plan there, or ask us for a contract.';

/**
 * Whether an organization's subscription (or its lack of one) lets it take
 * the first-doughnut route on its own key, where the deployment allows it:
 * only without standing (no plan yet, a card checkout that did not finish,
 * an invoice not paid yet, a lapsed plan or contract). One in good standing
 * pays as its plan says; a subscription from before trials were retired
 * never takes it.
 */
export function firstDoughnutEligible(sub: Subscription | null, now: Date = new Date()): boolean {
  const s = standing(sub, now);
  return !s.active && s.reason !== 'trial_expired';
}

/**
 * The refusal for a first doughnut on the key route with no key on file:
 * with no subscription, FIRST_DOUGHNUT_ADD_KEY_MESSAGE; with one that has
 * lost or not reached standing, why (core standingMessage) and then that the
 * key route is open too.
 */
export function firstDoughnutAddKeyMessage(sub: Subscription | null, now: Date = new Date()): string {
  const reason = standing(sub, now).reason;
  if (!sub || reason === 'no_subscription') return FIRST_DOUGHNUT_ADD_KEY_MESSAGE;
  return `${standingMessage(reason) ?? ''} Your first doughnut can also be built on your organization’s own Anthropic API key, with no plan: an organization owner adds the key under Billing.`.trim();
}

/**
 * Whether any research run has ever been applied for one of the
 * organization's portraits, archived ones included, whether it finished,
 * failed or is still queued. A run whose queueing failed has its applied
 * time cleared again (apps/web lib/research.ts applyRun) and does not count.
 */
export async function organizationHasAppliedResearch(db: DbExecutor, organizationId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: researchRuns.id })
    .from(researchRuns)
    .innerJoin(tenants, eq(tenants.id, researchRuns.tenantId))
    .where(and(eq(tenants.organizationId, organizationId), isNotNull(researchRuns.appliedAt)))
    .limit(1);
  return row !== undefined;
}

/**
 * Whether `plan` is a full build of portrait `tenantId` in this
 * organization: the region overview and at least one session for every
 * dimension the portrait has (archived ones aside).
 */
export async function planIsFullBuild(
  db: DbExecutor,
  organizationId: string,
  tenantId: string,
  plan: ResearchPlan,
): Promise<boolean> {
  if (!plan.sessions.some((s) => s.kind === 'region_context')) return false;
  const rows = await db
    .select({ slug: dimensions.slug })
    .from(dimensions)
    .innerJoin(tenants, eq(tenants.id, dimensions.tenantId))
    .where(and(eq(dimensions.tenantId, tenantId), eq(tenants.organizationId, organizationId), isNull(dimensions.archivedAt)));
  if (rows.length === 0) return false;
  const planned = new Set(plan.sessions.flatMap((s) => (s.kind === 'dimension' && s.dimension_slug ? [s.dimension_slug] : [])));
  return rows.every((d) => planned.has(d.slug));
}

/**
 * Pure: the gate's decision from the facts it reads — the subscription, the
 * period's usage, and whether a key is on file. Shared by the gate below
 * (which reads those facts under the subscription lock) and by pages that
 * preview what a click would do (apps/web/lib/billing.ts), so the preview
 * and the decision cannot disagree.
 *
 * - The organization must be in good standing, whoever pays (core
 *   `standing`: no plan — every organization /start creates, until it buys
 *   one — a canceled or unpaid subscription, or a retired trial that has
 *   ended all refuse). Research is never free, and the key pays for model
 *   tokens, not for hosting, review, and support (SPEC-v7 §4), so a key on
 *   file never stands in for a plan.
 * - With a key on file, the sessions run on that key, so the plan's session
 *   allowance is not checked — that is the only thing a key waives
 *   (SPEC-v7 §4: "sessions are then not counted against a plan's allowance").
 *   `used` is then reported as information only.
 * - Without one, the allowance is checked as always (core
 *   checkResearchQuota).
 *
 * `used` is the plan's usage (researchSessionsUsed: plan-funded sessions
 * only), so sessions an organization paid for with its own key never eat
 * into the allowance it falls back to once the key is removed.
 *
 * The one exception is the deployment's first-doughnut choice (core
 * deploy-env DF_FIRST_DOUGHNUT), passed as `first`. Under `paid`, the
 * default, nothing above changes. Under `own`, an organization without
 * standing (firstDoughnutEligible) may apply one first full build on its
 * own key: its key pays for that build, and everything after it needs a
 * plan again. Without a key it is told it can add one. An organization in
 * good standing, or one with a retired trial, is decided as before.
 */
export interface CreditSpendOptions {
  /** Whether pay-as-you-go research credits are enabled on this deployment. */
  enabled: boolean;
  /** Current signed credit balance for this organization in US cents. */
  balanceCents: number;
  /** Minimum balance required to start a credit-funded run (defaults to 100 cents = $1.00). */
  minStartCents?: number;
}

export const CREDITS_REQUIRED_MESSAGE =
  'Add research credits under Pay for research — or add your own model API key — to run research. Setting up and reading portraits is always free.';

export async function organizationCreditBalanceCents(
  db: DbExecutor,
  organizationId: string,
): Promise<number> {
  const [row] = await db
    .select({
      balance: sql<number>`coalesce(sum(${organizationCreditLedger.amountCents}), 0)::int`,
    })
    .from(organizationCreditLedger)
    .where(eq(organizationCreditLedger.organizationId, organizationId));
  return Number(row?.balance ?? 0);
}

export async function listOrganizationCreditLedger(
  db: DbExecutor,
  organizationId: string,
  limit = 50,
): Promise<OrganizationCreditLedgerRow[]> {
  return db
    .select()
    .from(organizationCreditLedger)
    .where(eq(organizationCreditLedger.organizationId, organizationId))
    .orderBy(desc(organizationCreditLedger.createdAt))
    .limit(limit);
}

/** Idempotently record a paid Stripe Checkout research credit top-up. Returns true when newly credited. */
export async function recordCreditTopUp(
  db: DbExecutor,
  values: {
    organizationId: string;
    amountCents: number;
    stripeSessionId: string;
    note?: string | null;
    createdBy?: string | null;
  },
): Promise<boolean> {
  if (!Number.isInteger(values.amountCents) || values.amountCents <= 0) {
    throw new RangeError(`credit top-up must be positive whole cents, got ${values.amountCents}`);
  }
  const inserted = await db
    .insert(organizationCreditLedger)
    .values({
      organizationId: values.organizationId,
      kind: 'topup',
      amountCents: values.amountCents,
      stripeSessionId: values.stripeSessionId,
      note: values.note ?? 'Stripe research credit top-up',
      createdBy: values.createdBy ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: organizationCreditLedger.id });
  return inserted.length > 0;
}

/** Idempotently debit actual research token cost * (1 + markupRate) for a completed/partial run. */
export async function recordResearchCreditDebit(
  db: DbExecutor,
  values: {
    organizationId: string;
    researchRunId: string;
    rawCostUsd: number;
    markupRate: number;
    note?: string | null;
  },
): Promise<number> {
  const chargeCents = computeCreditChargeCents(values.rawCostUsd, values.markupRate);
  if (chargeCents <= 0) return 0;
  const inserted = await db
    .insert(organizationCreditLedger)
    .values({
      organizationId: values.organizationId,
      kind: 'research_debit',
      amountCents: -chargeCents,
      rawCostUsd: values.rawCostUsd,
      markupRate: values.markupRate,
      researchRunId: values.researchRunId,
      note: values.note ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: organizationCreditLedger.id });
  return inserted.length > 0 ? chargeCents : 0;
}

/** Idempotently debit actual policy-analysis token cost * (1 + markupRate). */
export async function recordPolicyCreditDebit(
  db: DbExecutor,
  values: {
    organizationId: string;
    policyAnalysisId: string;
    rawCostUsd: number;
    markupRate: number;
    note?: string | null;
  },
): Promise<number> {
  const chargeCents = computeCreditChargeCents(values.rawCostUsd, values.markupRate);
  if (chargeCents <= 0) return 0;
  const inserted = await db
    .insert(organizationCreditLedger)
    .values({
      organizationId: values.organizationId,
      kind: 'policy_debit',
      amountCents: -chargeCents,
      rawCostUsd: values.rawCostUsd,
      markupRate: values.markupRate,
      policyAnalysisId: values.policyAnalysisId,
      note: values.note ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: organizationCreditLedger.id });
  return inserted.length > 0 ? chargeCents : 0;
}

/** Staff-granted research credits (for civic partners, grants, or testing). */
export async function grantOrganizationCredits(
  db: DbExecutor,
  values: {
    organizationId: string;
    amountCents: number;
    note: string;
    createdBy: string | null;
  },
): Promise<void> {
  if (!Number.isInteger(values.amountCents) || values.amountCents === 0) {
    throw new RangeError('grant amount must be a non-zero integer in cents');
  }
  await db.insert(organizationCreditLedger).values({
    organizationId: values.organizationId,
    kind: values.amountCents > 0 ? 'staff_grant' : 'refund',
    amountCents: values.amountCents,
    note: values.note,
    createdBy: values.createdBy,
  });
}

/** Idempotently record a paid voluntary donation from Stripe Checkout. */
export async function recordDonation(
  db: DbExecutor,
  values: {
    stripeSessionId: string;
    amountCents: number;
    currency?: string;
    donorEmail?: string | null;
    message?: string | null;
  },
): Promise<boolean> {
  if (!Number.isInteger(values.amountCents) || values.amountCents <= 0) return false;
  const inserted = await db
    .insert(donations)
    .values({
      stripeSessionId: values.stripeSessionId,
      amountCents: values.amountCents,
      currency: values.currency ?? 'usd',
      donorEmail: values.donorEmail ?? null,
      message: values.message ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: donations.id });
  return inserted.length > 0;
}

export const OPERATOR_RESEARCH_SETTING_KEY = 'research_billing';

/** Load operator-configured research billing & carbon routing settings (with env fallbacks). */
export async function getOperatorResearchConfig(
  db: DbExecutor,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<OperatorResearchConfig> {
  const defaults = defaultOperatorResearchConfig(env);
  try {
    const [row] = await db
      .select()
      .from(deploymentSettings)
      .where(eq(deploymentSettings.key, OPERATOR_RESEARCH_SETTING_KEY));
    if (!row?.value) return defaults;
    const v = row.value as Partial<OperatorResearchConfig>;
    const carbonRoutingPolicy =
      v.carbonRoutingPolicy === 'carbon_free_only' || v.carbonRoutingPolicy === 'optional'
        ? v.carbonRoutingPolicy
        : defaults.carbonRoutingPolicy;
    const creditMarkup =
      typeof v.creditMarkup === 'number' && Number.isFinite(v.creditMarkup) && v.creditMarkup >= 0 && v.creditMarkup <= 5
        ? v.creditMarkup
        : defaults.creditMarkup;
    const enabledModelIds =
      Array.isArray(v.enabledModelIds) && v.enabledModelIds.length > 0
        ? v.enabledModelIds.filter((x): x is string => typeof x === 'string')
        : defaults.enabledModelIds;
    const defaultModelId =
      typeof v.defaultModelId === 'string' && enabledModelIds.includes(v.defaultModelId)
        ? v.defaultModelId
        : (enabledModelIds[0] ?? defaults.defaultModelId);
    const showBenchmarkMetrics =
      typeof v.showBenchmarkMetrics === 'boolean' ? v.showBenchmarkMetrics : defaults.showBenchmarkMetrics;
    return {
      creditMarkup,
      carbonRoutingPolicy,
      enabledModelIds,
      defaultModelId,
      showBenchmarkMetrics,
    };
  } catch {
    // Graceful fallback before migration 0029 is applied in local dev.
    return defaults;
  }
}

export async function saveOperatorResearchConfig(
  db: DbExecutor,
  config: OperatorResearchConfig,
  updatedBy: string | null,
): Promise<void> {
  const value = config as unknown as Record<string, unknown>;
  await db
    .insert(deploymentSettings)
    .values({
      key: OPERATOR_RESEARCH_SETTING_KEY,
      value,
      updatedBy,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: deploymentSettings.key,
      set: { value, updatedBy, updatedAt: new Date() },
    });
}

export async function createWaiverRequest(
  db: DbExecutor,
  values: {
    organizationId?: string | null;
    tenantId?: string | null;
    requesterUserId?: string | null;
    placeName: string;
    region?: string | null;
    contactName?: string | null;
    contactEmail: string;
    waiverKind: WaiverKind;
    proposedContributionCents: number;
    reason: string;
    dimensionMode: 'standard' | 'custom';
    selectedDimensions: string[];
    modelOptionId: string;
    carbonFree: boolean;
    estimatedCostCents: number;
  },
): Promise<ResearchWaiverRequestRow> {
  const [row] = await db
    .insert(researchWaiverRequests)
    .values({
      organizationId: values.organizationId ?? null,
      tenantId: values.tenantId ?? null,
      requesterUserId: values.requesterUserId ?? null,
      placeName: values.placeName,
      region: values.region ?? null,
      contactName: values.contactName ?? null,
      contactEmail: values.contactEmail,
      waiverKind: values.waiverKind,
      proposedContributionCents: Math.max(0, Math.round(values.proposedContributionCents)),
      reason: values.reason,
      dimensionMode: values.dimensionMode,
      selectedDimensions: values.selectedDimensions,
      modelOptionId: values.modelOptionId,
      carbonFree: values.carbonFree,
      estimatedCostCents: Math.max(0, Math.round(values.estimatedCostCents)),
      status: 'pending',
    })
    .returning();
  if (!row) throw new Error('failed to insert research waiver request');
  return row;
}

export async function listWaiverRequests(
  db: DbExecutor,
  status?: WaiverStatus,
  limit = 100,
): Promise<ResearchWaiverRequestRow[]> {
  const query = db.select().from(researchWaiverRequests);
  if (status) {
    return query.where(eq(researchWaiverRequests.status, status)).orderBy(desc(researchWaiverRequests.createdAt)).limit(limit);
  }
  return query.orderBy(desc(researchWaiverRequests.createdAt)).limit(limit);
}

export async function countPendingWaiverRequests(db: DbExecutor): Promise<number> {
  try {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(researchWaiverRequests)
      .where(eq(researchWaiverRequests.status, 'pending'));
    return Number(row?.n ?? 0);
  } catch {
    return 0;
  }
}

export async function reviewWaiverRequest(
  db: DbExecutor,
  values: {
    id: string;
    decision: 'approved' | 'declined';
    reviewedBy: string | null;
    reviewNote?: string | null;
    grantedCreditsCents?: number | null;
  },
): Promise<ResearchWaiverRequestRow | null> {
  const [row] = await db
    .update(researchWaiverRequests)
    .set({
      status: values.decision,
      reviewedBy: values.reviewedBy,
      reviewNote: values.reviewNote ?? null,
      grantedCreditsCents: values.grantedCreditsCents ?? null,
      reviewedAt: new Date(),
    })
    .where(and(eq(researchWaiverRequests.id, values.id), eq(researchWaiverRequests.status, 'pending')))
    .returning();
  return row ?? null;
}

export async function createHostedRepoSubmission(
  db: DbExecutor,
  values: {
    requesterUserId?: string | null;
    placeName: string;
    region?: string | null;
    repoUrl: string;
    contactName?: string | null;
    contactEmail: string;
    notes?: string | null;
  },
): Promise<PortraitHostSubmissionRow> {
  const [row] = await db
    .insert(portraitHostSubmissions)
    .values({
      requesterUserId: values.requesterUserId ?? null,
      placeName: values.placeName,
      region: values.region ?? null,
      repoUrl: values.repoUrl,
      contactName: values.contactName ?? null,
      contactEmail: values.contactEmail,
      notes: values.notes ?? null,
      status: 'pending',
    })
    .returning();
  if (!row) throw new Error('failed to insert portrait host submission');
  return row;
}

export async function listHostedRepoSubmissions(
  db: DbExecutor,
  status?: WaiverStatus,
  limit = 100,
): Promise<PortraitHostSubmissionRow[]> {
  const query = db.select().from(portraitHostSubmissions);
  if (status) {
    return query.where(eq(portraitHostSubmissions.status, status)).orderBy(desc(portraitHostSubmissions.createdAt)).limit(limit);
  }
  return query.orderBy(desc(portraitHostSubmissions.createdAt)).limit(limit);
}

export async function countPendingHostedRepoSubmissions(db: DbExecutor): Promise<number> {
  try {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(portraitHostSubmissions)
      .where(eq(portraitHostSubmissions.status, 'pending'));
    return Number(row?.n ?? 0);
  } catch {
    return 0;
  }
}

export async function reviewHostedRepoSubmission(
  db: DbExecutor,
  values: {
    id: string;
    decision: 'approved' | 'declined';
    reviewedBy: string | null;
    reviewNote?: string | null;
  },
): Promise<PortraitHostSubmissionRow | null> {
  const [row] = await db
    .update(portraitHostSubmissions)
    .set({
      status: values.decision,
      reviewedBy: values.reviewedBy,
      reviewNote: values.reviewNote ?? null,
      reviewedAt: new Date(),
    })
    .where(and(eq(portraitHostSubmissions.id, values.id), eq(portraitHostSubmissions.status, 'pending')))
    .returning();
  return row ?? null;
}

export function decideResearchSpend(
  sub: Subscription | null,
  used: number,
  hasOrganizationKey: boolean,
  requested: number,
  now: Date = new Date(),
  first: FirstDoughnutFacts = PAID_FIRST_DOUGHNUT,
  strategy?: StrategyName,
  credits?: CreditSpendOptions,
): Omit<ResearchGate, 'subscription'> {
  const requestedCredits = weightedSessionCredits(requested, strategy);
  const subActive = Boolean(sub && standing(sub, now).active);

  if (credits?.enabled && !subActive) {
    if (hasOrganizationKey) {
      return {
        funding: 'organization_key',
        check: { allowed: true, used, limit: 0, remaining: 0, message: null },
      };
    }
    const minStart = credits.minStartCents ?? DEFAULT_MIN_CREDIT_START_CENTS;
    if (credits.balanceCents >= minStart) {
      return {
        funding: 'credits',
        check: { allowed: true, used, limit: 0, remaining: 0, message: null },
      };
    }
    return {
      funding: 'credits',
      check: { allowed: false, used, limit: 0, remaining: 0, message: CREDITS_REQUIRED_MESSAGE },
    };
  }

  if (first.choice === 'own' && first.firstFullBuild && firstDoughnutEligible(sub, now)) {
    if (hasOrganizationKey) {
      return {
        funding: 'organization_key',
        check: { allowed: true, used, limit: 0, remaining: 0, message: null },
      };
    }
    return {
      funding: 'plan',
      check: { ...checkResearchQuota(sub, used, requestedCredits, now), message: firstDoughnutAddKeyMessage(sub, now) },
    };
  }
  if (!hasOrganizationKey) {
    return { funding: 'plan', check: checkResearchQuota(sub, used, requestedCredits, now) };
  }
  if (!sub || !subActive) {
    // Standing refusals read the same whoever pays; checkResearchQuota phrases them.
    return { funding: 'organization_key', check: checkResearchQuota(sub, used, requestedCredits, now) };
  }
  const limit = effectiveLimits(sub).researchSessions;
  return {
    funding: 'organization_key',
    check: { allowed: true, used, limit, remaining: Math.max(0, limit - used), message: null },
  };
}

/**
 * The one gate in front of every research spend — a research run's apply
 * (apps/web/lib/research.ts) and a policy analysis's creation
 * (apps/web/lib/policy-actions.ts). Call it inside the transaction that
 * records the spend: it locks the organization's subscription row first, so
 * two concurrent spends are decided one after the other. The rules are
 * decideResearchSpend's.
 *
 * The caller must store the returned `funding` on the row it writes in the
 * same transaction (research_runs.funding when the run is applied,
 * policy_analyses.funding when the analysis is created — migration 0012).
 * Everything downstream follows that stored decision, never the key on file
 * later: researchSessionsUsed counts only 'plan' rows against the allowance,
 * and the worker runs a 'plan' row on the deployment's key and an
 * 'organization_key' row on the organization's key — failing it, never
 * falling back, if that key has been removed or cannot be read by then.
 *
 * `options.firstDoughnut` is the deployment's first-doughnut choice
 * (`paid` when omitted, as for a policy analysis); `options.run` is the
 * research run being applied, so the gate can tell a first full build.
 * Under `own`, the subscription row's lock already orders two first builds
 * of one organization; with no subscription row to lock, the gate locks the
 * organization's row instead. Either way two first builds on two of its
 * portraits are decided one after the other and only one goes through.
 */
export async function gateResearchSpend(
  tx: DbExecutor,
  organizationId: string,
  requested: number,
  now: Date = new Date(),
  options: {
    firstDoughnut?: FirstDoughnut;
    run?: { tenantId: string; plan: ResearchPlan };
    strategy?: StrategyName;
    creditsEnabled?: boolean;
    minCreditStartCents?: number;
  } = {},
): Promise<ResearchGate> {
  const sub = await lockSubscription(tx, organizationId);
  const used = sub ? await researchSessionsUsed(tx, organizationId, sub.currentPeriodStart) : 0;
  const hasKey = (await organizationApiKeyInfo(tx, organizationId)) !== null;
  let credits: CreditSpendOptions | undefined;
  if (options.creditsEnabled) {
    if (!sub) {
      await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .for('no key update');
    }
    const balanceCents = await organizationCreditBalanceCents(tx, organizationId);
    credits = {
      enabled: true,
      balanceCents,
      minStartCents: options.minCreditStartCents,
    };
  }
  let first = PAID_FIRST_DOUGHNUT;
  if (!options.creditsEnabled && options.firstDoughnut === 'own' && options.run && firstDoughnutEligible(sub, now)) {
    if (!sub) {
      // NO KEY UPDATE: serialises gates without blocking rows that merely reference the organization.
      await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .for('no key update');
    }
    const firstFullBuild =
      !(await organizationHasAppliedResearch(tx, organizationId)) &&
      (await planIsFullBuild(tx, organizationId, options.run.tenantId, options.run.plan));
    first = { choice: 'own', firstFullBuild };
  }
  const strategy = options.strategy ?? options.run?.plan.strategy;
  return { subscription: sub, ...decideResearchSpend(sub, used, hasKey, requested, now, first, strategy, credits) };
}
