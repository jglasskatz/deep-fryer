import { NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { eq } from 'drizzle-orm';
import { billingEvents, recordCreditTopUp, recordDonation } from '@deep-fryer/db';
import { stripeConfigured } from '@/lib/env';
import { applyRun } from '@/lib/research';
import { stripe, subscriptionIdOf, syncSubscription } from '@/lib/stripe';
import { systemDb } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/billing/webhook — Stripe events (SPEC-v4 §3).
 *
 * 1. The signature is verified against the raw body; anything unsigned is 400.
 * 2. The event id is inserted into billing_events and the subscription is
 *    synced in the *same transaction*: a duplicate delivery hits the primary
 *    key and is acknowledged without effect, and a failure rolls back the
 *    ledger row so Stripe's retry processes it again. No event is applied
 *    twice and none is lost to a crash between "recorded" and "applied".
 * 3. The subscription is re-retrieved from Stripe rather than read from the
 *    payload, so out-of-order deliveries still converge on current state.
 */
export async function POST(request: Request) {
  if (!stripeConfigured()) {
    return NextResponse.json({ error: 'billing not configured' }, { status: 404 });
  }
  const signature = request.headers.get('stripe-signature');
  if (!signature) return NextResponse.json({ error: 'missing signature' }, { status: 400 });
  const raw = await request.text();

  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(raw, signature, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return NextResponse.json({ error: 'invalid signature' }, { status: 400 });
  }

  try {
    let autoLaunch: { tenantId: string; runId: string } | null = null;
    const outcome = await systemDb().transaction(async (tx) => {
      const recorded = await tx
        .insert(billingEvents)
        .values({ id: event.id, type: event.type, payload: event as unknown as Record<string, unknown> })
        .onConflictDoNothing()
        .returning({ id: billingEvents.id });
      if (recorded.length === 0) return 'duplicate';

      if (
        (event.type === 'checkout.session.completed' ||
          event.type === 'checkout.session.async_payment_succeeded') &&
        (event.data.object as Stripe.Checkout.Session).mode === 'payment'
      ) {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.payment_status !== 'paid') return 'ignored';
        const amountCents = session.amount_total ?? 0;
        const kind = session.metadata?.kind;
        if (kind === 'research_credits') {
          const orgId = session.metadata?.organization_id || session.client_reference_id || null;
          if (!orgId || amountCents <= 0) return 'ignored';
          await recordCreditTopUp(tx, {
            organizationId: orgId,
            amountCents,
            stripeSessionId: session.id,
            note: 'Research funds added via Stripe',
            createdBy: session.metadata?.requested_by || null,
          });
          await tx.update(billingEvents).set({ organizationId: orgId }).where(eq(billingEvents.id, event.id));
          if (session.metadata?.auto_launch_tenant_id && session.metadata?.auto_launch_run_id) {
            autoLaunch = {
              tenantId: session.metadata.auto_launch_tenant_id,
              runId: session.metadata.auto_launch_run_id,
            };
          }
          return 'applied';
        }
        if (kind === 'donation' && amountCents > 0) {
          await recordDonation(tx, {
            stripeSessionId: session.id,
            amountCents,
            currency: session.currency ?? 'usd',
            donorEmail: session.customer_details?.email ?? null,
            message: session.metadata?.message ?? null,
          });
          return 'applied';
        }
      }

      const subscriptionId = subscriptionIdOf(event);
      if (!subscriptionId) return 'ignored';
      const subscription = await stripe().subscriptions.retrieve(subscriptionId);
      const orgId = await syncSubscription(tx, subscription);
      if (orgId) {
        await tx.update(billingEvents).set({ organizationId: orgId }).where(eq(billingEvents.id, event.id));
      }
      return 'applied';
    });

    if (autoLaunch) {
      const target: { tenantId: string; runId: string } = autoLaunch;
      try {
        await applyRun(target.tenantId, target.runId);
      } catch (launchErr) {
        console.error(
          `[billing webhook] credits credited, but auto-launch failed for run ${target.runId}`,
          launchErr,
        );
      }
    }

    return NextResponse.json({ received: true, outcome });
  } catch (err) {
    console.error(`[billing webhook] ${event.type} ${event.id} failed`, err);
    return NextResponse.json({ error: 'processing failed' }, { status: 500 });
  }
}
