import { test, expect } from '@playwright/test'

const project = { dgt_dbp6bd00projectdataid: '00000000-0000-0000-0000-000000000001', dgt_projectid: 'P2', dgt_projectname: 'Test Project', dgt_current_weeknum: 54, dgt_datadate: '2026-09-27' }
const sections = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1, report_id: 'r54', project_id: 'P2', week_num: 54, data_date: '2026-09-27',
  section_id: `SEC-${String(i + 1).padStart(3, '0')}`, section_order: i + 1, title: `Report section ${i + 1}`,
  type: 'section', section_ast: { blocks: [{ type: 'paragraph', content: { text: 'Report content. '.repeat(50) } }] },
}))

test.beforeEach(async ({ page }) => {
  await page.route('https://sample.supabase.co/**', async route => {
    const request = route.request(), url = new URL(request.url())
    const table = url.pathname.split('/').pop()
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = request.headers().accept?.includes('object') ? project : [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'test_schema' }
    if (table === 'dbp6_0008_weekly_report_sections') data = sections
    if (table === 'dbp6_0008_weekly_reports_calculations') data = [{ ...sections[0], report_type: 'Weekly Progress Report', updated_at: '2026-01-01' }]
    if (table === 'weekly_report_readiness') data = [{ report_id: 'r54', week_num: 54, data_date: '2026-09-27' }]
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) })
  })
})

test('section clicks replace history; Back/Forward and refresh restore the project/report', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Open Project', exact: true }).click()
  await page.getByRole('button', { name: 'Weekly Report', exact: true }).click()
  await expect(page.locator('#section-SEC-012')).toBeVisible()
  const before = await page.evaluate(() => history.length)
  await page.locator('a[href="#section-SEC-012"]').first().click()
  await expect(page).toHaveURL(/#section-SEC-012$/)
  await page.locator('a[href="#section-SEC-011"]').first().click()
  expect(await page.evaluate(() => history.length)).toBe(before)
  await page.goBack()
  await expect(page).toHaveURL(/tab=dashboard/)
  expect(new URL(page.url()).hash).toBe('')
  await expect(page.locator('.weekly-report-themed')).toHaveCount(0)
  await page.goForward()
  await expect(page).toHaveURL(/#section-SEC-011$/)
  await expect(page.locator('#section-SEC-011')).toBeVisible()
  await page.reload()
  await expect(page.locator('#section-SEC-011')).toBeVisible()
  await expect.poll(async () => page.locator('#section-SEC-011').evaluate(el => {
    const main = document.querySelector('main')!
    return Math.abs(el.getBoundingClientRect().top - main.getBoundingClientRect().top - parseFloat(getComputedStyle(main).paddingTop))
  })).toBeLessThan(15)
  await page.goBack()
  await expect(page).toHaveURL(/tab=dashboard/)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Open Project', exact: true })).toBeVisible()
  expect(new URL(page.url()).hash).toBe('')
  expect(errors).toEqual([])
})

test('lists mapped projects without a public project row and opens them when accessible', async ({ page }) => {
  const jade = { ...project, dgt_dbp6bd00projectdataid: '00000000-0000-0000-0000-000000000002', dgt_projectid: 'PRJ-JAD-04', dgt_projectname: 'Jade New Development' }
  let jadeAccess = false
  await page.route('**/rest/v1/p6_project_mapping**', route => {
    expect(route.request().headers()['accept-profile']).toBe('public')
    return route.fulfill({ json: [
      { dgt_projectid: 'P2', schema_name: 'test_schema' },
      { dgt_projectid: jade.dgt_projectid, schema_name: 'jade' },
    ] })
  })
  await page.route('**/rest/v1/dbp6_0000_projectdata**', route => {
    const request = route.request()
    if (request.headers()['accept-profile'] !== 'jade') return route.fallback()
    if (!jadeAccess) return route.fulfill({ status: 401, json: { code: '42501', message: 'permission denied for schema jade' } })
    const filters = new URL(request.url()).searchParams
    if (filters.get('select')?.includes('dgt_projectname') && !filters.has('dgt_dbp6bd00projectdataid')) {
      expect(filters.get('dgt_projectid')).toBe('eq.PRJ-JAD-04')
    }
    return route.fulfill({ json: request.headers().accept?.includes('object') ? jade : [jade] })
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Test Project', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Jade', exact: true })).toBeVisible()
  await expect(page.getByText('Project data could not be loaded.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Project', exact: true }).and(page.locator(':disabled'))).toHaveCount(1)

  jadeAccess = true
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Jade New Development', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Project', exact: true })).toHaveCount(2)
  await page.getByRole('heading', { name: 'Jade New Development', exact: true })
    .locator('../..').getByRole('button', { name: 'Open Project', exact: true }).click()
  await expect(page).toHaveURL(/(?:\?|&)schema=jade(?:&|$)/)
  await expect(page).toHaveURL(/(?:\?|&)project=00000000-0000-0000-0000-000000000002(?:&|$)/)
})

test('current week appears only after report readiness is confirmed', async ({ page }) => {
  let ready = false
  const previous = { ...sections[0], report_id: 'r53', week_num: 53, data_date: '2026-09-20', title: 'Previous report section' }
  const loadedReportIds: string[] = []
  await page.route('**/rest/v1/dbp6_0008_weekly_report_sections**', route => {
    const report = new URL(route.request().url()).searchParams.get('report_id')
    if (report) loadedReportIds.push(report)
    return route.fulfill({ json: report === 'eq.r53' ? [previous] : report === 'eq.r54' ? sections : [...sections, previous] })
  })
  await page.route('**/rest/v1/rpc/weekly_report_readiness', route => {
    expect(route.request().postDataJSON()).toEqual({ p_schema_name: 'test_schema', p_project_id: 'P2', p_week_num: 54 })
    return route.fulfill({ json: ready ? [{ report_id: 'r54', week_num: 54, data_date: '2026-09-27' }] : [] })
  })
  await page.clock.install()
  await page.goto(`/?view=app&project=${project.dgt_dbp6bd00projectdataid}&schema=test_schema&tab=weekly_report&report=r54`)
  const dropdown = page.getByRole('combobox')
  await expect(dropdown).toHaveValue('r53')
  await expect(dropdown.getByRole('option', { name: /Week 54/ })).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('The Week 54 report will appear')
  await expect(page.getByText('Previous report section', { exact: true }).first()).toBeVisible()
  expect(loadedReportIds).not.toContain('eq.r54')
  ready = true
  await page.clock.fastForward(10_000)
  await expect(page.getByRole('status')).toHaveText('The Week 54 report is ready.')
  await expect(dropdown).toHaveValue('r53')
  await dropdown.selectOption('r54')
  await expect(page.locator('#section-SEC-012')).toBeVisible()
})

test('sync sequence disables duplicates and stops visibly at a rejected webhook', async ({ page }) => {
  const requests: { url: string; body: Record<string, unknown> }[] = []
  let completed = false
  let reportLookups = 0
  await page.route('**/rest/v1/rpc/report_calculation_flow_status', async route => {
    expect(route.request().headers()['content-profile']).toBe('public')
    const first = requests[0].body.flow_parameters as Record<string, unknown>
    expect(route.request().postDataJSON()).toEqual({
      p_schema_name: 'test_schema', p_project_id: 'P2',
      p_pipeline_run_id: first.pipeline_run_id, p_week_num: 54,
    })
    if (!completed) {
      completed = true
      return route.fulfill({ json: [] })
    }
    return route.fulfill({ json: [{ status: 'completed', data_date: '2026-09-27', report_id: null }] })
  })
  await page.route('https://sample.supabase.co/rest/v1/dbp6_0008_weekly_reports_calculations**', route => {
    const params = new URL(route.request().url()).searchParams
    expect(route.request().headers()['accept-profile']).toBe('test_schema')
    expect(completed).toBe(true)
    expect(params.get('project_id')).toBe('eq.P2')
    expect(params.get('week_num')).toBe('eq.54')
    expect(params.get('data_date')).toBe('eq.2026-09-27')
    expect(params.get('report_type')).toBe('eq.Weekly Progress Report')
    expect(params.get('limit')).toBe('2')
    expect(params.get('select')).toBe('report_id')
    reportLookups++
    return route.fulfill({ json: [{ report_id: 'r54' }] })
  })
  await page.route('https://pmc2p2c.app.n8n.cloud/**', async route => {
    requests.push({ url: route.request().url(), body: route.request().postDataJSON() })
    await new Promise(resolve => setTimeout(resolve, 150))
    await route.fulfill({ status: requests.length === 3 ? 500 : 202, body: 'test response' })
  })
  await page.goto(`/?view=app&project=${project.dgt_dbp6bd00projectdataid}&schema=test_schema&tab=projectdata`)
  await page.getByRole('button', { name: 'Sync', exact: true }).click()
  for (const [step, subtitle] of [['149', 'Calculations'], ['149B', 'Engineering'], ['149C', 'QA/QC'], ['149D', 'Resources'], ['149E', 'Schedule Analysis'], ['149F', 'Authority Approval']]) {
    const row = page.getByRole('listitem').filter({ has: page.getByText(`Webhook ${step}`, { exact: true }) })
    const number = row.getByText(`Webhook ${step}`, { exact: true })
    const description = row.getByText(subtitle, { exact: true })
    await expect(description).toBeVisible()
    expect((await description.boundingBox())!.x).toBeGreaterThan((await number.boundingBox())!.x)
  }
  const run = page.getByRole('button', { name: 'Run report sequence', exact: true })
  await run.click()
  await expect(page.getByRole('button', { name: 'Running report sequence…' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Run', exact: true }).first()).toBeDisabled()
  await expect(page.getByText('Webhook 149C (QA/QC) returned HTTP 500; expected 200 or 202.', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(run).toBeEnabled()
  expect(requests).toHaveLength(3)
  expect(reportLookups).toBe(1)
  expect(requests[0].body.flow_parameters).toMatchObject({ pipeline_run_id: expect.any(String) })
  expect(requests[0].body.flow_parameters).not.toHaveProperty('report_id')
  expect(requests[2].body).toEqual({ flow_parameters: {
    ...requests[0].body.flow_parameters as Record<string, unknown>,
    schema: 'test_schema',
    project_id: 'P2',
    report_id: 'r54',
  } })
})

for (const reports of [[], [{ report_id: 'r54' }, { report_id: 'r54-other' }]]) {
  test(`sync sequence stops when the completed run matches ${reports.length} reports`, async ({ page }) => {
    let webhookCalls = 0
    await page.route('https://pmc2p2c.app.n8n.cloud/**', async route => {
      webhookCalls++
      await route.fulfill({ status: 200, body: 'accepted' })
    })
    await page.route('**/rest/v1/rpc/report_calculation_flow_status', route =>
      route.fulfill({ json: [{ status: 'completed', data_date: '2026-09-27' }] }))
    await page.route('**/rest/v1/dbp6_0008_weekly_reports_calculations**', route => route.fulfill({ json: reports }))

    await page.goto(`/?view=app&project=${project.dgt_dbp6bd00projectdataid}&schema=test_schema&tab=projectdata`)
    await page.getByRole('button', { name: 'Sync', exact: true }).click()
    await page.getByRole('button', { name: 'Run report sequence', exact: true }).click()
    await expect(page.getByText(reports.length ? /multiple Weekly Progress Reports match/ : /no Weekly Progress Report with a report ID/)).toBeVisible()
    expect(webhookCalls).toBe(1)
  })
}
