import { test, expect } from '@playwright/test'
import { REPORT_WEBHOOKS, runReportSync, type CalculationFlowStatus } from '../src/lib/reportSync'
import { readAppLocation } from '../src/lib/appNavigation'

// ── Shared test data ──────────────────────────────────────────────────────────

const completed: CalculationFlowStatus = { status: 'completed', data_date: '2026-09-27' }

// Edge function URL used instead of direct n8n call for webhook 151
const EDGE_FN_URL = 'https://example.supabase.co/functions/v1/invoke-webhook-151'

// ── Fixture factory ───────────────────────────────────────────────────────────

function fixture(status = 202) {
  const calls: { url: URL; init?: RequestInit }[] = []
  const statuses: string[] = []
  const controller = new AbortController()
  const statusRunIds: string[] = []
  const reportDates: string[] = []
  let jobIdReceived: string | undefined
  return {
    calls, statuses, controller, statusRunIds, reportDates,
    get jobIdReceived() { return jobIdReceived },
    options: {
      schema: 'other_project', projectId: 'P2', signal: controller.signal, waitMs: 0,
      baselineStep: async (_run: string, action: 'claim' | 'accept') => action === 'claim' ? 'dispatch' : 'accepted',
      readCalculationFlowStatus: async (pipelineRunId: string): Promise<CalculationFlowStatus | null> => {
        statusRunIds.push(pipelineRunId)
        return completed
      },
      readReportId: async (dataDate: string) => {
        reportDates.push(dataDate)
        return 'r54'
      },
      onStep: (id: string, state: string) => { statuses.push(`${id}:${state}`) },
      onJobCreated: (jobId: string) => { jobIdReceived = jobId },
      edgeFunctionUrl: EDGE_FN_URL,
      // fetchRequest returns JSON body for the edge function call (which needs request_id + job_id),
      // and plain text for all other webhook calls.
      fetchRequest: (async (url, init) => {
        calls.push({ url: new URL(String(url)), init })
        const isEdgeFn = String(url) === EDGE_FN_URL
        const body = isEdgeFn ? JSON.stringify({ request_id: 'req-1', job_id: 'job-1', sequence_version: 2 }) : 'result'
        return new Response(body, { status })
      }) as typeof fetch,
    },
  }
}

// ── Existing tests (maintained) ───────────────────────────────────────────────

test('restores the project, tab and schema from a section deep link', () => {
  expect(readAppLocation(new URL('https://example.com/?view=app&project=uuid&schema=other&tab=weekly_report&report=r54#section-SEC-012'), ['dashboard', 'weekly_report'])).toEqual({ view: 'app', activeTab: 'weekly_report', selectedProjectId: 'uuid', selectedSchemaName: 'other' })
  expect(readAppLocation(new URL('https://example.com/'), ['dashboard']).view).toBe('home')
})

test('shares one run UUID across the browser steps and the 151 handoff and generates a new UUID on rerun', async () => {
  const f = fixture()
  expect(await runReportSync(f.options)).toEqual({ reportId: 'r54', jobId: 'job-1' })
  // Webhook 151 goes to the edge function URL, not the n8n URL.
  // Webhooks 152 and 155 are dispatched by pg_cron.
  expect(REPORT_WEBHOOKS.map(step => step.id)).toEqual(['149', '149B', '149C', '149D', '149E', '149F', '149G', '150', '151', '152', '155'])
  expect(REPORT_WEBHOOKS.slice(2, 6).map(step => new URL(step.url).pathname)).toEqual([
    '/webhook/64b29224-09a8-43b5-ab10-c490b06b6787',
    '/webhook/2b4dc1f2-eef6-4396-896b-bc8ba9f5c8a3',
    '/webhook/8013757f-a584-497f-818f-64126372fedb',
    '/webhook/8cc06284-8eae-4176-afc9-72a9dd7077bd',
  ])
  expect(f.calls.map(call => call.url.toString())).toEqual([
    ...REPORT_WEBHOOKS.slice(0, 8).map(step => step.url),
    EDGE_FN_URL,
  ])
  const pipelineRunId = JSON.parse(String(f.calls[0].init?.body)).flow_parameters.pipeline_run_id
  expect(pipelineRunId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  expect(f.statusRunIds).toEqual([pipelineRunId])
  expect(f.reportDates).toEqual(['2026-09-27'])
  for (const [index, call] of f.calls.entries()) {
    expect(call.init?.method).toBe('POST')
    expect(call.url.search).toBe('')
    expect(JSON.parse(String(call.init?.body))).toEqual({ flow_parameters: {
      schema: 'other_project', project_id: 'P2', pipeline_run_id: pipelineRunId, ...(index ? { report_id: 'r54' } : {}),
    }, ...(index === 8 ? { sequence_version: 2 } : {}) })
  }
  for (const call of f.calls.slice(0, 8)) {
    expect((call.init?.headers as Record<string, string>)?.['Authorization']).toBeUndefined()
  }

  const rerun = fixture()
  await runReportSync(rerun.options)
  const rerunId = JSON.parse(String(rerun.calls[0].init?.body)).flow_parameters.pipeline_run_id
  expect(rerunId).not.toBe(pipelineRunId)
  expect(rerun.statusRunIds).toEqual([rerunId])
})

for (const status of [204, 400, 500]) test(`stops at a non-202 response (${status})`, async () => {
  const f = fixture(status)
  if (status === 204) f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    return new Response(null, { status })
  }) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow('expected 200 or 202')
  expect(f.calls).toHaveLength(1)
  expect(f.statuses.at(-1)).toBe('149:error')
})

test('does not start a later workflow before the earlier request has resolved', async () => {
  const f = fixture()
  let release!: (response: Response) => void
  f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    if (f.calls.length === 1) return new Promise<Response>(resolve => { release = resolve })
    const isEdgeFn = String(url) === EDGE_FN_URL
    return new Response(isEdgeFn ? JSON.stringify({ request_id: 'req-1', job_id: 'job-1', sequence_version: 2 }) : '', { status: 202 })
  }) as typeof fetch
  const run = runReportSync(f.options)
  await expect.poll(() => f.calls.length).toBe(1)
  expect(f.statuses).not.toContain('149B:loading')
  expect(f.statusRunIds).toHaveLength(0)
  release(new Response('', { status: 202 }))
  await run
  expect(f.calls).toHaveLength(9)   // 152 and 155 are server-side
})

test('ignores an older completed run and waits for the current run', async () => {
  const f = fixture()
  const olderPipelineRunId = crypto.randomUUID()
  const flowByRunId = new Map([[olderPipelineRunId, completed]])
  f.options.readCalculationFlowStatus = async (pipelineRunId) => flowByRunId.get(pipelineRunId) ?? null
  await expect(runReportSync(f.options)).rejects.toThrow('no completion status for this run and reporting week')
  expect(f.calls).toHaveLength(1)
  expect(f.reportDates).toHaveLength(0)
})

for (const status of ['failed', 'cancelled'] as const) {
  test(`stops at webhook 149 when the flow status is ${status}`, async () => {
    const f = fixture()
    f.options.readCalculationFlowStatus = async () => ({ status, data_date: null })
    await expect(runReportSync(f.options)).rejects.toThrow(`Webhook 149 (Calculations) ${status}`)
    expect(f.calls).toHaveLength(1)
    expect(f.reportDates).toHaveLength(0)
  })
}

test('stops before the report lookup when completion has no data date', async () => {
  const f = fixture()
  f.options.readCalculationFlowStatus = async () => ({ status: 'completed', data_date: null })
  await expect(runReportSync(f.options)).rejects.toThrow('completed without a data date')
  expect(f.calls).toHaveLength(1)
  expect(f.reportDates).toHaveLength(0)
})

test('stops at the failing later webhook and surfaces its identity', async () => {
  const f = fixture()
  f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    return new Response('workflow failed', { status: String(url) === EDGE_FN_URL ? 503 : 202 })
  }) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow('151 (Widget generator)')
  expect(f.calls).toHaveLength(9)
  expect(f.statuses.at(-1)).toBe('151:error')
})

test('honours cancellation and metadata errors before calling later workflows', async () => {
  const f = fixture()
  f.options.readCalculationFlowStatus = async () => { f.controller.abort(); return completed }
  await expect(runReportSync(f.options)).rejects.toThrow()
  expect(f.calls).toHaveLength(1)
  expect(f.reportDates).toHaveLength(0)
  const failed = fixture()
  failed.options.readCalculationFlowStatus = async () => { throw new Error('permission denied') }
  await expect(runReportSync(failed.options)).rejects.toThrow('permission denied')
  expect(failed.calls).toHaveLength(1)
})

// ── Webhook 151 edge-function path ────────────────────────────────────────────

test('webhook 151 is sent to the edge function URL, not the n8n webhook URL', async () => {
  const f = fixture()
  await runReportSync(f.options)
  expect(f.calls[8].url.toString()).toBe(EDGE_FN_URL)
  expect(f.calls[8].url.toString()).not.toBe(REPORT_WEBHOOKS[8].url)
})

test('throws if edge function does not return a request_id', async () => {
  const f = fixture()
  f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    if (String(url) === EDGE_FN_URL) return new Response('accepted', { status: 202 })
    return new Response('result', { status: 202 })
  }) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow('did not return a request_id')
})

test('throws if edge function does not return a job_id', async () => {
  const f = fixture()
  f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    // Returns request_id but no job_id
    if (String(url) === EDGE_FN_URL) return new Response(JSON.stringify({ request_id: 'req-1' }), { status: 202 })
    return new Response('result', { status: 202 })
  }) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow('did not return a job_id')
})

test('onJobCreated is called with the job_id from the edge function response', async () => {
  const f = fixture()
  expect(f.jobIdReceived).toBeUndefined()
  await runReportSync(f.options)
  expect(f.jobIdReceived).toBe('job-1')
})

test('step 151 is marked accepted immediately after the edge function responds — no waiting', async () => {
  const f = fixture()
  await runReportSync(f.options)
  // 151 must be accepted; there must be no 'waiting' state for 151 (polling loop is gone)
  expect(f.statuses).toContain('151:accepted')
  expect(f.statuses).not.toContain('151:waiting')
})

test('152 and 155 remain server-side after the versioned 151 handoff', async () => {
  const f = fixture()
  await runReportSync(f.options)
  expect(f.calls).toHaveLength(9)
  const urls = f.calls.map(call => call.url.toString())
  for (const webhook of REPORT_WEBHOOKS.slice(9)) expect(urls).not.toContain(webhook.url)
})

test('rejects a response from an older edge deployment', async () => {
  const f = fixture()
  f.options.fetchRequest = (async url => new Response(String(url) === EDGE_FN_URL
    ? JSON.stringify({ request_id: 'req-1', job_id: 'job-1' }) : '', { status: 202 })) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow('does not support this report sequence')
})

test('an accepted baseline skips 149G and continues to 150', async () => {
  const f = fixture()
  await runReportSync({ ...f.options, baselineStep: async () => 'skipped' })
  expect(f.statuses).toContain('149G:skipped')
  expect(f.statuses).toContain('150:accepted')
  expect(f.calls.map(call => call.url.toString())).not.toContain(REPORT_WEBHOOKS[6].url)
})
