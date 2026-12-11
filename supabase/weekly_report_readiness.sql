BEGIN;

CREATE OR REPLACE FUNCTION public.weekly_report_readiness(
    p_schema_name text, p_project_id text, p_week_num integer
)
RETURNS TABLE (report_id uuid, week_num integer, data_date date)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
    -- Read across RLS only for a registered project/schema pair. Do not return
    -- workflow log rows, execution IDs, or error messages to the browser.
    IF NOT EXISTS (
        SELECT 1
        FROM public.p6_project_mapping AS mapping
        WHERE mapping.dgt_projectid = p_project_id
          AND mapping.schema_name = p_schema_name
    ) THEN
        RETURN;
    END IF;

    IF pg_catalog.to_regclass(pg_catalog.format('%I.dbp6_reporting_flow_status', p_schema_name)) IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY EXECUTE pg_catalog.format($query$
        SELECT DISTINCT sections.report_id, sections.week_num::integer, sections.data_date::date
        FROM %1$I.dbp6_0008_weekly_report_sections AS sections
        WHERE sections.project_id = $1
          AND sections.week_num = $2
          AND sections.section_ast IS NOT NULL
          AND sections.section_ast::text NOT IN ('null', '{}', '""')
          AND EXISTS (
              SELECT 1 FROM %1$I.dbp6_reporting_flow_status AS flow
              WHERE flow.project_id = sections.project_id
                AND flow.report_id = sections.report_id
                AND pg_catalog.lower(pg_catalog.btrim(flow.flow_code)) IN ('wb155', '155')
                AND flow.status = 'completed'
          )
          AND EXISTS (
              SELECT 1 FROM %1$I.dbp6_0008_dashboard_structures AS structure
              WHERE structure.project_id = sections.project_id
                AND structure.report_id = sections.report_id
          )
          AND EXISTS (
              SELECT 1 FROM %1$I.dbp6_0008_dashboard_widgets AS widget
              WHERE widget.project_id = sections.project_id
                AND widget.report_id = sections.report_id
                AND widget.processing_status IN ('generated', 'validated', 'approved')
                AND widget.widget_ast IS NOT NULL
                AND widget.widget_ast::text NOT IN ('null', '{}', '""')
          )
    $query$, p_schema_name) USING p_project_id, p_week_num;
END;
$function$;

REVOKE ALL ON FUNCTION public.weekly_report_readiness(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.weekly_report_readiness(text, text, integer) TO anon, authenticated;

COMMIT;
