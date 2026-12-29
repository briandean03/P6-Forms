export const REPORT_WEBHOOKS = [
  { id: '149',  label: 'Calculations',             url: 'https://pmc2p2c.app.n8n.cloud/webhook/5de723d8-6d7e-4439-aa88-2a13a1a45500' },
  { id: '149B', label: 'Engineering',            url: 'https://pmc2p2c.app.n8n.cloud/webhook/0c581589-f98f-45c0-be57-a219f360731f' },
  { id: '149C', label: 'QA/QC',            url: 'https://pmc2p2c.app.n8n.cloud/webhook/64b29224-09a8-43b5-ab10-c490b06b6787' },
  { id: '149D', label: 'Resources',            url: 'https://pmc2p2c.app.n8n.cloud/webhook/2b4dc1f2-eef6-4396-896b-bc8ba9f5c8a3' },
  { id: '149E', label: 'Schedule Analysis',            url: 'https://pmc2p2c.app.n8n.cloud/webhook/8013757f-a584-497f-818f-64126372fedb' },
  { id: '149F', label: 'Authority Approval',            url: 'https://pmc2p2c.app.n8n.cloud/webhook/8cc06284-8eae-4176-afc9-72a9dd7077bd' },
  { id: '149G', label: 'Project baseline', url: 'https://pmc2p2c.app.n8n.cloud/webhook/01dfd3ab-120a-4d59-8321-9defe90104d5' },
  { id: '150',  label: 'Independent data sources', url: 'https://pmc2p2c.app.n8n.cloud/webhook/d5182053-5237-4c1a-acb2-3719de3b9d59' },
  { id: '151',  label: 'Widget generator',          url: 'https://pmc2p2c.app.n8n.cloud/webhook/c89518bf-c14f-4c4a-8711-1d506c39600c' },
  { id: '152',  label: 'Post-widget processing',   url: 'https://pmc2p2c.app.n8n.cloud/webhook/a6684fd3-78e4-4cc4-957a-0f7b7bdb7bad' },
  { id: '155',  label: 'WR sections generator',     url: 'https://pmc2p2c.app.n8n.cloud/webhook/912a4eb3-39cf-4f60-8a33-426406bee45c' },
] as const

export type CalculationFlowStatus = {
  status: 'completed' | 'failed' | 'cancelled'
  data_date: string | null
}

type StepStatus = 'skipped' | 'loading' | 'accepted' | 'waiting' | 'error'

// Safely decodes a JSON column that may arrive as a plain object, a JSON string,
// or a double-encoded JSON string from Supabase.
export function parseJsonField(raw: unknown): unknown {
  if (raw == null || (typeof raw === 'object' && !Array.isArray(raw))) return raw
  if (typeof raw === 'string') {
    try {
      const once = JSON.parse(raw)
      return typeof once === 'string' ? JSON.parse(once) : once
    } catch { return null }
  }
  return null
}

export async function runReportSync(options: {
  schema: string
  projectId: string
  signal: AbortSignal
  baselineStep: (pipelineRunId: string, action: 'claim' | 'accept') => Promise<string>
  readCalculationFlowStatus: (pipelineRunId: string) => Promise<CalculationFlowStatus | null>
  readReportId: (dataDate: string) => Promise<string>
  onStep: (id: string, status: StepStatus) => void
  // Called with the job_id returned by the edge function so the caller can
  // subscribe to Realtime updates on dbp6_0008_report_jobs.
  onJobCreated?: (jobId: string) => void
  // Testability overrides
  fetchRequest?: typeof fetch
  edgeFunctionUrl?: string
  waitMs?: number  // poll interval for webhook 149; defaults to 3000
}): Promise<{ reportId: string; jobId: string }> {
  const { schema, projectId, signal, readCalculationFlowStatus, readReportId, onStep } = options
  if (!schema || schema === 'public' || !projectId)
    throw new Error('Select a project with its own schema before generating reports.')

  const pipelineRunId = crypto.randomUUID()
  const request = options.fetchRequest ?? fetch
  const edgeFunctionUrl =
    options.edgeFunctionUrl ??
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/invoke-webhook-151`

  let step: typeof REPORT_WEBHOOKS[number] = REPORT_WEBHOOKS[0]
  let reportId: string | undefined
  let jobId: string | undefined

  try {
    for (step of REPORT_WEBHOOKS) {
      signal.throwIfAborted()
      onStep(step.id, 'loading')

      // n8n reads these fields from $json.body.flow_parameters.
      const parameters: Record<string, string> = { schema, project_id: projectId, pipeline_run_id: pipelineRunId }
      if (step.id !== '149') {
        if (!reportId) throw new Error('No calculation report ID is available.')
        parameters.report_id = reportId
      }

      // Webhook 151 is routed to the Supabase Edge Function proxy to avoid
      // the Cloudflare 524 timeout that occurs when calling n8n directly.
      const targetUrl = step.id === '151' ? edgeFunctionUrl : step.url

      // The edge function requires an Authorization header (Supabase anon key).
      // Steps before 151 go directly to n8n.
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (step.id === '151') {
        const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY
        if (anonKey) headers['Authorization'] = `Bearer ${anonKey}`
      }

      if (step.id === '149G') {
        const claim = await options.baselineStep(pipelineRunId, 'claim')
        if (claim === 'skipped') {
          onStep(step.id, 'skipped')
          continue
        }
        if (claim !== 'dispatch') throw new Error('Unexpected baseline claim response.')
      }

      const response = await request(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ flow_parameters: parameters, ...(step.id === '151' ? { sequence_version: 2 } : {}) }),
        signal,
      })
      if (response.status !== 200 && response.status !== 202) {
        const body = (await response.text()).slice(0, 4000)
        console.error(`[report sync] Webhook ${step.id} rejected`, { status: response.status, response: body })
        throw new Error(`Webhook ${step.id} (${step.label}) returned HTTP ${response.status}; expected 200 or 202.`)
      }

      if (step.id === '149G') await options.baselineStep(pipelineRunId, 'accept')

      // Wait for the calculation workflow to finish this pipeline run.
      if (step.id === '149') {
        onStep(step.id, 'waiting')
        for (let attempt = 0; attempt < 40; attempt++) {
          signal.throwIfAborted()
          const flow = await readCalculationFlowStatus(pipelineRunId)
          signal.throwIfAborted()
          if (flow?.status === 'failed' || flow?.status === 'cancelled') {
            throw new Error(`Webhook 149 (Calculations) ${flow.status} for this report run.`)
          }
          if (flow?.status === 'completed') {
            if (!flow.data_date) throw new Error('Webhook 149 completed without a data date for this report run.')
            reportId = await readReportId(flow.data_date)
            signal.throwIfAborted()
            break
          }
          await new Promise<void>(resolve => setTimeout(resolve, options.waitMs ?? 3000))
        }
        if (!reportId) throw new Error('Webhook 149 was accepted, but no completion status for this run and reporting week was found within two minutes.')
      }

      // ── Webhook 151: hand off to server-side orchestration ────────────────────────
      // The edge function inserts a lock row and a job row, dispatches n8n in the
      // background. pg_cron handles the remaining steps after 151.
      if (step.id === '151') {
        let requestId151: string | undefined
        let jobId151: string | undefined
        let sequenceVersion: number | undefined
        try {
          const responseBody = await response.json() as { request_id?: string; job_id?: string; sequence_version?: number }
          requestId151 = responseBody.request_id
          jobId151 = responseBody.job_id
          sequenceVersion = responseBody.sequence_version
        } catch { /* non-JSON 202 response */ }
        if (!requestId151)
          throw new Error('Edge function (invoke-webhook-151) did not return a request_id in the response body.')
        if (!jobId151)
          throw new Error('Edge function (invoke-webhook-151) did not return a job_id in the response body.')

        if (sequenceVersion !== 2)
          throw new Error('The deployed invoke-webhook-151 function does not support this report sequence.')

        jobId = jobId151
        options.onJobCreated?.(jobId151)
        // The server dispatches 152 and 155 after the handoff.
        onStep(step.id, 'accepted')
        break
      }

      onStep(step.id, 'accepted')
    }
    return { reportId: reportId!, jobId: jobId! }
  } catch (error) {
    if (!signal.aborted) {
      onStep(step.id, 'error')
      console.error(`[report sync] Stopped at webhook ${step.id} (${step.label})`, error)
    }
    throw error
  }
}
