BEGIN;

CREATE OR REPLACE FUNCTION public.report_calculation_flow_status(
    p_schema_name text, p_project_id text, p_pipeline_run_id uuid, p_week_num integer
)
RETURNS TABLE (status text, data_date date)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
    -- Expose only the status and date for webhook 149 in a registered project.
    IF NOT EXISTS (
        SELECT 1
        FROM public.p6_project_mapping AS mapping
        WHERE mapping.dgt_projectid = p_project_id
          AND mapping.schema_name = p_schema_name
    ) THEN
        RAISE EXCEPTION 'The project and schema are not registered together';
    END IF;

    IF pg_catalog.to_regclass(pg_catalog.format('%I.dbp6_reporting_flow_status', p_schema_name)) IS NULL THEN
        RAISE EXCEPTION 'Reporting flow status is unavailable for this project';
    END IF;

    RETURN QUERY EXECUTE pg_catalog.format($query$
        SELECT flow.status::text, flow.data_date::date
        FROM %I.dbp6_reporting_flow_status AS flow
        WHERE flow.project_id = $1
          AND flow.pipeline_run_id = $2
          AND flow.week_num = $3
          AND pg_catalog.lower(pg_catalog.btrim(flow.flow_code)) IN ('wb149', '149')
        LIMIT 2
    $query$, p_schema_name) USING p_project_id, p_pipeline_run_id, p_week_num;
END;
$function$;

REVOKE ALL ON FUNCTION public.report_calculation_flow_status(text, text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_calculation_flow_status(text, text, uuid, integer) TO anon, authenticated;

COMMIT;
