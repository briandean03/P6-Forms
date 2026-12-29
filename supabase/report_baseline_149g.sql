BEGIN;

-- Increment this project-level revision when a replacement baseline is approved.
ALTER TABLE public.p6_project_mapping
  ADD COLUMN IF NOT EXISTS report_baseline_revision integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.report_baseline_149g_runs (
  schema_name text NOT NULL,
  project_id text NOT NULL,
  baseline_revision integer NOT NULL,
  pipeline_run_id uuid NOT NULL,
  accepted_at timestamptz,
  PRIMARY KEY (schema_name, project_id, baseline_revision)
);
ALTER TABLE public.report_baseline_149g_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.report_baseline_149g_runs FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.report_baseline_149g_step(
  p_schema_name text, p_project_id text, p_pipeline_run_id uuid, p_action text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  revision integer;
  valid_run boolean;
BEGIN
  SELECT report_baseline_revision INTO STRICT revision FROM public.p6_project_mapping
  WHERE schema_name = p_schema_name AND dgt_projectid = p_project_id FOR SHARE;

  EXECUTE format('SELECT EXISTS (SELECT FROM %I.dbp6_reporting_flow_status
    WHERE project_id = $1 AND pipeline_run_id = $2 AND lower(trim(flow_code)) IN (''149'', ''wb149'')
    AND status = ''completed'')', p_schema_name) INTO valid_run USING p_project_id, p_pipeline_run_id;
  IF NOT valid_run THEN RAISE EXCEPTION 'No completed calculations for this project and run'; END IF;

  IF p_action = 'claim' THEN
    INSERT INTO public.report_baseline_149g_runs VALUES
      (p_schema_name, p_project_id, revision, p_pipeline_run_id, NULL)
      ON CONFLICT DO NOTHING;
    IF FOUND THEN RETURN 'dispatch'; END IF;
    IF EXISTS (SELECT FROM public.report_baseline_149g_runs
      WHERE schema_name = p_schema_name AND project_id = p_project_id
      AND baseline_revision = revision AND accepted_at IS NOT NULL)
    THEN RETURN 'skipped'; END IF;
    RAISE EXCEPTION '149G already claimed for this baseline. Check its n8n execution before retrying.';
  ELSIF p_action = 'accept' THEN
    UPDATE public.report_baseline_149g_runs SET accepted_at = coalesce(accepted_at, now())
      WHERE schema_name = p_schema_name AND project_id = p_project_id
      AND pipeline_run_id = p_pipeline_run_id AND baseline_revision = revision;
    IF FOUND THEN RETURN 'accepted'; END IF;
  END IF;
  RAISE EXCEPTION 'Invalid 149G action or claim';
END;
$$;
REVOKE ALL ON FUNCTION public.report_baseline_149g_step(text,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_baseline_149g_step(text,text,uuid,text) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- On an approved baseline change, increment once using the known old revision:
-- UPDATE public.p6_project_mapping SET report_baseline_revision = 2
-- WHERE schema_name = 'atgc' AND dgt_projectid = 'PRJ-ATGC-01' AND report_baseline_revision = 1;
--
-- If dispatch was interrupted, find the claim with accepted_at IS NULL.
-- Check its pipeline_run_id in n8n. If accepted, set accepted_at = now() on
-- that exact claim. If confirmed never executed, delete that exact claim
-- to permit dispatch on the next report run.
