// Supabase Edge Function: invoke-webhook-151
//
// Acts as a fire-and-forget proxy for the n8n widget generator webhook (workflow 151).
// The direct browser→n8n call times out with a Cloudflare 524 because n8n takes longer
// than Cloudflare's 100-second connection limit to respond.
//
// The function validates the request, acquires a report lock, creates a job,
// and dispatches 151 in the background. The cron job drives 152 and 155.
// Deploy: supabase functions deploy invoke-webhook-151 --project-ref <ref>

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const N8N_WEBHOOK_151_URL =
  'https://pmc2p2c.app.n8n.cloud/webhook/c89518bf-c14f-4c4a-8711-1d506c39600c'

function corsResponse(body: string | null, status: number, extra?: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: { ...CORS_HEADERS, ...extra },
  })
}

function jsonResponse(data: unknown, status: number): Response {
  return corsResponse(JSON.stringify(data), status, { 'Content-Type': 'application/json' })
}

Deno.serve(async (req: Request): Promise<Response> => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') return corsResponse('ok', 200)

  if (req.method !== 'POST')
    return corsResponse('Method not allowed', 405)

  // Parse and validate request body
  let body: { flow_parameters?: Record<string, string>; sequence_version?: number }
  try {
    body = await req.json()
  } catch {
    return corsResponse('Invalid JSON body', 400)
  }

  const p = body?.flow_parameters
  if (!p?.schema || !p?.project_id || !p?.report_id) {
    return corsResponse(
      'flow_parameters must include schema, project_id, and report_id',
      400,
    )
  }

  const sequenceVersion = body.sequence_version ?? 1
  if (sequenceVersion !== 1 && sequenceVersion !== 2)
    return corsResponse('Unsupported report sequence version', 400)

  const pipelineRunId = p.pipeline_run_id
  if (sequenceVersion === 2 && !pipelineRunId)
    return corsResponse('flow_parameters.pipeline_run_id is required', 400)
  if (pipelineRunId !== undefined && (
    typeof pipelineRunId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pipelineRunId)
  )) {
    return corsResponse('flow_parameters.pipeline_run_id must be a UUID', 400)
  }

  // Service-role client — required to bypass RLS on the lock table
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )

  // Atomically acquire the in-flight lock.
  // The UNIQUE constraint on (schema_name, project_id, report_id) causes this INSERT to fail
  // with Postgres error code 23505 if another dispatch is already in progress.
  const { data: lockRow, error: lockErr } = await supabase
    .from('dbp6_0008_widget_generation_requests')
    .insert({ schema_name: p.schema, project_id: p.project_id, report_id: p.report_id })
    .select('request_id')
    .single()

  if (lockErr) {
    const isConflict = lockErr.code === '23505'
    return jsonResponse(
      { error: isConflict
        ? 'A widget generation is already in progress for this report.'
        : lockErr.message },
      isConflict ? 409 : 500,
    )
  }

  const requestId: string = (lockRow as { request_id: string }).request_id

  // Insert a job row for pg_cron to pick up and drive to completion.
  const { data: jobRow, error: jobErr } = await supabase
    .from('dbp6_0008_report_jobs')
    .insert({
      request_id: requestId,
      schema_name: p.schema,
      project_id: p.project_id,
      report_id: p.report_id,
      pipeline_run_id: pipelineRunId,
      ...(sequenceVersion === 2 ? { sequence_version: sequenceVersion } : {}),
    })
    .select('job_id')
    .single()

  if (jobErr) {
    // Clean up the lock row to avoid a stranded lock with no corresponding job.
    await supabase.from('dbp6_0008_widget_generation_requests').delete().eq('request_id', requestId)
    return jsonResponse({ error: jobErr.message }, 500)
  }

  const jobId: string = (jobRow as { job_id: string }).job_id

  // Dispatch to n8n in the background.
  // fetch() does not throw for HTTP-level errors (e.g. 500, 524) — always check res.status.
  // A timeout can leave 151 running. Cron can still verify the workflow's run status.
  const bg: Promise<void> = fetch(N8N_WEBHOOK_151_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flow_parameters: p }),
  }).then(async (res) => {
    if (res.status !== 200 && res.status !== 202)
      console.error('[invoke-webhook-151] n8n returned unexpected status', res.status)
    if (sequenceVersion !== 2) return
    if (res.status === 200 || res.status === 202) {
      const { error } = await supabase.from('dbp6_0008_report_jobs')
        .update({ widget_request_accepted: true }).eq('job_id', jobId)
      if (error) console.error('[invoke-webhook-151] could not record acceptance', error.message)
    } else if (res.status >= 400 && res.status < 500 && res.status !== 408) {
      const { error } = await supabase.from('dbp6_0008_report_jobs')
        .update({ status: 'failed', error_message: `Webhook 151 returned HTTP ${res.status}.` }).eq('job_id', jobId)
      if (error) console.error('[invoke-webhook-151] could not record failure', error.message)
    }
  }).catch((err) => {
    // Network / Cloudflare error — n8n may still be running; do not release the lock.
    console.error('[invoke-webhook-151] dispatch to n8n failed', err)
  })

  // Keep the edge function isolate alive until the background fetch settles.
  // Note: EdgeRuntime.waitUntil has an execution-time limit (~150 s on Supabase Edge).
  // The existing lock remains in place if the request outcome is uncertain.
  // @ts-ignore — EdgeRuntime is injected by the Supabase edge runtime
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(bg)

  return jsonResponse({ request_id: requestId, job_id: jobId, sequence_version: sequenceVersion }, 202)
})
