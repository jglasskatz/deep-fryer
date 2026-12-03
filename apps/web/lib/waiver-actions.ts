'use server';

import { revalidatePath } from 'next/cache';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import {
  CARBON_ROUTING_POLICIES,
  MAX_CREDIT_MARKUP,
  RESEARCH_MODEL_OPTIONS,
  emailFormat,
  estimateConfiguredRun,
  researchModelOptionById,
  slugError,
  slugify,
  type OperatorResearchConfig,
} from '@deep-fryer/core';
import {
  createHostedRepoSubmission,
  createWaiverRequest,
  dimensions,
  getOperatorResearchConfig,
  grantOrganizationCredits,
  organizationApiKeysInfo,
  organizationBySlug,
  organizationCreditBalanceCents,
  provisionOrganization,
  provisionTenant,
  researchRuns,
  reviewHostedRepoSubmission,
  reviewWaiverRequest,
  saveOperatorResearchConfig,
  tenantBySlug,
  tenantConfig,
} from '@deep-fryer/db';
import { action, UserError } from './action-result';
import { getAuth, requireOrgRole } from './auth';
import { systemDb } from './db';
import { appUrl, hasDatabase, smtpConfigured, supportEmail } from './env';
import { applyRun, createPlannedRunIn } from './research';
import { ensureCustomer, stripe } from './stripe';

const submitWaiverSchema = z.object({
  placeName: z.string().trim().min(2, 'Enter the city, town, or region name.').max(120),
  region: z.string().trim().max(120).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z.string().trim().check(emailFormat('Enter a valid email address so we can follow up.')),
  waiverKind: z.enum(['free', 'sliding_scale']),
  proposedContributionDollars: z.coerce.number().min(0).max(10_000).default(0),
  reason: z
    .string()
    .trim()
    .min(20, 'Please share a brief explanation (at least 20 characters) of why your community needs a waiver or sliding scale.')
    .max(3000),
  dimensionMode: z.enum(['standard', 'custom']),
  selectedDimensions: z.array(z.string().trim().min(1).max(80)).max(40),
  modelOptionId: z.string().trim().min(1).max(80),
  carbonFree: z.boolean(),
  organizationId: z.string().uuid().optional(),
  tenantId: z.string().uuid().optional(),
});

async function notifyOperatorOfWaiver(waiver: {
  id: string;
  placeName: string;
  region: string | null;
  contactName: string | null;
  contactEmail: string;
  waiverKind: 'free' | 'sliding_scale';
  proposedContributionCents: number;
  reason: string;
  dimensionMode: 'standard' | 'custom';
  selectedDimensions: string[];
  modelOptionId: string;
  carbonFree: boolean;
  estimatedCostCents: number;
}) {
  const adminLink = `${appUrl()}/admin/waivers`;
  const kindLabel =
    waiver.waiverKind === 'free'
      ? 'Free research waiver (100%)'
      : `Sliding scale (proposed $${(waiver.proposedContributionCents / 100).toFixed(2)})`;
  console.info(
    `[waiver] NEW PENDING REQUEST ${waiver.id} | place="${waiver.placeName}" | kind="${kindLabel}" | est=$${(
      waiver.estimatedCostCents / 100
    ).toFixed(2)} | contact=${waiver.contactEmail} | review=${adminLink}`,
  );

  const to = supportEmail();
  if (!smtpConfigured() || !to || !process.env.SMTP_URL || !process.env.EMAIL_FROM) return;

  try {
    const transporter = nodemailer.createTransport(process.env.SMTP_URL);
    const dimsText =
      waiver.dimensionMode === 'standard'
        ? 'Standard (all 21 dimensions)'
        : `Custom (${waiver.selectedDimensions.length} dimensions: ${waiver.selectedDimensions.join(', ')})`;
    await transporter.sendMail({
      from: process.env.EMAIL_FROM,
      to,
      replyTo: waiver.contactEmail,
      subject: `[deep-fryer] Research waiver request: ${waiver.placeName}`,
      text: [
        `A new research waiver request is awaiting your review before launching.`,
        ``,
        `Place: ${waiver.placeName}${waiver.region ? ` (${waiver.region})` : ''}`,
        `Contact: ${waiver.contactName ? `${waiver.contactName} <${waiver.contactEmail}>` : waiver.contactEmail}`,
        `Request type: ${kindLabel}`,
        `Dimensions: ${dimsText}`,
        `Model preset: ${waiver.modelOptionId}`,
        `Carbon-free run: ${waiver.carbonFree ? 'Yes' : 'No'}`,
        `Estimated cost: $${(waiver.estimatedCostCents / 100).toFixed(2)}`,
        ``,
        `Why free / sliding scale:`,
        waiver.reason,
        ``,
        `Review & approve or decline in Admin:`,
        adminLink,
      ].join('\n'),
    });
  } catch (err) {
    console.warn('[waiver] failed to send operator email notification', err);
  }
}

/**
 * Submit a free or sliding-scale research waiver request.
 * Works for both signed-in and signed-out community groups; held in `pending`
 * status until staff reviews and approves it in `/admin/waivers`.
 */
export const submitResearchWaiver = action(
  async (input: z.input<typeof submitWaiverSchema>) => {
    const parsed = submitWaiverSchema.safeParse(input);
    if (!parsed.success) {
      throw new UserError(parsed.error.issues[0]?.message ?? 'Please check the waiver form and try again.');
    }
    const data = parsed.data;
    if (data.dimensionMode === 'custom' && data.selectedDimensions.length === 0) {
      throw new UserError('Select at least one dimension to research.');
    }
    const dimCount = data.dimensionMode === 'standard' ? 21 : data.selectedDimensions.length;

    if (!hasDatabase()) {
      const estimate = estimateConfiguredRun({
        dimensionCount: dimCount,
        modelOptionId: data.modelOptionId,
        carbonFree: data.carbonFree,
      });
      await notifyOperatorOfWaiver({
        id: 'local-preview',
        placeName: data.placeName,
        region: data.region || null,
        contactName: data.contactName || null,
        contactEmail: data.contactEmail,
        waiverKind: data.waiverKind,
        proposedContributionCents: Math.round(data.proposedContributionDollars * 100),
        reason: data.reason,
        dimensionMode: data.dimensionMode,
        selectedDimensions: data.selectedDimensions,
        modelOptionId: data.modelOptionId,
        carbonFree: data.carbonFree,
        estimatedCostCents: estimate.estimatedTotalCents,
      });
      return { id: 'local-preview', status: 'pending' as const };
    }

    const db = systemDb();
    const auth = await getAuth().catch(() => null);
    const operatorConfig = await getOperatorResearchConfig(db);
    const carbonFree =
      operatorConfig.carbonRoutingPolicy === 'carbon_free_only' ? true : data.carbonFree;
    const estimate = estimateConfiguredRun({
      dimensionCount: dimCount,
      modelOptionId: data.modelOptionId,
      carbonFree,
      markupRate: operatorConfig.creditMarkup,
    });

    const row = await createWaiverRequest(db, {
      organizationId: data.organizationId ?? null,
      tenantId: data.tenantId ?? null,
      requesterUserId: auth?.userId ?? null,
      placeName: data.placeName,
      region: data.region || null,
      contactName: data.contactName || null,
      contactEmail: data.contactEmail,
      waiverKind: data.waiverKind,
      proposedContributionCents:
        data.waiverKind === 'free' ? 0 : Math.round(data.proposedContributionDollars * 100),
      reason: data.reason,
      dimensionMode: data.dimensionMode,
      selectedDimensions: data.selectedDimensions,
      modelOptionId: data.modelOptionId,
      carbonFree,
      estimatedCostCents: estimate.estimatedTotalCents,
    });

    await notifyOperatorOfWaiver(row);
    revalidatePath('/admin/waivers');
    return { id: row.id, status: row.status };
  },
);

const reviewWaiverSchema = z.object({
  id: z.string().uuid('Invalid waiver id.'),
  decision: z.enum(['approved', 'declined']),
  reviewNote: z.string().trim().max(1000).optional(),
  grantCreditsDollars: z.coerce.number().min(0).max(10_000).optional(),
});

/** Staff only: approve (optionally granting credits) or decline a pending research waiver request. */
export const reviewResearchWaiver = action(
  async (input: z.input<typeof reviewWaiverSchema>) => {
    const ctx = await getAuth();
    if (!ctx.isStaff) throw new UserError('Only deep-fryer staff can review research waivers.');
    const parsed = reviewWaiverSchema.safeParse(input);
    if (!parsed.success) {
      throw new UserError(parsed.error.issues[0]?.message ?? 'Invalid review input.');
    }
    const { id, decision, reviewNote, grantCreditsDollars } = parsed.data;
    const grantedCents =
      decision === 'approved' && grantCreditsDollars && grantCreditsDollars > 0
        ? Math.round(grantCreditsDollars * 100)
        : null;

    const db = systemDb();
    const updated = await reviewWaiverRequest(db, {
      id,
      decision,
      reviewedBy: ctx.userId,
      reviewNote: reviewNote || null,
      grantedCreditsCents: grantedCents,
    });
    if (!updated) throw new UserError('This waiver request was already reviewed or does not exist.');

    if (decision === 'approved' && grantedCents && updated.organizationId) {
      await grantOrganizationCredits(db, {
        organizationId: updated.organizationId,
        amountCents: grantedCents,
        note: `Approved ${updated.waiverKind === 'free' ? 'free waiver' : 'sliding-scale waiver'} for ${updated.placeName}`,
        createdBy: ctx.userId,
      });
    }

    revalidatePath('/admin/waivers');
    return { id: updated.id, status: updated.status };
  },
);

const operatorConfigSchema = z.object({
  creditMarkup: z.coerce
    .number()
    .finite('Enter a valid charge rate (e.g. 0.15 for 1.15x).')
    .min(0, 'Charge rate cannot be negative.')
    .max(MAX_CREDIT_MARKUP, `Charge rate must be at most ${MAX_CREDIT_MARKUP}.`),
  carbonRoutingPolicy: z.enum(CARBON_ROUTING_POLICIES),
  enabledModelIds: z.array(z.string().trim().min(1).max(80)).min(1, 'Enable at least one research model option.').max(20),
  defaultModelId: z.string().trim().min(1).max(80),
  showBenchmarkMetrics: z.boolean(),
});

/** Staff only: update deployment research billing multiplier (1 + charge), carbon routing policy, and model options. */
export const updateOperatorResearchConfig = action(
  async (input: z.input<typeof operatorConfigSchema>) => {
    const ctx = await getAuth();
    if (!ctx.isStaff) throw new UserError('Only deep-fryer staff can update research settings.');
    const parsed = operatorConfigSchema.safeParse(input);
    if (!parsed.success) {
      throw new UserError(parsed.error.issues[0]?.message ?? 'Check the research settings and try again.');
    }
    const validIds = new Set(RESEARCH_MODEL_OPTIONS.map((m) => m.id));
    let enabledModelIds = parsed.data.enabledModelIds.filter((id) => validIds.has(id));
    if (parsed.data.carbonRoutingPolicy === 'carbon_free_only') {
      const cfOnly = RESEARCH_MODEL_OPTIONS.filter((m) => m.carbonFreeCapable).map((m) => m.id);
      const intersection = enabledModelIds.filter((id) => cfOnly.includes(id));
      enabledModelIds = intersection.length > 0 ? intersection : cfOnly;
    }
    if (enabledModelIds.length === 0) {
      throw new UserError('Select at least one valid research model option.');
    }
    const defaultModelId = enabledModelIds.includes(parsed.data.defaultModelId)
      ? parsed.data.defaultModelId
      : enabledModelIds[0]!;

    const nextConfig: OperatorResearchConfig = {
      creditMarkup: Math.round(parsed.data.creditMarkup * 1000) / 1000,
      carbonRoutingPolicy: parsed.data.carbonRoutingPolicy,
      enabledModelIds,
      defaultModelId,
      showBenchmarkMetrics: parsed.data.showBenchmarkMetrics,
    };

    if (hasDatabase()) {
      await saveOperatorResearchConfig(systemDb(), nextConfig, ctx.userId);
    }
    revalidatePath('/admin/waivers');
    revalidatePath('/start');
    revalidatePath('/pay');
    revalidatePath('/pricing');
    return nextConfig;
  },
);

const hostedPortraitCheckoutSchema = z.object({
  placeName: z.string().trim().min(2, 'Enter the city, town, or region name.').max(120),
  region: z.string().trim().max(120).optional(),
  dimensionMode: z.enum(['standard', 'custom']),
  selectedDimensions: z.array(z.string().trim().min(1).max(80)).max(40),
  modelOptionId: z.string().trim().min(1).max(80),
  carbonFree: z.boolean(),
  orgSlug: z.string().trim().max(80).optional(),
});

async function uniquePortraitSlug(db: ReturnType<typeof systemDb>, placeName: string): Promise<string> {
  const base = slugify(placeName) || 'community';
  const safeBase = slugError(base) ? `${base}-portrait` : base;
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? safeBase : `${safeBase}-${i + 1}`;
    if (slugError(candidate)) continue;
    const [existingTenant, existingOrg] = await Promise.all([
      tenantBySlug(db, candidate),
      organizationBySlug(db, candidate),
    ]);
    if (!existingTenant && !existingOrg) return candidate;
  }
  return `${safeBase.slice(0, 36)}-${Date.now().toString(36).slice(-5)}`;
}

/**
 * End-to-end non-technical hosted portrait path:
 * Creates the organization (if needed) + portrait + planned research run with
 * the chosen dimensions & model preset, then either launches immediately (when
 * credit balance or BYOK already covers it) or opens Stripe Checkout configured
 * to auto-launch the run upon payment confirmation.
 */
export const startHostedPortraitCheckout = action(
  async (input: z.input<typeof hostedPortraitCheckoutSchema>) => {
    const ctx = await getAuth();
    if (!ctx.userId) throw new UserError('Sign in to start a portrait.');
    const parsed = hostedPortraitCheckoutSchema.safeParse(input);
    if (!parsed.success) {
      throw new UserError(parsed.error.issues[0]?.message ?? 'Please check your portrait configuration.');
    }
    const data = parsed.data;
    if (data.dimensionMode === 'custom' && data.selectedDimensions.length === 0) {
      throw new UserError('Select at least one dimension to research.');
    }

    const db = systemDb();
    const operatorConfig = await getOperatorResearchConfig(db);
    const carbonFree =
      operatorConfig.carbonRoutingPolicy === 'carbon_free_only' ? true : data.carbonFree;
    const modelOption = researchModelOptionById(data.modelOptionId);
    const dimCount = data.dimensionMode === 'standard' ? 21 : data.selectedDimensions.length;
    const estimate = estimateConfiguredRun({
      dimensionCount: dimCount,
      modelOptionId: modelOption.id,
      carbonFree,
      markupRate: operatorConfig.creditMarkup,
    });

    let org = data.orgSlug ? await organizationBySlug(db, data.orgSlug) : null;
    if (org) {
      await requireOrgRole(org.id, ['owner', 'billing']);
    }

    const slug = await uniquePortraitSlug(db, data.placeName);
    const created = await db.transaction(async (tx) => {
      if (!org) {
        org = await provisionOrganization(tx, {
          slug,
          name: data.placeName,
          billingEmail: ctx.email || undefined,
          ownerUserId: ctx.userId!,
        });
      }
      const { tenant } = await provisionTenant(tx, {
        slug,
        name: data.placeName,
        region: data.region || undefined,
        organizationId: org.id,
      });

      const regionDef = data.region ? `${data.placeName}, ${data.region}` : data.placeName;
      await tx
        .insert(tenantConfig)
        .values({
          tenantId: tenant.id,
          key: 'region',
          value: { name: data.placeName, definition: regionDef },
          updatedBy: ctx.userId,
        })
        .onConflictDoUpdate({
          target: [tenantConfig.tenantId, tenantConfig.key],
          set: { value: { name: data.placeName, definition: regionDef }, updatedBy: ctx.userId, updatedAt: new Date() },
        });

      let dimensionIds: string[] | undefined;
      if (data.dimensionMode === 'custom') {
        const rows = await tx
          .select({ id: dimensions.id })
          .from(dimensions)
          .where(
            and(
              eq(dimensions.tenantId, tenant.id),
              isNull(dimensions.archivedAt),
              inArray(dimensions.slug, data.selectedDimensions),
            ),
          );
        dimensionIds = rows.map((r) => r.id);
        if (dimensionIds.length === 0) {
          throw new UserError('None of the selected dimensions matched the framework.');
        }
      }

      const { run } = await createPlannedRunIn(tx, {
        tenantId: tenant.id,
        dimensionIds,
        requestedBy: ctx.userId,
      });

      // Stamp the chosen model option on the planned run so the worker executes those models.
      const updatedPlan = {
        ...run.plan,
        models: {
          ...run.plan.models,
          session_model: modelOption.researchModel,
          subagent_model: run.plan.models?.subagent_model ?? null,
          verifier_model: modelOption.verifierModel,
        },
      };
      await tx
        .update(researchRuns)
        .set({ plan: updatedPlan })
        .where(eq(researchRuns.id, run.id));

      return { org: org!, tenant, runId: run.id };
    });

    const [balanceCents, apiKeys] = await Promise.all([
      organizationCreditBalanceCents(db, created.org.id),
      organizationApiKeysInfo(db, created.org.id),
    ]);

    // Already funded via existing credit balance (e.g. waiver grant) or BYOK -> launch immediately!
    if (balanceCents >= estimate.estimatedTotalCents || apiKeys.length > 0) {
      await applyRun(created.tenant.id, created.runId);
      return {
        mode: 'launched' as const,
        url: `/${created.tenant.slug}/admin/research/${created.runId}`,
      };
    }

    const topUpDollars = Math.max(5, Math.ceil(estimate.estimatedTotalUsd));
    const customer = await ensureCustomer(created.org, { email: created.org.billingEmail ?? ctx.email });
    const session = await stripe().checkout.sessions.create({
      mode: 'payment',
      customer,
      client_reference_id: created.org.id,
      line_items: [
        {
          price_data: {
            currency: 'usd',
            unit_amount: topUpDollars * 100,
            product_data: {
              name: `Research for ${data.placeName}`,
              description: `${dimCount} Doughnut dimension${dimCount === 1 ? '' : 's'} · ${modelOption.label}${carbonFree ? ' · Carbon-free run' : ''}`,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        kind: 'research_credits',
        organization_id: created.org.id,
        requested_by: ctx.userId,
        auto_launch_run_id: created.runId,
        auto_launch_tenant_id: created.tenant.id,
      },
      success_url: `${appUrl()}/${created.tenant.slug}/admin/research/${created.runId}?credits=success`,
      cancel_url: `${appUrl()}/${created.tenant.slug}/admin/research/${created.runId}?credits=canceled`,
    });
    if (!session.url) throw new Error('checkout session has no url');
    return { mode: 'checkout' as const, url: session.url };
  },
);

const githubRepoUrlSchema = z
  .string()
  .trim()
  .max(300)
  .refine(
    (u) => /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/.*)?$/i.test(u),
    'Enter a full GitHub repository link starting with https://github.com/<owner>/<repo>.',
  );

const submitHostedRepoSchema = z.object({
  placeName: z.string().trim().min(2, 'Enter the city, town, or region name.').max(120),
  region: z.string().trim().max(120).optional(),
  repoUrl: githubRepoUrlSchema,
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z.string().trim().check(emailFormat('Enter a valid email address so we can notify you once hosted.')),
  notes: z.string().trim().max(2000).optional(),
});

async function notifyOperatorOfHostedRepo(sub: {
  id: string;
  placeName: string;
  region: string | null;
  repoUrl: string;
  contactName: string | null;
  contactEmail: string;
  notes: string | null;
}) {
  const adminLink = `${appUrl()}/admin/waivers`;
  console.info(
    `[host-repo] NEW SUBMISSION ${sub.id} | place="${sub.placeName}" | repo=${sub.repoUrl} | contact=${sub.contactEmail} | review=${adminLink}`,
  );
  const to = supportEmail();
  if (!smtpConfigured() || !to || !process.env.SMTP_URL || !process.env.EMAIL_FROM) return;
  try {
    const transporter = nodemailer.createTransport(process.env.SMTP_URL);
    await transporter.sendMail({
      from: process.env.EMAIL_FROM,
      to,
      replyTo: sub.contactEmail,
      subject: `[deep-fryer] GitHub doughnut hosting request: ${sub.placeName}`,
      text: [
        `A community submitted a GitHub doughnut repository for free hosting on deep-fryer.`,
        ``,
        `Place: ${sub.placeName}${sub.region ? ` (${sub.region})` : ''}`,
        `GitHub repo: ${sub.repoUrl}`,
        `Contact: ${sub.contactName ? `${sub.contactName} <${sub.contactEmail}>` : sub.contactEmail}`,
        ...(sub.notes ? [``, `Notes:`, sub.notes] : []),
        ``,
        `Review in Admin:`,
        adminLink,
      ].join('\n'),
    });
  } catch (err) {
    console.warn('[host-repo] failed to send operator email notification', err);
  }
}

/**
 * Semi-technical path: submit a forked GitHub doughnut repository (e.g. a fork
 * of jglasskatz/doughnut-santa-cruz built with any AI subscription) to be hosted
 * publicly on deep-fryer.
 */
export const submitHostedRepoRequest = action(
  async (input: z.input<typeof submitHostedRepoSchema>) => {
    const parsed = submitHostedRepoSchema.safeParse(input);
    if (!parsed.success) {
      throw new UserError(parsed.error.issues[0]?.message ?? 'Please check the GitHub submission form.');
    }
    const data = parsed.data;
    if (!hasDatabase()) {
      await notifyOperatorOfHostedRepo({
        id: 'local-preview',
        placeName: data.placeName,
        region: data.region || null,
        repoUrl: data.repoUrl,
        contactName: data.contactName || null,
        contactEmail: data.contactEmail,
        notes: data.notes || null,
      });
      return { id: 'local-preview', status: 'pending' as const };
    }

    const db = systemDb();
    const auth = await getAuth().catch(() => null);
    const row = await createHostedRepoSubmission(db, {
      requesterUserId: auth?.userId ?? null,
      placeName: data.placeName,
      region: data.region || null,
      repoUrl: data.repoUrl,
      contactName: data.contactName || null,
      contactEmail: data.contactEmail,
      notes: data.notes || null,
    });
    await notifyOperatorOfHostedRepo(row);
    revalidatePath('/admin/waivers');
    return { id: row.id, status: row.status };
  },
);

const reviewHostedRepoSchema = z.object({
  id: z.string().uuid('Invalid submission id.'),
  decision: z.enum(['approved', 'declined']),
  reviewNote: z.string().trim().max(1000).optional(),
});

/** Staff only: mark a submitted GitHub doughnut repo as hosted/approved or declined. */
export const reviewHostedRepoSubmissionAction = action(
  async (input: z.input<typeof reviewHostedRepoSchema>) => {
    const ctx = await getAuth();
    if (!ctx.isStaff) throw new UserError('Only deep-fryer staff can review hosted portrait submissions.');
    const parsed = reviewHostedRepoSchema.safeParse(input);
    if (!parsed.success) {
      throw new UserError(parsed.error.issues[0]?.message ?? 'Invalid review input.');
    }
    const updated = await reviewHostedRepoSubmission(systemDb(), {
      id: parsed.data.id,
      decision: parsed.data.decision,
      reviewedBy: ctx.userId,
      reviewNote: parsed.data.reviewNote || null,
    });
    if (!updated) throw new UserError('This submission was already reviewed or does not exist.');
    revalidatePath('/admin/waivers');
    return { id: updated.id, status: updated.status };
  },
);
