import { test, expect } from '@playwright/test'
import { REPORT_WEBHOOKS, runReportSync, type SyncReport } from '../src/lib/reportSync'
import { readAppLocation } from '../src/lib/appNavigation'

// ── Shared test data ──────────────────────────────────────────────────────────

const existingReportId = '38db5440-dfdb-4369-8654-3e6dd31359d0'
const returnedReportId = '618e9f2c-3837-4845-a847-3c57d9c05f54'
const newReportIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const calculationsUrl: string = REPORT_WEBHOOKS[0].url
const calculationsResponse = JSON.stringify({ report_id: existingReportId })

// Edge function URL used instead of direct n8n call for webhook 151
const EDGE_FN_URL = 'https://example.supabase.co/functions/v1/invoke-webhook-151'

// ── Fixture factory ───────────────────────────────────────────────────────────

function fixture(status = 202) {
  const calls: { url: URL; init?: RequestInit }[] = []
  const statuses: string[] = []
  const controller = new AbortController()
  let jobIdReceived: string | undefined
  return {
    calls, statuses, controller,
    get jobIdReceived() { return jobIdReceived },
    options: {
      schema: 'other_project', projectId: 'P2', signal: controller.signal,
      readReport: async (): Promise<SyncReport | null> => ({ report_id: existingReportId }),
      onStep: (id: string, state: string) => { statuses.push(`${id}:${state}`) },
      onJobCreated: (jobId: string) => { jobIdReceived = jobId },
      edgeFunctionUrl: EDGE_FN_URL,
      fetchRequest: (async (url, init) => {
        calls.push({ url: new URL(String(url)), init })
        const isEdgeFn = String(url) === EDGE_FN_URL
        const body = isEdgeFn
          ? JSON.stringify({ request_id: 'req-1', job_id: 'job-1', sequence_version: 2 })
          : String(url) === calculationsUrl ? calculationsResponse : 'result'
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
  expect(await runReportSync(f.options)).toEqual({ reportId: existingReportId, jobId: 'job-1' })
  // Webhook 151 goes to the edge function URL, not the n8n URL.
  // Webhooks 152 and 155 are dispatched by pg_cron.
  expect(REPORT_WEBHOOKS.map(step => step.id)).toEqual(['149', '149B', '149C', '149D', '149E', '149F', '150', '151', '152', '155'])
  expect(REPORT_WEBHOOKS.slice(2, 6).map(step => new URL(step.url).pathname)).toEqual([
    '/webhook/64b29224-09a8-43b5-ab10-c490b06b6787',
    '/webhook/2b4dc1f2-eef6-4396-896b-bc8ba9f5c8a3',
    '/webhook/8013757f-a584-497f-818f-64126372fedb',
    '/webhook/8cc06284-8eae-4176-afc9-72a9dd7077bd',
  ])
  expect(f.calls.map(call => call.url.toString())).toEqual([
    ...REPORT_WEBHOOKS.slice(0, 7).map(step => step.url),
    EDGE_FN_URL,
  ])
  const pipelineRunId = JSON.parse(String(f.calls[0].init?.body)).flow_parameters.pipeline_run_id
  expect(pipelineRunId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  for (const [index, call] of f.calls.entries()) {
    expect(call.init?.method).toBe('POST')
    expect(call.url.search).toBe('')
    expect(JSON.parse(String(call.init?.body))).toEqual({ flow_parameters: {
      schema: 'other_project', project_id: 'P2', pipeline_run_id: pipelineRunId, report_id: existingReportId,
    }, ...(index === 7 ? { sequence_version: 2 } : {}) })
  }
  for (const call of f.calls.slice(0, 7)) {
    expect((call.init?.headers as Record<string, string>)?.['Authorization']).toBeUndefined()
  }

  const rerun = fixture()
  await runReportSync(rerun.options)
  const rerunId = JSON.parse(String(rerun.calls[0].init?.body)).flow_parameters.pipeline_run_id
  expect(rerunId).not.toBe(pipelineRunId)
})

for (const status of [204, 400, 500]) test(`stops at a non-202 response (${status})`, async () => {
  const f = fixture(status)
  if (status === 204) f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    return new Response(null, { status })
  }) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow(`Webhook 149 (Calculations) returned HTTP ${status}; expected 200 or 202`)
  expect(f.calls).toHaveLength(1)
  expect(f.statuses.at(-1)).toBe('149:error')
})

test('stops and names webhook 149 when it cannot be reached', async () => {
  const f = fixture()
  f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    throw new TypeError('Failed to fetch')
  }) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow('Webhook 149 (Calculations) could not be reached: Failed to fetch')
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
  release(new Response(calculationsResponse, { status: 202 }))
  await run
  expect(f.calls).toHaveLength(8)   // 152 and 155 are server-side
})

test('uses the ID returned by 149 for every downstream workflow and the edge handoff', async () => {
  const f = fixture()
  const request = f.options.fetchRequest
  let reads = 0
  f.options.readReport = async () => {
    reads++
    return { report_id: existingReportId }
  }
  f.options.fetchRequest = (async (url, init) => {
    if (String(url) !== calculationsUrl) return request(url, init)
    f.calls.push({ url: new URL(String(url)), init })
    return new Response(JSON.stringify([{ json: { report_id: returnedReportId } }]))
  }) as typeof fetch

  await expect(runReportSync(f.options)).resolves.toEqual({ reportId: returnedReportId, jobId: 'job-1' })
  expect(reads).toBe(1)
  expect(f.calls).toHaveLength(8)
  expect(JSON.parse(String(f.calls[0].init?.body)).flow_parameters.report_id).toBe(existingReportId)
  expect(f.calls.slice(1).map(call => JSON.parse(String(call.init?.body)).flow_parameters.report_id))
    .toEqual(Array(7).fill(returnedReportId))
  const bodies = f.calls.map(call => JSON.parse(String(call.init?.body)))
  expect(new Set(bodies.map(body => body.flow_parameters.pipeline_run_id)).size).toBe(1)
  expect(f.calls[7].url.toString()).toBe(EDGE_FN_URL)
  expect(bodies[7]).toEqual({ flow_parameters: {
    schema: 'other_project', project_id: 'P2', pipeline_run_id: bodies[0].flow_parameters.pipeline_run_id, report_id: returnedReportId,
  }, sequence_version: 2 })
})

test('reads the ID from a direct n8n item object', async () => {
  const f = fixture()
  const request = f.options.fetchRequest
  f.options.fetchRequest = (async (url, init) => {
    if (String(url) !== calculationsUrl) return request(url, init)
    f.calls.push({ url: new URL(String(url)), init })
    return new Response(JSON.stringify({ json: { report_id: returnedReportId } }))
  }) as typeof fetch
  await expect(runReportSync(f.options)).resolves.toEqual({ reportId: returnedReportId, jobId: 'job-1' })
  expect(JSON.parse(String(f.calls[7].init?.body)).flow_parameters.report_id).toBe(returnedReportId)
})

test('sends a fresh report UUID when the selected week has no report yet', async () => {
  const f = fixture()
  const request = f.options.fetchRequest
  f.options.readReport = async () => null
  f.options.fetchRequest = (async (url, init) => {
    if (String(url) !== calculationsUrl) return request(url, init)
    f.calls.push({ url: new URL(String(url)), init })
    const { report_id, pipeline_run_id } = JSON.parse(String(init?.body)).flow_parameters
    expect(report_id).toMatch(newReportIdPattern)
    expect(report_id).not.toBe(pipeline_run_id)
    return new Response(JSON.stringify([{ report_id }]))
  }) as typeof fetch

  const { reportId } = await runReportSync(f.options)
  expect(f.calls).toHaveLength(8)
  expect(f.calls.map(call => JSON.parse(String(call.init?.body)).flow_parameters.report_id))
    .toEqual(Array(8).fill(reportId))
})

for (const body of [
  'accepted', '', 'null', '{}', '{"report_id":"invalid"}', '{"report_id":null}', '{"report_id":42}', '[]',
  `[{"report_id":"${existingReportId}"},{"report_id":"${returnedReportId}"}]`, '{"json":{}}', '{"data":{"report_id":"' + returnedReportId + '"}}',
]) {
  test(`stops at 149 without a usable report ID (${body || 'empty body'})`, async () => {
    const f = fixture()
    let reads = 0
    f.options.readReport = async () => { reads++; return { report_id: existingReportId } }
    f.options.fetchRequest = (async (url, init) => {
      f.calls.push({ url: new URL(String(url)), init })
      return new Response(body, { status: 202 })
    }) as typeof fetch
    await expect(runReportSync(f.options)).rejects.toThrow('Webhook 149 (Calculations) did not return a valid report_id')
    // No fallback to the requested ID and no polling for the latest report.
    expect(reads).toBe(1)
    expect(f.calls).toHaveLength(1)
    expect(f.statuses.at(-1)).toBe('149:error')
    expect(f.statuses).not.toContain('149:accepted')
  })
}

test('a cancellation while reading the 149 response calls nothing later', async () => {
  const f = fixture()
  f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    return new Response(new ReadableStream({ start(stream) {
      f.controller.abort()
      stream.enqueue(new TextEncoder().encode(JSON.stringify({ report_id: returnedReportId })))
      stream.close()
    } }), { status: 202 })
  }) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow()
  expect(f.calls).toHaveLength(1)
  expect(f.statuses).not.toContain('149:error')
  expect(f.statuses).not.toContain('149:accepted')
})

test('stops at the failing later webhook and surfaces its identity', async () => {
  const f = fixture()
  f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    return new Response(String(url) === calculationsUrl ? calculationsResponse : 'workflow failed', { status: String(url) === EDGE_FN_URL ? 503 : 202 })
  }) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow('151 (Widget generator)')
  expect(f.calls).toHaveLength(8)
  expect(f.statuses.at(-1)).toBe('151:error')
})

test('honours cancellation and metadata errors before calling later workflows', async () => {
  const f = fixture()
  f.options.readReport = async () => { f.controller.abort(); return { report_id: existingReportId } }
  await expect(runReportSync(f.options)).rejects.toThrow()
  expect(f.calls).toHaveLength(0)
  const failed = fixture()
  failed.options.readReport = async () => { throw new Error('permission denied') }
  await expect(runReportSync(failed.options)).rejects.toThrow('permission denied')
  expect(failed.calls).toHaveLength(0)
})

// ── Webhook 151 edge-function path ────────────────────────────────────────────

test('webhook 151 is sent to the edge function URL, not the n8n webhook URL', async () => {
  const f = fixture()
  await runReportSync(f.options)
  expect(f.calls[7].url.toString()).toBe(EDGE_FN_URL)
  expect(f.calls[7].url.toString()).not.toBe(REPORT_WEBHOOKS[7].url)
})

test('throws if edge function does not return a request_id', async () => {
  const f = fixture()
  f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    if (String(url) === EDGE_FN_URL) return new Response('accepted', { status: 202 })
    return new Response(String(url) === calculationsUrl ? calculationsResponse : 'result', { status: 202 })
  }) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow('did not return a request_id')
})

test('throws if edge function does not return a job_id', async () => {
  const f = fixture()
  f.options.fetchRequest = (async (url, init) => {
    f.calls.push({ url: new URL(String(url)), init })
    // Returns request_id but no job_id
    if (String(url) === EDGE_FN_URL) return new Response(JSON.stringify({ request_id: 'req-1' }), { status: 202 })
    return new Response(String(url) === calculationsUrl ? calculationsResponse : 'result', { status: 202 })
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
  expect(f.calls).toHaveLength(8)
  const urls = f.calls.map(call => call.url.toString())
  for (const webhook of REPORT_WEBHOOKS.slice(8)) expect(urls).not.toContain(webhook.url)
})

test('rejects a response from an older edge deployment', async () => {
  const f = fixture()
  f.options.fetchRequest = (async url => new Response(String(url) === EDGE_FN_URL
    ? JSON.stringify({ request_id: 'req-1', job_id: 'job-1' }) : String(url) === calculationsUrl ? calculationsResponse : '', { status: 202 })) as typeof fetch
  await expect(runReportSync(f.options)).rejects.toThrow('does not support this report sequence')
})
