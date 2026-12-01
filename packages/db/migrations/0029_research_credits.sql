-- Usage-based public-good research credits (`token_cost * (1 + markup)`) and voluntary donations.
ALTER TYPE "public"."research_funding" ADD VALUE IF NOT EXISTS 'credits';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "organization_credit_ledger" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id") ON DELETE cascade,
  "kind" text NOT NULL,
  "amount_cents" integer NOT NULL,
  "raw_cost_usd" real,
  "markup_rate" real,
  "research_run_id" uuid REFERENCES "public"."research_runs"("id") ON DELETE set null,
  "policy_analysis_id" uuid REFERENCES "public"."policy_analyses"("id") ON DELETE set null,
  "stripe_session_id" text,
  "note" text,
  "created_by" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "org_credit_ledger_kind_check" CHECK ("kind" IN ('topup', 'research_debit', 'policy_debit', 'refund', 'staff_grant'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_credit_ledger_org_created_idx"
  ON "organization_credit_ledger" ("organization_id", "created_at" DESC);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "org_credit_ledger_stripe_session_uniq"
  ON "organization_credit_ledger" ("stripe_session_id")
  WHERE "stripe_session_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "org_credit_ledger_research_run_uniq"
  ON "organization_credit_ledger" ("organization_id", "research_run_id")
  WHERE "kind" = 'research_debit' AND "research_run_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "org_credit_ledger_policy_analysis_uniq"
  ON "organization_credit_ledger" ("organization_id", "policy_analysis_id")
  WHERE "kind" = 'policy_debit' AND "policy_analysis_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "donations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "stripe_session_id" text NOT NULL UNIQUE,
  "amount_cents" integer NOT NULL,
  "currency" text DEFAULT 'usd' NOT NULL,
  "donor_email" text,
  "message" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "donations_amount_positive" CHECK ("amount_cents" > 0)
);--> statement-breakpoint
ALTER TABLE "organization_credit_ledger" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "donations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Only organization owners/billing contacts can read their own credit ledger under deep_fryer_app;
-- all writes happen in system context (webhook, worker, or staff server action).
GRANT SELECT ON "organization_credit_ledger" TO deep_fryer_app;--> statement-breakpoint
CREATE POLICY "org_credit_ledger_org_read" ON "organization_credit_ledger"
  FOR SELECT TO deep_fryer_app
  USING (
    EXISTS (
      SELECT 1 FROM "organization_members" om
      WHERE om.organization_id = "organization_credit_ledger".organization_id
        AND om.user_id = nullif(current_setting('app.user_id', true), '')::uuid
    )
  );--> statement-breakpoint
-- Waiver & sliding-scale requests for free/subsidized public-good research runs.
CREATE TABLE IF NOT EXISTS "research_waiver_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid REFERENCES "public"."organizations"("id") ON DELETE set null,
  "tenant_id" uuid REFERENCES "public"."tenants"("id") ON DELETE set null,
  "requester_user_id" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "place_name" text NOT NULL,
  "region" text,
  "contact_name" text,
  "contact_email" text NOT NULL,
  "waiver_kind" text NOT NULL,
  "proposed_contribution_cents" integer DEFAULT 0 NOT NULL,
  "reason" text NOT NULL,
  "dimension_mode" text DEFAULT 'standard' NOT NULL,
  "selected_dimensions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "model_option_id" text NOT NULL,
  "carbon_free" boolean DEFAULT true NOT NULL,
  "estimated_cost_cents" integer DEFAULT 0 NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "reviewed_by" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "review_note" text,
  "granted_credits_cents" integer,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "research_waiver_kind_check" CHECK ("waiver_kind" IN ('free', 'sliding_scale')),
  CONSTRAINT "research_waiver_dim_mode_check" CHECK ("dimension_mode" IN ('standard', 'custom')),
  CONSTRAINT "research_waiver_status_check" CHECK ("status" IN ('pending', 'approved', 'declined'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "research_waiver_status_created_idx"
  ON "research_waiver_requests" ("status", "created_at" DESC);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deployment_settings" (
  "key" text PRIMARY KEY NOT NULL,
  "value" jsonb NOT NULL,
  "updated_by" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "research_waiver_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deployment_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT ON "research_waiver_requests" TO deep_fryer_app;--> statement-breakpoint
CREATE POLICY "research_waiver_requester_read" ON "research_waiver_requests"
  FOR SELECT TO deep_fryer_app
  USING (
    requester_user_id = nullif(current_setting('app.user_id', true), '')::uuid
  );--> statement-breakpoint
-- Community GitHub repository submissions for hosting on deep-fryer (semi-technical fork path).
CREATE TABLE IF NOT EXISTS "portrait_host_submissions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "requester_user_id" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "place_name" text NOT NULL,
  "region" text,
  "repo_url" text NOT NULL,
  "contact_name" text,
  "contact_email" text NOT NULL,
  "notes" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "reviewed_by" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "review_note" text,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "portrait_host_sub_status_check" CHECK ("status" IN ('pending', 'approved', 'declined')),
  CONSTRAINT "portrait_host_sub_github_url" CHECK ("repo_url" LIKE 'https://github.com/%')
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "portrait_host_sub_status_created_idx"
  ON "portrait_host_submissions" ("status", "created_at" DESC);--> statement-breakpoint
ALTER TABLE "portrait_host_submissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT ON "portrait_host_submissions" TO deep_fryer_app;--> statement-breakpoint
CREATE POLICY "portrait_host_sub_requester_read" ON "portrait_host_submissions"
  FOR SELECT TO deep_fryer_app
  USING (
    requester_user_id = nullif(current_setting('app.user_id', true), '')::uuid
  );
