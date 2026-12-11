-- Run this in the Supabase SQL editor (or as a migration) before deploying invoke-webhook-151.
-- Creates the report job table and runs workflows 152 and 155 after widget generation.
-- React subscribes to job progress via Realtime.
-- Where dbp6_reporting_flow_status exists, workflows 151 and 152 must write
-- their terminal status with the incoming pipeline_run_id and flow codes wb151/wb152.
-- A completed 152 status is authoritative for dispatching 155 on tracked jobs.

BEGIN;

CREATE TABLE IF NOT EXISTS public.dbp6_0008_report_jobs (
  job_id        uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id    uuid        NOT NULL
                  REFERENCES public.dbp6_0008_widget_generation_requests(request_id)
                  ON DELETE CASCADE,
  schema_name   text        NOT NULL,
  project_id    text        NOT NULL,
  report_id     uuid        NOT NULL,
  status        text        NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  progress      text,
  error_message text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Existing jobs and requests from earlier frontends may have no run ID.
ALTER TABLE public.dbp6_0008_report_jobs
  ADD COLUMN IF NOT EXISTS pipeline_run_id uuid,
  ADD COLUMN IF NOT EXISTS sequence_version smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS widget_request_accepted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS active_webhook smallint,
  ADD COLUMN IF NOT EXISTS webhook_request_id bigint;

ALTER TABLE public.dbp6_0008_report_jobs ENABLE ROW LEVEL SECURITY;

-- Browser clients may read job rows to display status.
DROP POLICY IF EXISTS "Authenticated read" ON public.dbp6_0008_report_jobs;
CREATE POLICY "Authenticated read"
  ON public.dbp6_0008_report_jobs
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Anon read" ON public.dbp6_0008_report_jobs;
CREATE POLICY "Anon read"
  ON public.dbp6_0008_report_jobs
  FOR SELECT
  TO anon
  USING (true);

-- No browser writes — only the service-role key (edge functions, pg_cron SECURITY DEFINER) may write.
DROP POLICY IF EXISTS "No direct browser writes" ON public.dbp6_0008_report_jobs;
CREATE POLICY "No direct browser writes"
  ON public.dbp6_0008_report_jobs
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- Enable Realtime replication so React can subscribe to row changes.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'dbp6_0008_report_jobs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.dbp6_0008_report_jobs;
  END IF;
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
-- pg_cron checks workflow results and dispatches each follow-up once.
-- Version 1 jobs already called the independent data workflow in the browser.
-- They still reach the sections generator at the same URL, now named 155.

CREATE OR REPLACE FUNCTION public.process_pending_report_jobs()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  job           RECORD;
  expected_ids  text[];
  widget_count  int;
  layout_rid    text;
  widgets_done  bool;
  layout_done   bool;
  progress_text text;
  widgets_refreshed bool;
  tracking_schema text;
  widget_status text;
  followup_status text;
  http_status int;
  http_error text;
  request_body jsonb;
  dispatched_request_id bigint;
  webhook_152 constant text := 'https://pmc2p2c.app.n8n.cloud/webhook/a6684fd3-78e4-4cc4-957a-0f7b7bdb7bad';
  webhook_155 constant text := 'https://pmc2p2c.app.n8n.cloud/webhook/912a4eb3-39cf-4f60-8a33-426406bee45c';
BEGIN
  FOR job IN
    SELECT * FROM public.dbp6_0008_report_jobs
    WHERE status IN ('pending', 'running')
    ORDER BY created_at
    FOR UPDATE SKIP LOCKED   -- skip rows already locked by a concurrent cron invocation
  LOOP
    -- Mark as running (idempotent for rows already in 'running')
    UPDATE public.dbp6_0008_report_jobs
    SET status = 'running', updated_at = now()
    WHERE job_id = job.job_id;

    request_body := jsonb_build_object('flow_parameters', jsonb_strip_nulls(jsonb_build_object(
      'schema', job.schema_name, 'project_id', job.project_id,
      'report_id', job.report_id::text, 'pipeline_run_id', job.pipeline_run_id
    )));

    IF job.sequence_version = 2 THEN
      IF job.created_at < now() - interval '30 minutes' THEN
        UPDATE public.dbp6_0008_report_jobs
        SET status = 'failed', error_message = format('Timed out waiting for webhook %s.', coalesce(job.active_webhook, 151)),
            updated_at = now()
        WHERE job_id = job.job_id;
        CONTINUE;
      END IF;

      tracking_schema := CASE
        WHEN to_regclass(format('%I.dbp6_reporting_flow_status', job.schema_name)) IS NOT NULL THEN job.schema_name
      END;
      widget_status := NULL;
      followup_status := NULL;
      IF tracking_schema IS NOT NULL THEN
        EXECUTE format($q$
          SELECT (array_agg(status ORDER BY completed_at DESC NULLS LAST, created_at DESC)
                    FILTER (WHERE lower(btrim(flow_code)) IN ('wb151', '151')))[1],
                 (array_agg(status ORDER BY completed_at DESC NULLS LAST, created_at DESC)
                    FILTER (WHERE lower(btrim(flow_code)) IN ('wb152', '152')))[1]
          FROM %I.dbp6_reporting_flow_status
          WHERE pipeline_run_id = $1 AND project_id = $2
            AND (report_id = $3 OR report_id IS NULL)
        $q$, tracking_schema)
        INTO widget_status, followup_status USING job.pipeline_run_id, job.project_id, job.report_id;
      END IF;

      IF (job.active_webhook IS NULL AND widget_status IN ('failed', 'cancelled'))
        OR (job.active_webhook = 152 AND followup_status IN ('failed', 'cancelled')) THEN
        UPDATE public.dbp6_0008_report_jobs
        SET status = 'failed', error_message = format('Workflow %s reported %s.',
              coalesce(job.active_webhook, 151), CASE WHEN job.active_webhook = 152 THEN followup_status ELSE widget_status END),
            updated_at = now()
        WHERE job_id = job.job_id;
        CONTINUE;
      END IF;

      IF job.active_webhook = 152 AND tracking_schema IS NOT NULL THEN
        -- The dispatch response is only a transport result. Wait for n8n's
        -- terminal status for this run, even if the HTTP response failed.
        IF followup_status = 'completed' THEN
          dispatched_request_id := net.http_post(url := webhook_155, body := request_body, timeout_milliseconds := 30000);
          UPDATE public.dbp6_0008_report_jobs
          SET active_webhook = 155, webhook_request_id = dispatched_request_id,
              progress = 'Webhook 152 completed. Webhook 155 dispatched.', updated_at = now()
          WHERE job_id = job.job_id;
        ELSE
          UPDATE public.dbp6_0008_report_jobs
          SET progress = 'Waiting for webhook 152 completion in Supabase.', updated_at = now()
          WHERE job_id = job.job_id;
        END IF;
        CONTINUE;
      END IF;

      IF job.webhook_request_id IS NOT NULL THEN
        SELECT status_code, coalesce(error_msg, CASE WHEN timed_out THEN 'Request timed out' END)
        INTO http_status, http_error
        FROM net._http_response WHERE id = job.webhook_request_id;

        IF (http_error IS NOT NULL OR (http_status IS NOT NULL AND http_status NOT IN (200, 202)))
          AND (job.active_webhook = 155 OR (http_error IS NULL AND http_status <> 524) OR tracking_schema IS NULL) THEN
          UPDATE public.dbp6_0008_report_jobs
          SET status = 'failed', error_message = format('Webhook %s: %s.', job.active_webhook,
                coalesce(http_error, 'HTTP ' || http_status)), updated_at = now()
          WHERE job_id = job.job_id;
          CONTINUE;
        END IF;
        IF http_status IS NULL OR http_status NOT IN (200, 202) THEN CONTINUE; END IF;

        IF job.active_webhook = 155 THEN
          UPDATE public.dbp6_0008_report_jobs
          SET status = 'completed', progress = 'Webhook 155 accepted.', updated_at = now()
          WHERE job_id = job.job_id;
          CONTINUE;
        END IF;
      END IF;
    END IF;

    -- ── Expected widget IDs from approved structure_plan ──────────────────────
    -- structure_plan may be stored as a JSONB object or as a JSON-encoded string.
    BEGIN
      EXECUTE format(
        $q$
          SELECT ARRAY(
            SELECT w->>'widget_id'
            FROM   %I.dbp6_0008_dashboard_structures s,
                   jsonb_array_elements(
                     CASE WHEN jsonb_typeof(s.structure_plan) = 'string'
                          THEN (s.structure_plan #>> '{}')::jsonb
                          ELSE s.structure_plan
                     END -> 'pages'
                   ) AS page,
                   jsonb_array_elements(page->'widgets') AS w
            WHERE  s.report_id = $1
              AND  s.is_approved = true
            LIMIT  1000
          )
        $q$,
        job.schema_name
      ) INTO expected_ids USING job.report_id;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.dbp6_0008_report_jobs
      SET progress = 'Error reading structure_plan: ' || SQLERRM, updated_at = now()
      WHERE job_id = job.job_id;
      CONTINUE;
    END;

    IF expected_ids IS NULL OR array_length(expected_ids, 1) IS NULL THEN
      -- Approved structure not yet written — keep polling
      UPDATE public.dbp6_0008_report_jobs
      SET progress = 'Waiting for approved structure with widget plan…', updated_at = now()
      WHERE job_id = job.job_id;
      CONTINUE;
    END IF;

    -- ── Count validated widgets with non-empty widget_ast ─────────────────────
    BEGIN
      EXECUTE format(
        $q$
          SELECT COUNT(DISTINCT w.widget_id)::int,
                 coalesce(bool_or(greatest(
                   (to_jsonb(w)->>'updated_at')::timestamptz,
                   (to_jsonb(w)->>'created_at')::timestamptz
                 ) >= $3), false)
          FROM   %I.dbp6_0008_dashboard_widgets w
          WHERE  report_id = $1
            AND  widget_id = ANY($2)
            AND  processing_status = 'validated'
            AND  widget_ast IS NOT NULL
            AND  widget_ast::text NOT IN ('null', '{}', '""')
        $q$,
        job.schema_name
      ) INTO widget_count, widgets_refreshed USING job.report_id, expected_ids, job.created_at;
    EXCEPTION WHEN OTHERS THEN
      widget_count := 0;
      widgets_refreshed := false;
    END;

    widgets_done := widget_count = array_length(expected_ids, 1);
    IF job.sequence_version = 2 AND job.active_webhook IS NULL THEN
      IF NOT widgets_done OR NOT (widget_status IS NOT DISTINCT FROM 'completed'
        OR (tracking_schema IS NULL AND job.widget_request_accepted AND widgets_refreshed)) THEN
        UPDATE public.dbp6_0008_report_jobs
        SET progress = 'Waiting for webhook 151 and validated widgets.', updated_at = now()
        WHERE job_id = job.job_id;
        CONTINUE;
      END IF;

      dispatched_request_id := net.http_post(url := webhook_152, body := request_body, timeout_milliseconds := 30000);
      UPDATE public.dbp6_0008_report_jobs
      SET active_webhook = 152, webhook_request_id = dispatched_request_id,
          progress = 'Webhook 152 dispatched.', updated_at = now()
      WHERE job_id = job.job_id;
      CONTINUE;
    END IF;

    -- ── A3 layout: check dashboard_context.report_id ──────────────────────────
    -- a3_layout may be stored as a JSONB object or as a JSON-encoded string.
    BEGIN
      EXECUTE format(
        $q$
          SELECT
            CASE WHEN jsonb_typeof(a3_layout) = 'string'
                 THEN ((a3_layout #>> '{}')::jsonb)->'dashboard_context'->>'report_id'
                 ELSE a3_layout->'dashboard_context'->>'report_id'
            END
          FROM  %I.dbp6_0008_dashboard_structures
          WHERE report_id = $1
            AND is_approved = true
          LIMIT 1
        $q$,
        job.schema_name
      ) INTO layout_rid USING job.report_id;
    EXCEPTION WHEN OTHERS THEN
      layout_rid := NULL;
    END;

    layout_done  := layout_rid = job.report_id::text;

    progress_text := format(
      'Widget outputs ready: %s of %s%s',
      widget_count,
      array_length(expected_ids, 1),
      CASE WHEN layout_done THEN '; A3 layout ready.' ELSE '; waiting for A3 layout.' END
    );

    UPDATE public.dbp6_0008_report_jobs
    SET progress = progress_text, updated_at = now()
    WHERE job_id = job.job_id;

    IF widgets_done AND layout_done THEN
      dispatched_request_id := net.http_post(url := webhook_155, body := request_body, timeout_milliseconds := 30000);
      UPDATE public.dbp6_0008_report_jobs
      SET active_webhook = 155, webhook_request_id = dispatched_request_id,
          status = CASE WHEN job.sequence_version = 1 THEN 'completed' ELSE 'running' END,
          progress = 'Webhook 155 dispatched.', updated_at = now()
      WHERE job_id = job.job_id;
    END IF;

  END LOOP;
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
COMMIT;

-- Schedule the cron job.
-- Run this AFTER the function above has been created.
-- Remove an existing schedule first if re-running: SELECT cron.unschedule('poll-widget-151-jobs');
-- ─────────────────────────────────────────────────────────────────────────────

-- SELECT cron.schedule(
--   'poll-widget-151-jobs',
--   '30 seconds',
--   $$SELECT public.process_pending_report_jobs();$$
-- );
