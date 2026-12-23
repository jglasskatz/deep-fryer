-- A staff action is operational work, separate from public dimension data.
CREATE TABLE public.city_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  dimension_slug text NOT NULL,
  indicator text NOT NULL,
  title text NOT NULL,
  department text NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL,
  notes text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  CONSTRAINT city_actions_dimension_fk FOREIGN KEY (tenant_id, dimension_slug)
    REFERENCES public.dimensions (tenant_id, slug) ON DELETE CASCADE,
  CONSTRAINT city_actions_status CHECK (status IN ('planned', 'in_progress', 'done')),
  CONSTRAINT city_actions_version CHECK (version >= 1),
  CONSTRAINT city_actions_due CHECK (due_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  CONSTRAINT city_actions_text CHECK (
    length(btrim(indicator)) > 0 AND length(indicator) <= 500 AND
    length(btrim(title)) > 0 AND length(title) <= 200 AND
    length(btrim(department)) > 0 AND length(department) <= 120 AND
    length(notes) <= 2000
  )
);
--> statement-breakpoint
CREATE INDEX city_actions_tenant_due_idx ON public.city_actions (tenant_id, due_date, id);
--> statement-breakpoint
ALTER TABLE public.city_actions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.city_actions FROM deep_fryer_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (title, department, due_date, status, notes, version)
  ON public.city_actions TO deep_fryer_app;
--> statement-breakpoint
CREATE POLICY city_actions_member_read ON public.city_actions FOR SELECT TO deep_fryer_app
  USING (public.is_member(tenant_id));
--> statement-breakpoint
CREATE POLICY city_actions_editor_insert ON public.city_actions FOR INSERT TO deep_fryer_app
  WITH CHECK (public.is_editor(tenant_id) AND version = 1);
--> statement-breakpoint
CREATE POLICY city_actions_editor_update ON public.city_actions FOR UPDATE TO deep_fryer_app
  USING (public.is_editor(tenant_id)) WITH CHECK (public.is_editor(tenant_id));
--> statement-breakpoint
-- Check the current publication when opening a task. Later publication changes
-- must not prevent staff from closing it or silently repoint it elsewhere.
CREATE FUNCTION public.guard_city_action() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.tenants WHERE id = NEW.tenant_id AND archived_at IS NULL) THEN
    RAISE EXCEPTION 'Select an active portrait' USING ERRCODE = '23514', CONSTRAINT = 'city_actions_evidence';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.tenant_id, NEW.dimension_slug, NEW.indicator)
      IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.dimension_slug, OLD.indicator)
      OR NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Invalid city action revision' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT EXISTS (
    SELECT FROM public.dimensions d
    JOIN public.dimension_versions v ON v.id = d.published_version_id AND v.dimension_id = d.id
    WHERE d.tenant_id = NEW.tenant_id AND d.slug = NEW.dimension_slug AND d.archived_at IS NULL
      AND v.status = 'published' AND v.published_at IS NOT NULL
      AND (
        EXISTS (
          SELECT FROM jsonb_array_elements(v.data->'indicators') AS item
          WHERE coalesce(nullif(item->>'key', ''), item->>'name') = NEW.indicator
        )
        OR v.data->'gaps' @> jsonb_build_array(jsonb_build_object('indicator', NEW.indicator))
      )
    FOR SHARE OF d
  ) THEN
    RAISE EXCEPTION 'Select published local evidence' USING ERRCODE = '23514', CONSTRAINT = 'city_actions_evidence';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER city_actions_revision BEFORE INSERT OR UPDATE ON public.city_actions
  FOR EACH ROW EXECUTE FUNCTION public.guard_city_action();
