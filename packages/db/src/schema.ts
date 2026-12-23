import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  smallint,
  jsonb,
  timestamp,
  date,
  foreignKey,
  real,
  bigserial,
  primaryKey,
  unique,
  index,
  customType,
  boolean,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { relations } from 'drizzle-orm';
import type {
  DimensionData,
  DimensionProjection,
  HazardDimensionImpact,
  PolicyAnalysisOutput,
  SessionTokenUsage,
  FindingPayload,
  FindingVerification,
  FindingCorrection,
  FindingAuditSource,
  OutreachContactData,
  RegionBriefCache,
  ResearchPlan,
  ResearchProvider,
  ResearchModels,
  ReviewDecision,
  ReviewLabelCause,
  ReviewLabelProvider,
  RunTokenUsage,
  PortraitConfig,
  StrategyName,
  TenantBranding,
  KnowledgeVisibility,
  KnowledgeSourceKind,
} from '@deep-fryer/core';

export const ringEnum = pgEnum('ring', ['social', 'ecological']);
export const roleEnum = pgEnum('role', ['owner', 'editor', 'viewer', 'moderator']);
export const versionStatusEnum = pgEnum('version_status', ['draft', 'published', 'archived']);
export const versionOriginEnum = pgEnum('version_origin', ['research', 'human', 'import']);
export const researchRunStatusEnum = pgEnum('research_run_status', [
  'planned',
  'running',
  'complete',
  'failed',
]);
export const researchSessionStatusEnum = pgEnum('research_session_status', [
  'queued',
  'running',
  'complete',
  'failed',
]);
export const researchSessionKindEnum = pgEnum('research_session_kind', [
  'region_context',
  'dimension',
]);
/**
 * Who pays for a research spend (SPEC-v7 §4): the plan's session allowance on
 * the deployment's key, or the organization's own Anthropic API key. Decided
 * by the research gate (billing.ts gateResearchSpend) and stored on the run
 * or analysis it let through (migration 0012); billing.ts ResearchFunding is
 * this enum's value type.
 */
export const researchFundingEnum = pgEnum('research_funding', ['plan', 'organization_key', 'credits']);
export const moderationActionEnum = pgEnum('moderation_action', ['remove', 'restore', 'lock']);
export const orgRoleEnum = pgEnum('org_role', ['owner', 'billing']);
// Mirrors Stripe's subscription statuses so webhook sync is a straight copy;
// manual contracts use the same vocabulary (SPEC-v4 §3).
export const subscriptionStatusEnum = pgEnum('subscription_status', [
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
  'incomplete',
  'incomplete_expired',
  'paused',
]);
export const collectionMethodEnum = pgEnum('collection_method', ['card', 'invoice', 'contract']);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

const tsvector = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'tsvector';
  },
});

// ---- Accounts (SPEC-v3 §2.1: Auth.js v5 on our own Postgres) ----
// Column names follow the Auth.js Drizzle adapter contract; display_name and
// is_staff are ours.

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name'),
  email: text('email').unique(),
  emailVerified: timestamp('email_verified', { withTimezone: true, mode: 'date' }),
  image: text('image'),
  /** Public handle on discussion boards (SPEC §14 B: a display name suffices). */
  displayName: text('display_name'),
  /** Internal deep-fryer staff: may set contract plans and quotas. */
  isStaff: boolean('is_staff').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const accounts = pgTable(
  'accounts',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    provider: text('provider').notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    refresh_token: text('refresh_token'),
    access_token: text('access_token'),
    expires_at: integer('expires_at'),
    token_type: text('token_type'),
    scope: text('scope'),
    id_token: text('id_token'),
    session_state: text('session_state'),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.provider, t.providerAccountId] }),
    userIdx: index('accounts_user_idx').on(t.userId),
  }),
);

/** Database sessions: revocable server-side (remove a member → access ends now). */
export const sessions = pgTable(
  'sessions',
  {
    sessionToken: text('session_token').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expires: timestamp('expires', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => ({
    userIdx: index('sessions_user_idx').on(t.userId),
  }),
);

export const verificationTokens = pgTable(
  'verification_tokens',
  {
    identifier: text('identifier').notNull(),
    token: text('token').notNull(),
    expires: timestamp('expires', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.identifier, t.token] }),
  }),
);

// ---- Organizations (SPEC-v4 §2): the billing account and the portrait family ----
// One organization owns one or more tenants. NYC is one organization with six
// portraits (the city + five boroughs); a small town is one with one.

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  billingEmail: text('billing_email'),
  /**
   * What the organization's portraits are called in family views
   * ("borough" for NYC, "district", "ward"…); null reads as "portrait".
   */
  memberNoun: text('member_noun'),
  /**
   * Language access contact shown on every translated public page
   * ("For free help in your language, contact: …") — NYC: "311". Short and
   * language-neutral: a phone number, short code, email, or URL. Public.
   */
  languageHelp: text('language_help'),
  /** Government buyers are usually tax-exempt; mirrored to the Stripe customer. */
  taxExempt: boolean('tax_exempt').notNull().default(false),
  stripeCustomerId: text('stripe_customer_id').unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
});

export const organizationMembers = pgTable(
  'organization_members',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: orgRoleEnum('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.organizationId, t.userId] }),
    userIdx: index('organization_members_user_idx').on(t.userId),
  }),
);

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  region: text('region'),
  population: integer('population'),
  description: text('description'),
  branding: jsonb('branding').$type<TenantBranding>(),
  embedOrigins: text('embed_origins').array(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'restrict' }),
  /** Position in the organization's family nav and compare views. */
  familyOrder: integer('family_order').notNull().default(0),
  /** Compact label for family matrices ("BX", "SI"). */
  shortName: text('short_name'),
  /**
   * When the portrait first published a dimension version: from then on it
   * is public (until archived); before, only its members can see it at all
   * (migration 0015). Set by the database — a trigger on dimension_versions
   * sets it on the first publish, whichever path publishes — and never
   * cleared: un-publishing a portrait is archiving it. The app role cannot
   * write it (a guard trigger refuses); the same rule in queries is
   * queries.ts tenantIsPublic.
   */
  firstPublishedAt: timestamp('first_published_at', { withTimezone: true }),
  /**
   * Validated Phase-0 region brief cached from the latest completed
   * region_context session, keyed by config_hash and cached_at so targeted
   * re-runs can skip redundant Phase-0 sessions while the config is unchanged
   * and the cache entry is <30 days old (migration 0027).
   */
  regionBriefCache: jsonb('region_brief_cache').$type<RegionBriefCache>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
});

// §6 portrait + behavior layers, one row per (tenant, key).
export const tenantConfig = pgTable(
  'tenant_config',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.tenantId, t.key] }),
  }),
);

export const tenantMembers = pgTable(
  'tenant_members',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: roleEnum('role').notNull(),
    invitedAt: timestamp('invited_at', { withTimezone: true }).notNull().defaultNow(),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.tenantId, t.userId] }),
    userIdx: index('tenant_members_user_idx').on(t.userId),
  }),
);

export const dimensions = pgTable(
  'dimensions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    ring: ringEnum('ring').notNull(),
    slug: text('slug').notNull(),
    canonicalSlug: text('canonical_slug'),
    displayOrder: integer('display_order').notNull().default(0),
    publishedVersionId: uuid('published_version_id'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => ({
    uniqTenantRingSlug: unique('dimensions_tenant_ring_slug_uniq').on(t.tenantId, t.ring, t.slug),
    uniqTenantSlug: unique('dimensions_tenant_slug_uniq').on(t.tenantId, t.slug),
  }),
);

export const dimensionVersions = pgTable(
  'dimension_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    dimensionId: uuid('dimension_id')
      .notNull()
      .references(() => dimensions.id, { onDelete: 'cascade' }),
    versionNum: integer('version_num').notNull(),
    status: versionStatusEnum('status').notNull(),
    data: jsonb('data').$type<DimensionData>().notNull(),
    vizLevel: real('viz_level'),
    origin: versionOriginEnum('origin').notNull().default('human'),
    researchRunId: uuid('research_run_id').references(() => researchRuns.id),
    changeNote: text('change_note'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (t) => ({
    uniqDimVersion: unique('dimension_versions_dim_version_uniq').on(t.dimensionId, t.versionNum),
  }),
);

// Private staff work. Completing an action never updates the portrait.
export const cityActions = pgTable(
  'city_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    dimensionSlug: text('dimension_slug').notNull(),
    indicator: text('indicator').notNull(),
    title: text('title').notNull(),
    department: text('department').notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    status: text('status').$type<'planned' | 'in_progress' | 'done'>().notNull(),
    notes: text('notes').notNull().default(''),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    foreignKey({
      name: 'city_actions_dimension_fk',
      columns: [t.tenantId, t.dimensionSlug],
      foreignColumns: [dimensions.tenantId, dimensions.slug],
    }).onDelete('cascade'),
    index('city_actions_tenant_due_idx').on(t.tenantId, t.dueDate, t.id),
    check('city_actions_status', sql`${t.status} IN ('planned', 'in_progress', 'done')`),
    check('city_actions_version', sql`${t.version} >= 1`),
    check('city_actions_due', sql`${t.dueDate} BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'`),
    check('city_actions_text', sql`
      length(btrim(${t.indicator})) > 0 AND length(${t.indicator}) <= 500 AND
      length(btrim(${t.title})) > 0 AND length(${t.title}) <= 200 AND
      length(btrim(${t.department})) > 0 AND length(${t.department}) <= 120 AND
      length(${t.notes}) <= 2000
    `),
  ],
);

// ---- Research plane (SPEC.md §7–8) ----

/**
 * Where a research run's model calls went and what ran its sessions,
 * recorded by the research gate when the run is applied, beside `funding`
 * (apps/web/lib/research.ts applyRun). Which model answered each session is
 * not here: it is in that session's usage record (`token_usage`, with any
 * refusal fallback). Null on runs applied before this was recorded, and on
 * runs never applied. Staff and members read it; public pages never do.
 */
export interface RunExecution {
  /** Who served the model calls. */
  provider: ResearchProvider;
  /** Host name of the model API the sessions called, or null when it was not known at apply time. */
  endpoint_host: string | null;
  /** What ran the sessions: the deployment's one shared worker. */
  executor: 'shared_worker';
  /** The region our host runs in, or null when the deployment does not say. */
  host_region: string | null;
  /** Set when the worker's hard per-run MAX_RUN_USD circuit breaker halted remaining sessions early. */
  budget_cap_note?: string | null;
}

export const researchRuns = pgTable('research_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  status: researchRunStatusEnum('status').notNull().default('planned'),
  plan: jsonb('plan').$type<ResearchPlan>().notNull(),
  configSnapshot: jsonb('config_snapshot').$type<PortraitConfig>().notNull(),
  requestedBy: uuid('requested_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** Set when the run is handed to the worker: the moment it counts against the plan. */
  appliedAt: timestamp('applied_at', { withTimezone: true }),
  /**
   * Who pays for the run's sessions, as the research gate decided when the run
   * was applied (apps/web/lib/research.ts applyRun, in the gate's transaction).
   * The plan's allowance counts only 'plan' runs (billing.ts
   * researchSessionsUsed), and the worker runs every session of the run —
   * verifiers included — on the key this names, whatever is on file by then
   * (apps/worker research-apply.ts). 'plan' until applied; the app role can
   * neither set nor change it (migration 0012).
   */
  funding: researchFundingEnum('funding').notNull().default('plan'),
  /**
   * Provider, endpoint host, executor and host region (RunExecution), set in
   * the same update as `funding`. The app role cannot insert a run that
   * carries one, and cannot update runs at all (migrations 0013, 0024).
   */
  execution: jsonb('execution').$type<RunExecution>(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  tokenUsage: jsonb('token_usage').$type<RunTokenUsage>(),
}, (t) => ({
  tenantAppliedIdx: index('research_runs_tenant_applied_idx').on(t.tenantId, t.appliedAt),
}));

export const researchSessions = pgTable(
  'research_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => researchRuns.id, { onDelete: 'cascade' }),
    dimensionId: uuid('dimension_id').references(() => dimensions.id),
    kind: researchSessionKindEnum('kind').notNull(),
    /**
     * Zero-based index into `research_runs.plan.sessions` for deterministic
     * chunk matching and crash-resumable checkpointing. Null on historic rows
     * written before migration 0027.
     */
    planSessionIndex: integer('plan_session_index'),
    status: researchSessionStatusEnum('status').notNull().default('queued'),
    reviewerNotes: text('reviewer_notes'),
    transcript: bytea('transcript'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => ({
    runIdx: index('research_sessions_run_idx').on(t.runId),
    runPlanSessionIdx: index('research_sessions_run_plan_idx').on(t.runId, t.planSessionIndex),
  }),
);

// Immutable: the audit spine. Never updated, never deleted.
export const findings = pgTable(
  'findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => researchSessions.id),
    dimensionId: uuid('dimension_id')
      .notNull()
      .references(() => dimensions.id),
    indicatorSlug: text('indicator_slug').notNull(),
    payload: jsonb('payload').$type<FindingPayload>().notNull(),
    verification: jsonb('verification').$type<FindingVerification>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    dimensionIdx: index('findings_dimension_idx').on(t.dimensionId),
    sessionIdx: index('findings_session_idx').on(t.sessionId),
  }),
);

/** Immutable machine recommendations; applying one records the human decision
 * separately and never changes the underlying finding. */
export const findingAudits = pgTable('finding_audits', {
  id: uuid('id').primaryKey().defaultRandom(),
  findingId: uuid('finding_id').notNull().references(() => findings.id, { onDelete: 'cascade' }),
  source: text('source').$type<FindingAuditSource>().notNull(),
  disposition: text('disposition').$type<'approve' | 'edit' | 're_research' | 'reject'>().notNull(),
  reason: text('reason').notNull(),
  correction: jsonb('correction').$type<FindingCorrection>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  appliedVersionId: uuid('applied_version_id').references(() => dimensionVersions.id),
  appliedRunId: uuid('applied_run_id').references(() => researchRuns.id),
  appliedBy: uuid('applied_by').references(() => users.id),
  appliedAt: timestamp('applied_at', { withTimezone: true }),
}, (t) => ({
  findingSource: unique('finding_audits_finding_source_uniq').on(t.findingId, t.source),
}));

/**
 * Every reviewer decision on a research finding, with its cause (core
 * review-causes.ts): one row per finding a decision covers, written in the
 * same transaction as the decision itself. Insert-only: the app role may
 * read and insert, never update or delete, and no one may update a row
 * (migration 0025). A row names the run's strategy, version, models and
 * provider as recorded when the run was planned and applied, so a decision
 * stays tied to what produced the finding.
 */
export const reviewLabels = pgTable('review_labels', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  /** Null only when the dimension had no findings in the run. */
  findingId: uuid('finding_id').references(() => findings.id, { onDelete: 'cascade' }),
  runId: uuid('run_id').notNull().references(() => researchRuns.id, { onDelete: 'cascade' }),
  dimensionId: uuid('dimension_id').notNull().references(() => dimensions.id, { onDelete: 'cascade' }),
  decision: text('decision').$type<ReviewDecision>().notNull(),
  cause: text('cause').$type<ReviewLabelCause>().notNull(),
  note: text('note'),
  strategy: text('strategy').$type<StrategyName>(),
  strategyVersion: integer('strategy_version'),
  models: jsonb('models').$type<ResearchModels>(),
  provider: text('provider').$type<ReviewLabelProvider>().notNull().default('anthropic'),
  reviewerId: uuid('reviewer_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  tenantCreatedIdx: index('review_labels_tenant_created_idx').on(t.tenantId, t.createdAt),
  findingIdx: index('review_labels_finding_idx').on(t.findingId),
  runIdx: index('review_labels_run_idx').on(t.runId),
  decision: check('review_labels_decision', sql`${t.decision} IN ('approve', 'edit', 're_research', 'reject')`),
  cause: check('review_labels_cause', sql`${t.cause} IN ('correct_as_cited', 'wrong_geography', 'wrong_year', 'value_not_on_page', 'home_page_link', 'wrong_measure', 'out_of_date', 'source_unreadable', 'better_source', 'unsupported', 'placeholder', 'other')`),
  approvalCause: check('review_labels_approval_cause', sql`(${t.decision} = 'approve') = (${t.cause} = 'correct_as_cited')`),
  otherNote: check('review_labels_other_note', sql`${t.cause} <> 'other' OR coalesce(length(btrim(${t.note})), 0) > 0`),
  noteLength: check('review_labels_note_length', sql`${t.note} IS NULL OR char_length(${t.note}) <= 4000`),
  provider: check('review_labels_provider', sql`${t.provider} IN ('anthropic', 'openai', 'google')`),
}));

// ---- Discussion board (SPEC.md §7, §10) ----

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    dimensionId: uuid('dimension_id')
      .notNull()
      .references(() => dimensions.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    removedBy: uuid('removed_by'),
  },
  (t) => ({
    dimensionIdx: index('comments_dimension_idx').on(t.tenantId, t.dimensionId),
  }),
);

export const commentVotes = pgTable(
  'comment_votes',
  {
    commentId: uuid('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vote: smallint('vote').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.commentId, t.userId] }),
  }),
);

export const moderationActions = pgTable('moderation_actions', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  commentId: uuid('comment_id')
    .notNull()
    .references(() => comments.id, { onDelete: 'cascade' }),
  actorId: uuid('actor_id').notNull(),
  action: moderationActionEnum('action').notNull(),
  reason: text('reason'),
  ts: timestamp('ts', { withTimezone: true }).notNull().defaultNow(),
});

// ---- Unchanged from v0 ----

export const outreachContacts = pgTable('outreach_contacts', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  publishedVersionId: uuid('published_version_id'),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
});

export const outreachContactVersions = pgTable('outreach_contact_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  contactId: uuid('contact_id')
    .notNull()
    .references(() => outreachContacts.id, { onDelete: 'cascade' }),
  versionNum: integer('version_num').notNull(),
  status: versionStatusEnum('status').notNull(),
  data: jsonb('data').$type<OutreachContactData>().notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
}, (t) => ({
  uniqContactVersion: unique('outreach_contact_versions_contact_version_uniq').on(t.contactId, t.versionNum),
}));

export const customPages = pgTable(
  'custom_pages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    publishedVersionId: uuid('published_version_id'),
  },
  (t) => ({
    uniqTenantSlug: unique('custom_pages_tenant_slug_uniq').on(t.tenantId, t.slug),
  }),
);

export const customPageVersions = pgTable('custom_page_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  pageId: uuid('page_id')
    .notNull()
    .references(() => customPages.id, { onDelete: 'cascade' }),
  versionNum: integer('version_num').notNull(),
  status: versionStatusEnum('status').notNull(),
  title: text('title').notNull(),
  mdxBody: text('mdx_body').notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
}, (t) => ({
  uniqPageVersion: unique('custom_page_versions_page_version_uniq').on(t.pageId, t.versionNum),
}));

export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'bigint' }).primaryKey(),
  /**
   * The portrait the change belongs to. Null for a change to an account
   * itself (staff access, written by staff.ts in the system context), which
   * belongs to no portrait: no portrait owner reads it, and the app role
   * cannot write it (the audit_log policies match no tenant).
   */
  tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  userId: uuid('user_id'),
  entity: text('entity').notNull(),
  entityId: uuid('entity_id').notNull(),
  action: text('action').notNull(),
  before: jsonb('before'),
  after: jsonb('after'),
  ts: timestamp('ts', { withTimezone: true }).notNull().defaultNow(),
});

// ---- Invitations (SPEC-v4 §2) ----
// Exactly one scope: a tenant role (owner/editor/viewer/moderator) or an
// organization role (owner/billing). Bound to the invited email — accepting
// requires a signed-in account with that verified address, so a forwarded
// link is useless. Only the token's sha256 is stored.

export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    email: text('email').notNull(),
    role: text('role').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => ({
    oneScope: check(
      'invitations_one_scope',
      sql`(${t.tenantId} IS NOT NULL AND ${t.organizationId} IS NULL AND ${t.role} IN ('owner','editor','viewer','moderator'))
        OR (${t.organizationId} IS NOT NULL AND ${t.tenantId} IS NULL AND ${t.role} IN ('owner','billing'))`,
    ),
    emailIdx: index('invitations_email_idx').on(t.email),
  }),
);

// ---- Billing (SPEC-v4 §3) ----
// One subscription per organization. Our row is the entitlement source of
// truth: Stripe webhooks sync card/invoice subscriptions into it, and manual
// government contracts (collection 'contract') live here with no Stripe ids.

export const subscriptions = pgTable('subscriptions', {
  organizationId: uuid('organization_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  plan: text('plan').notNull(),
  status: subscriptionStatusEnum('status').notNull(),
  collection: collectionMethodEnum('collection').notNull(),
  stripeSubscriptionId: text('stripe_subscription_id').unique(),
  stripePriceId: text('stripe_price_id'),
  currentPeriodStart: timestamp('current_period_start', { withTimezone: true }).notNull(),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  /**
   * Stripe invoice collection only (migration 0017): when a paid invoice of
   * this Stripe subscription was first seen. Stripe makes a send_invoice
   * subscription active before anything is paid; research waits for this
   * (core standing 'awaiting_payment'). Kept while the row follows the same
   * Stripe subscription, cleared when another one replaces it.
   */
  firstInvoicePaidAt: timestamp('first_invoice_paid_at', { withTimezone: true }),
  poNumber: text('po_number'),
  /** Contract terms set by staff; null means the plan's catalog limit. */
  researchSessionsOverride: integer('research_sessions_override'),
  portraitsOverride: integer('portraits_override'),
  seatsOverride: integer('seats_override'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Processed Stripe webhook events: the idempotency ledger (event id is the key). */
export const billingEvents = pgTable('billing_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  organizationId: uuid('organization_id').references(() => organizations.id, {
    onDelete: 'set null',
  }),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  payload: jsonb('payload').notNull(),
});

export type CreditLedgerKind = 'topup' | 'research_debit' | 'policy_debit' | 'refund' | 'staff_grant';

/**
 * Immutable usage-based research credit ledger (migration 0029).
 * Top-ups and staff grants are positive `amount_cents`; research and policy
 * debits are negative `amount_cents`, recording exact `raw_cost_usd` and
 * `markup_rate` (`1 + charge`, default 0.15 -> 1.15x) for full transparency.
 */
export const organizationCreditLedger = pgTable(
  'organization_credit_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<CreditLedgerKind>().notNull(),
    amountCents: integer('amount_cents').notNull(),
    rawCostUsd: real('raw_cost_usd'),
    markupRate: real('markup_rate'),
    researchRunId: uuid('research_run_id').references(() => researchRuns.id, { onDelete: 'set null' }),
    policyAnalysisId: uuid('policy_analysis_id').references(() => policyAnalyses.id, { onDelete: 'set null' }),
    stripeSessionId: text('stripe_session_id'),
    note: text('note'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    orgCreatedIdx: index('org_credit_ledger_org_created_idx').on(t.organizationId, t.createdAt),
    kindCheck: check(
      'org_credit_ledger_kind_check',
      sql`${t.kind} IN ('topup', 'research_debit', 'policy_debit', 'refund', 'staff_grant')`,
    ),
  }),
);

/** Voluntary public-good donations processed via Stripe Checkout (migration 0029). */
export const donations = pgTable(
  'donations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    stripeSessionId: text('stripe_session_id').notNull().unique(),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('usd'),
    donorEmail: text('donor_email'),
    message: text('message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    amountPositive: check('donations_amount_positive', sql`${t.amountCents} > 0`),
  }),
);

export type WaiverKind = 'free' | 'sliding_scale';
export type WaiverStatus = 'pending' | 'approved' | 'declined';

/** Community requests for free or sliding-scale research runs, held until staff reviews (migration 0029). */
export const researchWaiverRequests = pgTable(
  'research_waiver_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    requesterUserId: uuid('requester_user_id').references(() => users.id, { onDelete: 'set null' }),
    placeName: text('place_name').notNull(),
    region: text('region'),
    contactName: text('contact_name'),
    contactEmail: text('contact_email').notNull(),
    waiverKind: text('waiver_kind').$type<WaiverKind>().notNull(),
    proposedContributionCents: integer('proposed_contribution_cents').notNull().default(0),
    reason: text('reason').notNull(),
    dimensionMode: text('dimension_mode').$type<'standard' | 'custom'>().notNull().default('standard'),
    selectedDimensions: jsonb('selected_dimensions').$type<string[]>().notNull().default([]),
    modelOptionId: text('model_option_id').notNull(),
    carbonFree: boolean('carbon_free').notNull().default(true),
    estimatedCostCents: integer('estimated_cost_cents').notNull().default(0),
    status: text('status').$type<WaiverStatus>().notNull().default('pending'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewNote: text('review_note'),
    grantedCreditsCents: integer('granted_credits_cents'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    statusCreatedIdx: index('research_waiver_status_created_idx').on(t.status, t.createdAt),
    kindCheck: check('research_waiver_kind_check', sql`${t.waiverKind} IN ('free', 'sliding_scale')`),
    dimModeCheck: check('research_waiver_dim_mode_check', sql`${t.dimensionMode} IN ('standard', 'custom')`),
    statusCheck: check('research_waiver_status_check', sql`${t.status} IN ('pending', 'approved', 'declined')`),
  }),
);

/** Operator-editable deployment settings (e.g. research billing multiplier, carbon routing policy). */
export const deploymentSettings = pgTable('deployment_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Semi-technical community GitHub repo submissions requesting free public hosting (migration 0029). */
export const portraitHostSubmissions = pgTable(
  'portrait_host_submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterUserId: uuid('requester_user_id').references(() => users.id, { onDelete: 'set null' }),
    placeName: text('place_name').notNull(),
    region: text('region'),
    repoUrl: text('repo_url').notNull(),
    contactName: text('contact_name'),
    contactEmail: text('contact_email').notNull(),
    notes: text('notes'),
    status: text('status').$type<WaiverStatus>().notNull().default('pending'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewNote: text('review_note'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    statusCreatedIdx: index('portrait_host_sub_status_created_idx').on(t.status, t.createdAt),
    statusCheck: check('portrait_host_sub_status_check', sql`${t.status} IN ('pending', 'approved', 'declined')`),
    githubUrl: check('portrait_host_sub_github_url', sql`${t.repoUrl} LIKE 'https://github.com/%'`),
  }),
);

// ---- Relations ----

// ---- Policy analysis (SPEC-v5 §2) ----------------------------------------------

export const policyAnalysisStatusEnum = pgEnum('policy_analysis_status', [
  'queued',
  'running',
  'complete',
  'failed',
]);

/**
 * A policy brief and its AI-drafted projected impacts — staff plane only.
 * A plan-funded analysis counts as one research session against the
 * organization's plan while queued, running, or complete (failed analyses
 * are not billed); one funded by the organization's own key is not counted.
 */
export const policyAnalyses = pgTable(
  'policy_analyses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    brief: text('brief').notNull(),
    sourceUrl: text('source_url'),
    status: policyAnalysisStatusEnum('status').notNull().default('queued'),
    /**
     * Who pays for the session, as the research gate decided when the analysis
     * was created (apps/web/lib/policy-actions.ts, in the gate's transaction).
     * The plan's allowance counts only 'plan' analyses, and the worker runs the
     * session on the key this names (apps/worker policy-analyze.ts). Written in
     * the system context only; the app role reads it (migration 0012).
     */
    funding: researchFundingEnum('funding').notNull().default('plan'),
    /** Schema-validated model output (core policyAnalysisOutputSchema). */
    result: jsonb('result').$type<PolicyAnalysisOutput>(),
    /** Per-dimension projections re-scored with the published thresholds. */
    projections: jsonb('projections').$type<DimensionProjection[]>(),
    /**
     * What the worker changed to fit the model's answer to the output
     * contract before validating it (a non-https source dropped, an impact
     * on an unknown dimension set aside, an over-long summary shortened),
     * one plain sentence each, shown to staff with the result. Null or empty
     * when the answer fit as given. (Migration 0009.)
     */
    adjustments: jsonb('adjustments').$type<string[]>(),
    error: text('error'),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    tokenUsage: jsonb('token_usage').$type<SessionTokenUsage>(),
    /** Gzipped session transcript; not readable by the app role (migration 0008). */
    transcript: bytea('transcript'),
  },
  (t) => ({
    tenantCreatedIdx: index('policy_analyses_tenant_created_idx').on(t.tenantId, t.createdAt),
    briefLength: check('policy_analyses_brief_length', sql`char_length(${t.brief}) BETWEEN 1 AND 60000`),
  }),
);

// ---- Emergency view (SPEC-v5 §3) --------------------------------------------------

export const hazardKindEnum = pgEnum('hazard_kind', [
  'coastal_storm',
  'flooding',
  'extreme_heat',
  'winter_weather',
  'high_winds',
  'air_quality',
  'drought',
  'wildfire',
  'earthquake',
  'infectious_disease',
  'infrastructure_failure',
  'other',
]);

export const resourceKindEnum = pgEnum('emergency_resource_kind', [
  'cooling_center',
  'shelter',
  'hotline',
  'mutual_aid',
  'food',
  'medical',
  'other',
]);

/** A threat to the jurisdiction, rated by staff; public once published. */
export const hazards = pgTable(
  'hazards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    kind: hazardKindEnum('kind').notNull(),
    description: text('description').notNull().default(''),
    likelihood: smallint('likelihood').notNull(),
    severity: smallint('severity').notNull(),
    /** Doughnut dimensions this hazard threatens, with impact level. */
    dimensions: jsonb('dimensions').$type<HazardDimensionImpact[]>().notNull().default([]),
    /** NWS event names that mean this hazard is happening now ("Heat Advisory"). */
    nwsEvents: text('nws_events').array().notNull().default(sql`'{}'::text[]`),
    displayOrder: integer('display_order').notNull().default(0),
    published: boolean('published').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    tenantSlug: unique('hazards_tenant_slug').on(t.tenantId, t.slug),
    likelihoodRange: check('hazards_likelihood_range', sql`${t.likelihood} BETWEEN 1 AND 5`),
    severityRange: check('hazards_severity_range', sql`${t.severity} BETWEEN 1 AND 5`),
  }),
);

/** An adopted plan residents should know about (hazard mitigation, heat, coastal storm…). */
export const emergencyPlans = pgTable(
  'emergency_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    agency: text('agency').notNull(),
    url: text('url').notNull(),
    adoptedYear: integer('adopted_year'),
    summary: text('summary').notNull().default(''),
    /** BCP 47 codes of the languages the plan itself is published in. */
    languages: text('languages').array().notNull().default(sql`'{}'::text[]`),
    hazardSlugs: text('hazard_slugs').array().notNull().default(sql`'{}'::text[]`),
    displayOrder: integer('display_order').notNull().default(0),
    published: boolean('published').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    httpsUrl: check('emergency_plans_https_url', sql`${t.url} LIKE 'https://%'`),
  }),
);

/** Help during an emergency: cooling centers, shelters, hotlines, mutual aid. */
export const emergencyResources = pgTable(
  'emergency_resources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: resourceKindEnum('kind').notNull(),
    description: text('description').notNull().default(''),
    phone: text('phone'),
    url: text('url'),
    hazardSlugs: text('hazard_slugs').array().notNull().default(sql`'{}'::text[]`),
    displayOrder: integer('display_order').notNull().default(0),
    published: boolean('published').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    httpsUrl: check('emergency_resources_https_url', sql`${t.url} IS NULL OR ${t.url} LIKE 'https://%'`),
  }),
);

/** Official alerts as issued (NWS CAP), refreshed by the worker's alerts_sync cron. */
export const emergencyAlerts = pgTable(
  'emergency_alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    sourceId: text('source_id').notNull(),
    event: text('event').notNull(),
    severity: text('severity').notNull(),
    urgency: text('urgency').notNull(),
    certainty: text('certainty').notNull(),
    headline: text('headline'),
    description: text('description').notNull(),
    instruction: text('instruction'),
    areaDesc: text('area_desc').notNull(),
    senderName: text('sender_name').notNull(),
    url: text('url').notNull(),
    effective: timestamp('effective', { withTimezone: true }).notNull(),
    expires: timestamp('expires', { withTimezone: true }),
    ends: timestamp('ends', { withTimezone: true }),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    sourceUnique: unique('emergency_alerts_source_unique').on(t.tenantId, t.source, t.sourceId),
  }),
);

/** Per-portrait sync health, so the page can say when it last checked. */
export const emergencyAlertSyncs = pgTable('emergency_alert_syncs', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }).notNull(),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  lastError: text('last_error'),
});

// ---- Getting involved (SPEC-v6 §4) ----

/** How a listing lets people take part, shown in words on the public pages. */
export const involvementKindEnum = pgEnum('involvement_kind', [
  'volunteer',
  'services',
  'civic',
  'organize',
  'other',
]);

/** What an organization's form submission offers. */
export const involvementSubmissionKindEnum = pgEnum('involvement_submission_kind', ['listing', 'suggestion']);

/** Where a submission stands in staff review. */
export const involvementSubmissionStatusEnum = pgEnum('involvement_submission_status', [
  'new',
  'approved',
  'declined',
  'spam',
]);

/**
 * One way to get involved — a program, organization, public body, or
 * campaign — curated by staff or created from an approved submission.
 * Public once published.
 */
export const involvementListings = pgTable(
  'involvement_listings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** What a resident can do, in plain language. */
    description: text('description').notNull(),
    url: text('url'),
    phone: text('phone'),
    kind: involvementKindEnum('kind').notNull(),
    /** Framework dimension slugs this serves; empty = every dimension. */
    dimensionSlugs: text('dimension_slugs').array().notNull().default(sql`'{}'::text[]`),
    /** The public page this listing was drawn from (seed scripts), for staff checking it. */
    sourceUrl: text('source_url'),
    /** When staff (or a seed run that reached it) last confirmed the link works. */
    linkCheckedAt: timestamp('link_checked_at', { withTimezone: true }),
    /** The submission this listing was approved from, if any. */
    submissionId: uuid('submission_id'),
    displayOrder: integer('display_order').notNull().default(0),
    published: boolean('published').notNull().default(false),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    tenantName: unique('involvement_listings_tenant_name').on(t.tenantId, t.name),
    httpsUrl: check('involvement_listings_https_url', sql`${t.url} IS NULL OR ${t.url} LIKE 'https://%'`),
    httpsSource: check(
      'involvement_listings_https_source',
      sql`${t.sourceUrl} IS NULL OR ${t.sourceUrl} LIKE 'https://%'`,
    ),
    nameLength: check('involvement_listings_name_length', sql`char_length(${t.name}) BETWEEN 1 AND 160`),
    descriptionLength: check(
      'involvement_listings_description_length',
      sql`char_length(${t.description}) BETWEEN 1 AND 600`,
    ),
  }),
);

/**
 * An organization putting itself forward (or a suggestion), from the public
 * form; no account needed. Contact details live only here and are readable
 * only by the portrait's editors (RLS).
 */
export const involvementSubmissions = pgTable(
  'involvement_submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    kind: involvementSubmissionKindEnum('kind').notNull(),
    /** Framework dimension slug, or null for "several / not sure". */
    dimensionSlug: text('dimension_slug'),
    orgName: text('org_name'),
    about: text('about'),
    /** Why it is a good way to get involved — or the suggestion itself. */
    pitch: text('pitch').notNull(),
    website: text('website'),
    contactName: text('contact_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone'),
    /** The language the form was shown in. */
    locale: text('locale').notNull(),
    /** Keyed hash of the network address, for rate limits only. */
    ipHash: text('ip_hash').notNull(),
    status: involvementSubmissionStatusEnum('status').notNull().default('new'),
    reviewNote: text('review_note'),
    reviewedBy: uuid('reviewed_by'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    listingId: uuid('listing_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    tenantStatusIdx: index('involvement_submissions_tenant_status_idx').on(t.tenantId, t.status, t.createdAt),
    rateIdx: index('involvement_submissions_rate_idx').on(t.tenantId, t.ipHash, t.createdAt),
    pitchLength: check('involvement_submissions_pitch_length', sql`char_length(${t.pitch}) BETWEEN 1 AND 2000`),
    aboutLength: check('involvement_submissions_about_length', sql`${t.about} IS NULL OR char_length(${t.about}) <= 1000`),
    orgRequired: check(
      'involvement_submissions_org_required',
      sql`${t.kind} = 'suggestion' OR (${t.orgName} IS NOT NULL AND ${t.about} IS NOT NULL)`,
    ),
    httpsWebsite: check(
      'involvement_submissions_https_website',
      sql`${t.website} IS NULL OR ${t.website} LIKE 'https://%' OR ${t.website} LIKE 'http://%'`,
    ),
  }),
);

export type InvolvementListing = typeof involvementListings.$inferSelect;
export type InvolvementSubmission = typeof involvementSubmissions.$inferSelect;

// ---- Translation requests and organization API keys (SPEC-v7 §3.5, §4) ----

/**
 * A reader asking for a portrait in their language while the portrait's
 * `translation` feature is off. Anyone may file one (no account); staff see
 * counts per language. The network address is stored only as a keyed hash,
 * for rate limiting.
 */
export const translationRequests = pgTable(
  'translation_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** A supported locale code (lib/i18n/locales), never 'en'. */
    locale: text('locale').notNull(),
    /** The unprefixed page the reader was on. */
    path: text('path').notNull(),
    ipHash: text('ip_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    tenantLocaleIdx: index('translation_requests_tenant_locale_idx').on(t.tenantId, t.locale),
    rateIdx: index('translation_requests_rate_idx').on(t.tenantId, t.ipHash, t.createdAt),
    pathLength: check('translation_requests_path_length', sql`char_length(${t.path}) BETWEEN 1 AND 300`),
    notEnglish: check('translation_requests_not_english', sql`${t.locale} <> 'en'`),
  }),
);

/**
 * An organization's own model-provider key (SPEC-v7 §4): research and policy
 * sessions for the organization run on it. Stored only as AES-256-GCM
 * ciphertext; the app role may read the hint and dates but never the
 * ciphertext (column grants, migration 0011) — only the worker decrypts.
 */
export const organizationApiKeys = pgTable(
  'organization_api_keys',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    provider: text('provider').$type<ResearchProvider>().notNull().default('anthropic'),
    /** base64(iv) . base64(ciphertext) . base64(auth tag), versioned: "v1:…". */
    ciphertext: text('ciphertext').notNull(),
    /** The key's last four characters, to show which key is on file. */
    keyHint: text('key_hint').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** When the provider last accepted the key. */
    validatedAt: timestamp('validated_at', { withTimezone: true }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.organizationId, t.provider] }),
    provider: check('organization_api_keys_provider', sql`${t.provider} IN ('anthropic', 'openai', 'google')`),
    hintLength: check('organization_api_keys_hint_length', sql`char_length(${t.keyHint}) <= 8`),
  }),
);

/**
 * One magic-link email asked for, by network address (migration 0016): the
 * ledger behind the per-address limit on sign-in emails (sign-in-requests.ts
 * admitSignInRequest), so nobody can turn the sign-in form into a way to mail
 * strangers in bulk. The address is stored only as a keyed hash, like
 * translation_requests.ip_hash. Auth plumbing: written and read before any
 * session exists, in the system context only — the app role has no grant on
 * it at all. Rows matter only inside the limit's window; older ones are
 * deleted as the same address asks again, and by the worker's privacy sweep
 * every quarter hour (pruneExpiredSignInRecords), which the created_at index
 * (migration 0017) serves.
 */
export const signInRequests = pgTable(
  'sign_in_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ipHash: text('ip_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    rateIdx: index('sign_in_requests_rate_idx').on(t.ipHash, t.createdAt),
    createdIdx: index('sign_in_requests_created_idx').on(t.createdAt),
  }),
);

// ---- Evidence-grounded RAG index (Ask this portrait) ----

/**
 * Citation-bearing text chunks derived from a portrait's published content
 * (`visibility = 'public'`) and member-only drafts/analyses (`visibility =
 * 'member'`). Works on standard Postgres 16 via native `tsvector` + GIN index
 * (migration 0025); RLS guarantees anonymous callers and non-members read only
 * `'public'` rows of live, published portraits.
 */
export const knowledgeChunks = pgTable(
  'knowledge_chunks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    visibility: text('visibility').$type<KnowledgeVisibility>().notNull(),
    sourceKind: text('source_kind').$type<KnowledgeSourceKind>().notNull(),
    sourceRef: text('source_ref').notNull(),
    dimensionSlug: text('dimension_slug'),
    title: text('title').notNull(),
    citationLabel: text('citation_label').notNull(),
    citationUrl: text('citation_url'),
    content: text('content').notNull(),
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`setweight(to_tsvector('english', coalesce("title", '')), 'A') || setweight(to_tsvector('english', coalesce("dimension_slug", '') || ' ' || coalesce("citation_label", '')), 'B') || setweight(to_tsvector('english', coalesce("content", '')), 'C')`,
    ),
    contentHash: text('content_hash').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    tenantVisSourceUniq: unique('knowledge_chunks_tenant_vis_source_uniq').on(
      t.tenantId,
      t.visibility,
      t.sourceKind,
      t.sourceRef,
    ),
    tenantVisibilityIdx: index('knowledge_chunks_tenant_visibility_idx').on(t.tenantId, t.visibility),
    tenantDimIdx: index('knowledge_chunks_tenant_dim_idx').on(t.tenantId, t.dimensionSlug),
    searchVectorIdx: index('knowledge_chunks_search_vector_idx').using('gin', t.searchVector),
    visibilityCheck: check('knowledge_chunks_visibility_check', sql`${t.visibility} IN ('public', 'member')`),
    sourceKindCheck: check(
      'knowledge_chunks_source_kind_check',
      sql`${t.sourceKind} IN ('indicator', 'evidence_text', 'custom_page', 'policy_analysis', 'outreach')`,
    ),
    policyMemberOnlyCheck: check(
      'knowledge_chunks_policy_member_only',
      sql`${t.sourceKind} <> 'policy_analysis' OR ${t.visibility} = 'member'`,
    ),
  }),
);

export type KnowledgeChunk = typeof knowledgeChunks.$inferSelect;
export type NewKnowledgeChunk = typeof knowledgeChunks.$inferInsert;

export type TranslationRequest = typeof translationRequests.$inferSelect;
export type OrganizationApiKey = typeof organizationApiKeys.$inferSelect;
export type SignInRequest = typeof signInRequests.$inferSelect;

export type PolicyAnalysis = typeof policyAnalyses.$inferSelect;
export type Hazard = typeof hazards.$inferSelect;
export type EmergencyPlan = typeof emergencyPlans.$inferSelect;
export type EmergencyResource = typeof emergencyResources.$inferSelect;
export type EmergencyAlert = typeof emergencyAlerts.$inferSelect;

export const organizationsRelations = relations(organizations, ({ one, many }) => ({
  tenants: many(tenants),
  members: many(organizationMembers),
  subscription: one(subscriptions, {
    fields: [organizations.id],
    references: [subscriptions.organizationId],
  }),
}));

export const organizationMembersRelations = relations(organizationMembers, ({ one }) => ({
  organization: one(organizations, {
    fields: [organizationMembers.organizationId],
    references: [organizations.id],
  }),
  user: one(users, { fields: [organizationMembers.userId], references: [users.id] }),
}));

export const tenantsRelations = relations(tenants, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [tenants.organizationId],
    references: [organizations.id],
  }),
  members: many(tenantMembers),
  config: many(tenantConfig),
  dimensions: many(dimensions),
  researchRuns: many(researchRuns),
  comments: many(comments),
  outreachContacts: many(outreachContacts),
  customPages: many(customPages),
  auditEntries: many(auditLog),
}));

export const tenantConfigRelations = relations(tenantConfig, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantConfig.tenantId],
    references: [tenants.id],
  }),
}));

export const tenantMembersRelations = relations(tenantMembers, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantMembers.tenantId],
    references: [tenants.id],
  }),
}));

export const dimensionsRelations = relations(dimensions, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [dimensions.tenantId],
    references: [tenants.id],
  }),
  versions: many(dimensionVersions),
  findings: many(findings),
  comments: many(comments),
  publishedVersion: one(dimensionVersions, {
    fields: [dimensions.publishedVersionId],
    references: [dimensionVersions.id],
    relationName: 'dimension_published_version',
  }),
}));

export const dimensionVersionsRelations = relations(dimensionVersions, ({ one }) => ({
  dimension: one(dimensions, {
    fields: [dimensionVersions.dimensionId],
    references: [dimensions.id],
  }),
  researchRun: one(researchRuns, {
    fields: [dimensionVersions.researchRunId],
    references: [researchRuns.id],
  }),
}));

export const researchRunsRelations = relations(researchRuns, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [researchRuns.tenantId],
    references: [tenants.id],
  }),
  sessions: many(researchSessions),
}));

export const researchSessionsRelations = relations(researchSessions, ({ one, many }) => ({
  run: one(researchRuns, {
    fields: [researchSessions.runId],
    references: [researchRuns.id],
  }),
  dimension: one(dimensions, {
    fields: [researchSessions.dimensionId],
    references: [dimensions.id],
  }),
  findings: many(findings),
}));

export const findingsRelations = relations(findings, ({ one }) => ({
  session: one(researchSessions, {
    fields: [findings.sessionId],
    references: [researchSessions.id],
  }),
  dimension: one(dimensions, {
    fields: [findings.dimensionId],
    references: [dimensions.id],
  }),
}));

export const commentsRelations = relations(comments, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [comments.tenantId],
    references: [tenants.id],
  }),
  dimension: one(dimensions, {
    fields: [comments.dimensionId],
    references: [dimensions.id],
  }),
  parent: one(comments, {
    fields: [comments.parentId],
    references: [comments.id],
    relationName: 'comment_parent',
  }),
  replies: many(comments, { relationName: 'comment_parent' }),
  votes: many(commentVotes),
  moderationActions: many(moderationActions),
}));

export const commentVotesRelations = relations(commentVotes, ({ one }) => ({
  comment: one(comments, {
    fields: [commentVotes.commentId],
    references: [comments.id],
  }),
}));

export const moderationActionsRelations = relations(moderationActions, ({ one }) => ({
  tenant: one(tenants, {
    fields: [moderationActions.tenantId],
    references: [tenants.id],
  }),
  comment: one(comments, {
    fields: [moderationActions.commentId],
    references: [comments.id],
  }),
}));

export const outreachContactsRelations = relations(outreachContacts, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [outreachContacts.tenantId],
    references: [tenants.id],
  }),
  versions: many(outreachContactVersions),
  publishedVersion: one(outreachContactVersions, {
    fields: [outreachContacts.publishedVersionId],
    references: [outreachContactVersions.id],
    relationName: 'outreach_contact_published_version',
  }),
}));

export const outreachContactVersionsRelations = relations(outreachContactVersions, ({ one }) => ({
  contact: one(outreachContacts, {
    fields: [outreachContactVersions.contactId],
    references: [outreachContacts.id],
  }),
}));

export const customPagesRelations = relations(customPages, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [customPages.tenantId],
    references: [tenants.id],
  }),
  versions: many(customPageVersions),
  publishedVersion: one(customPageVersions, {
    fields: [customPages.publishedVersionId],
    references: [customPageVersions.id],
    relationName: 'custom_page_published_version',
  }),
}));

export const customPageVersionsRelations = relations(customPageVersions, ({ one }) => ({
  page: one(customPages, {
    fields: [customPageVersions.pageId],
    references: [customPages.id],
  }),
}));

export const auditLogRelations = relations(auditLog, ({ one }) => ({
  tenant: one(tenants, {
    fields: [auditLog.tenantId],
    references: [tenants.id],
  }),
}));

// ---- Row types ----

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
export type OrganizationMember = typeof organizationMembers.$inferSelect;
export type Invitation = typeof invitations.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type NewSubscription = typeof subscriptions.$inferInsert;
export type OrganizationCreditLedgerRow = typeof organizationCreditLedger.$inferSelect;
export type DonationRow = typeof donations.$inferSelect;
export type ResearchWaiverRequestRow = typeof researchWaiverRequests.$inferSelect;
export type DeploymentSettingRow = typeof deploymentSettings.$inferSelect;
export type PortraitHostSubmissionRow = typeof portraitHostSubmissions.$inferSelect;
export type Tenant = typeof tenants.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;
export type TenantConfigRow = typeof tenantConfig.$inferSelect;
export type NewTenantConfigRow = typeof tenantConfig.$inferInsert;
export type TenantMember = typeof tenantMembers.$inferSelect;
export type NewTenantMember = typeof tenantMembers.$inferInsert;
export type Dimension = typeof dimensions.$inferSelect;
export type NewDimension = typeof dimensions.$inferInsert;
export type DimensionVersion = typeof dimensionVersions.$inferSelect;
export type NewDimensionVersion = typeof dimensionVersions.$inferInsert;
export type ResearchRun = typeof researchRuns.$inferSelect;
export type NewResearchRun = typeof researchRuns.$inferInsert;
export type ResearchSession = typeof researchSessions.$inferSelect;
export type NewResearchSession = typeof researchSessions.$inferInsert;
export type Finding = typeof findings.$inferSelect;
export type NewFinding = typeof findings.$inferInsert;
export type FindingAudit = typeof findingAudits.$inferSelect;
export type ReviewLabel = typeof reviewLabels.$inferSelect;
export type NewReviewLabel = typeof reviewLabels.$inferInsert;
export type Comment = typeof comments.$inferSelect;
export type NewComment = typeof comments.$inferInsert;
export type CommentVote = typeof commentVotes.$inferSelect;
export type NewCommentVote = typeof commentVotes.$inferInsert;
export type ModerationActionRow = typeof moderationActions.$inferSelect;
export type NewModerationActionRow = typeof moderationActions.$inferInsert;
export type OutreachContact = typeof outreachContacts.$inferSelect;
export type NewOutreachContact = typeof outreachContacts.$inferInsert;
export type OutreachContactVersion = typeof outreachContactVersions.$inferSelect;
export type NewOutreachContactVersion = typeof outreachContactVersions.$inferInsert;
export type CustomPage = typeof customPages.$inferSelect;
export type NewCustomPage = typeof customPages.$inferInsert;
export type CustomPageVersion = typeof customPageVersions.$inferSelect;
export type NewCustomPageVersion = typeof customPageVersions.$inferInsert;
export type AuditLogEntry = typeof auditLog.$inferSelect;
export type NewAuditLogEntry = typeof auditLog.$inferInsert;
