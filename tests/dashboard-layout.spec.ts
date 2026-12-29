import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'

const project = { dgt_dbp6bd00projectdataid: 'layout-project', dgt_projectid: 'P2', dgt_projectname: 'Layout Test' }
type Widget = { id: string; type: string; title: string; content: Record<string, unknown>; status?: string; ast?: Record<string, unknown> }

// The report's Week 64 WGT-003 payload.
const week64 = JSON.parse(readFileSync(new URL('./fixtures/wgt-003-week-64.json', import.meta.url), 'utf8'))
const schedule: Widget = { id: 'WGT-003', type: week64.type, title: week64.title, content: week64.content, ast: week64 }
// Made-up values for cases Week 64 does not contain: zeros, missing values, other units.
const edgeCases: Widget = { id: 'WGT-003', type: 'kpi_group', title: 'Schedule Position', content: {
  items: [
    { key: 'forecast_completion_date', label: 'Forecast Completion', value: '2028-02-20', data_type: 'date', variance: 51, variance_unit: 'days', comparison_label: 'Planned completion', comparison_value: '2027-12-31', status: 'behind', status_label: 'Behind schedule' },
    { key: 'current_project_delay', label: 'Current Project Delay', value: 0, unit: 'days', data_type: 'count', display_value: '0 days' },
    { key: 'critical_activity_count', label: 'Critical Activities', value: 2257, unit: 'activities', data_type: 'count', comparison_label: 'Previous week', comparison_value: 2190, variance: 67, variance_unit: 'activities' },
    { key: 'total_float', label: 'Total Float', value: null, unit: 'days', data_type: 'count' },
  ],
  observations: ['Schedule observation supplied by the report.'],
} }
const accomplished = [
  ['Level 14 post-tensioned slab works', 'Completed post-tensioned slab formwork, reinforcement works and MEP embedded items at Level 14, followed by slab inspection and concrete casting.'],
  ['High-level water supply services', 'Completed high-level water supply pipe, valve and accessory installation and pressure testing in the Level 05 apartment areas.'],
  ['Ductwork, chilled-water and fire-fighting services', 'Completed duct and damper installation and chilled-water pipe hanger and support installation in the Level 05 apartment areas, fire-fighting pipe, valve and pressure-testing works in the Level 05 corridor areas, and air-conditioning fan installations at Level 09.'],
  ['Riser installations', 'Completed installation and testing of drainage and AC-duct risers serving the ground floor and the basement levels.'],
  ['Painting works', 'Completed dry-area wall internal primer paint at Podium 3.'],
  ['Electrical installation works', 'Completed distribution board installation, dressing and glanding and telecommunication distribution board works at Levels 05, 06, 07 and 08; completed power, lighting control, fire alarm and CCTV wiring installations at Levels 02, 03 and 04; completed cable tray, trunking and accessory installations for power, lighting control, fire alarm, voice evacuation, CCTV, access control and central emergency battery systems at Level 09.'],
  ['Engineering and procurement submissions', 'Completed submission and review and approval of the staircase handrail and ceiling access panels method statements.'],
]
const narrative: Widget = { id: 'WGT-007', type: 'narrative_summary', title: 'Weekly Activities', content: { sections: [
  { section_id: 'done', title: 'Major activities accomplished during the week', bullets: accomplished.map(([activity, verified_achievement]) => ({ activity, verified_achievement })) },
  { section_id: 'next', title: 'Major activities planned for the coming week', bullets: accomplished.map(([activity, text]) => ({ activity: `Next: ${activity}`, planned_action: text.replace('Completed', 'Planned') })) },
] } }
const phases: Widget = { id: 'WGT-013', type: 'data_table', title: 'Progress by Phase', status: 'partial', content: {
  columns: [{ key: 'phase', label: 'Phase' }, { key: 'planned', label: 'Planned Progress %', align: 'right' }, { key: 'actual', label: 'Actual Progress %', align: 'right' }],
  rows: ['GN', 'EN', 'CN', 'HO', 'AUH', 'ML'].map(phase => ({ phase, planned: 50, actual: 40 })),
} }
const gantt: Widget = { id: 'WGT-014', type: 'trade_schedule_gantt', title: 'Trade Schedule Gantt', content: {
  time_axis: { start: '2026-01-01', end: '2027-12-31' },
  data: ['Structural', 'Masonry', 'Electrical', 'HVAC', 'Plumbing', 'Plaster', 'Gas', 'Metal', 'Tiling', 'Ceiling', 'Joinery', 'Paint', 'Screed'].map((name, i) =>
    ({ row_id: `T${i}`, trade_code: `T${i}`, trade_name: `${name} Works`, trade_label: `T${i}`, planned_start: '2026-02-01', planned_finish: '2027-08-01', actual_start: '2026-02-01', trade_status: 'in_progress' })),
} }

async function open(page: Page, widgets: Widget[]) {
  const base = { report_id: 'r1', structure_id: 's1', project_id: 'P2', week_num: 64, data_date: '2026-12-06' }
  await page.route('https://sample.supabase.co/**', async route => {
    const table = new URL(route.request().url()).pathname.split('/').pop()!
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'test_schema' }
    if (table === 'dbp6_0008_dashboard_structures') data = [{ ...base, id: 1, is_approved: true, created_at: '2026-12-06', dashboard_title: 'Layout', structure_version: '1', design_id: 'd1',
      structure_plan: { pages: [{ page_id: 'p', title: 'Progress', widgets: widgets.map((w, i) => ({ widget_id: w.id, display_order: i, grid: { column_span: 6 } })) }] } }]
    if (table === 'dbp6_0008_dashboard_designs') data = [{ id: 1, design_id: 'd1', design_name: 't', design_version: '1', design_specification: { semantic_colors: { planned: { hex: '#5741DF' }, actual: { hex: '#359D78' } } } }]
    if (table === 'dbp6_0008_dashboard_widgets') data = widgets.map((w, i) => ({ ...base, id: i, widget_record_id: `w${i}`, page_id: 'p', widget_order: i, widget_id: w.id, widget_type: w.type, widget_title: w.title, data_status: w.status ?? 'available', widget_ast: { ...w.ast, content: w.content } }))
    if (route.request().headers().accept?.includes('pgrst.object') && Array.isArray(data)) data = data[0] ?? null
    await route.fulfill({ json: data })
  })
  await page.goto('/?view=app&project=layout-project&schema=test_schema&tab=online_weekly_dashboard')
  await expect(page.getByRole('region', { name: widgets[0].title, exact: true })).toBeVisible()
}
const region = (page: Page, widget: Widget) => page.getByRole('region', { name: widget.title, exact: true })

for (const [size, width] of [['desktop', 1920], ['mobile', 390]] as const) test(`compact layout: ${size}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  await open(page, [schedule, narrative, phases, gantt])
  // Four trades show by default; select them all so the Gantt is the taller card.
  const unselected = region(page, gantt).getByRole('button', { pressed: false })
  while (await unselected.count()) await unselected.first().click()
  const phase = (await region(page, phases).boundingBox())!, trade = (await region(page, gantt).boundingBox())!
  const note = (await region(page, phases).getByText(/^Partial data/).boundingBox())!, table = (await region(page, phases).locator('table').boundingBox())!
  expect(note.y - (table.y + table.height)).toBeLessThan(24)
  expect(phase.y + phase.height - (note.y + note.height)).toBeLessThan(40)
  if (size === 'desktop') {
    expect(phase.y).toBe(trade.y)
    expect(phase.height).toBeLessThan(trade.height - 100)
  } else expect(trade.y).toBeGreaterThan(phase.y + phase.height - 1)

  for (const list of await region(page, narrative).locator('ul').all()) {
    const boxes = await list.locator('li').evaluateAll(items => items.map(item => { const r = item.getBoundingClientRect(); return { x: Math.round(r.x), y: r.y, bottom: r.bottom } }))
    const columns = [...new Set(boxes.map(box => box.x))]
    expect(columns).toHaveLength(size === 'desktop' ? 2 : 1)
    // Source order runs down each column with an even gap between bullets.
    boxes.slice(1).forEach((box, i) => {
      if (box.x === boxes[i].x) expect(Math.abs(box.y - boxes[i].bottom - 10)).toBeLessThan(1.5)
      else expect(box.x).toBeGreaterThan(boxes[i].x)
    })
  }
  const lastText = Math.max(...await region(page, narrative).locator('li').evaluateAll(items => items.map(item => item.getBoundingClientRect().bottom)))
  const card = (await region(page, narrative).boundingBox())!
  expect(card.y + card.height - lastText).toBeGreaterThanOrEqual(16)
  expect(card.y + card.height - lastText).toBeLessThan(40)
  for (const [activity, text] of accomplished) await expect(region(page, narrative)).toContainText(`${activity} — ${text}`)
  expect(await page.locator('.bolt-dashboard').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
})

test('WGT-003 matches the Week 64 report', async ({ page }) => {
  await open(page, [schedule])
  const card = region(page, schedule), box = async (text: string) => (await card.getByText(text, { exact: true }).boundingBox())!
  for (const item of week64.content.items) {
    await expect(card.getByText(item.label, { exact: true })).toBeVisible()
    await expect(card.getByText(item.supporting_text, { exact: true })).toBeVisible()
  }
  for (const text of ['03 Jan 2028', '3 days beyond plan', 'Planned Completion Date: 31 Dec 2027']) await expect(card.getByText(text, { exact: true })).toBeVisible()
  await expect(card).toContainText('Project Delay3days')
  await expect(card).toContainText('Schedule StatusDelayedForecast completion of')
  // Forecast has its own row; delay and status share the next one.
  const [forecast, delay, status] = [await box('Forecast Completion'), await box('Project Delay'), await box('Schedule Status')]
  expect(delay.y).toBeGreaterThan(forecast.y)
  expect(status.y).toBe(delay.y)
  await expect(card.getByText('03 Jan 2028', { exact: true })).toHaveCSS('color', 'rgb(219, 105, 79)')
})

test('WGT-003 keeps zeros and marks missing values', async ({ page }) => {
  await open(page, [edgeCases])
  const card = region(page, schedule)
  for (const text of ['Forecast Completion', '20 Feb 2028', 'Behind schedule', '51 days beyond plan', 'Planned completion: 31 Dec 2027', '0 days', '+67 activities', 'Previous week: 2,190', 'Not reported', 'Schedule observation supplied by the report.'])
    await expect(card.getByText(text, { exact: true })).toBeVisible()
  await expect(card).toContainText('2,257activities')
  await expect(card).not.toContainText('0 daysdays')
})

test('WGT-003 still reads the older kpis shape', async ({ page }) => {
  await open(page, [{ ...schedule, ast: undefined, content: { kpis: [
    { key: 'current_project_delay', label: 'Current Delay', value: 0, unit: 'days' }, { key: 'schedule_status', label: 'Schedule Status', value: 'On Schedule' }] } }])
  await expect(region(page, schedule)).toContainText('Current Delay0days')
  await expect(region(page, schedule)).toContainText('On Schedule')
})

const columns = ['item', 'detail', 'status'].map(key => ({ key, label: `Column ${key}` }))
const rows = Array.from({ length: 40 }, (_, i) => ({ row_id: `r${i}`, item: `Item ${i}`, detail: 'Supplied detail', status: 'Open' }))
const longTables: Widget[] = [
  { id: 'WGT-018', type: 'lookahead_table', title: 'Lookahead', content: { columns, rows } },
  { id: 'WGT-028', type: 'exception_table', title: 'Open Exceptions', content: { columns, rows } },
  { id: 'WGT-025', type: 'hierarchical_table', title: 'Hierarchy', content: { columns, rows } },
  { id: 'WGT-007', type: 'exception_table', title: 'Major Exceptions', content: { rows: rows.map(row => ({ ...row, domain: 'Engineering', exception: row.item })) } },
]
for (const widget of longTables) test(`table header stays visible while scrolling: ${widget.id}`, async ({ page }) => {
  await open(page, [widget])
  const card = region(page, widget)
  await expect(card.locator('thead')).toHaveCount(1)
  const result = await card.locator('thead').evaluate(async head => {
    // Scroll every scroller around the table, as a reader could.
    const scrollers: HTMLElement[] = []
    for (let el = head.parentElement; el && !el.matches('section[aria-label]'); el = el.parentElement)
      if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1) scrollers.push(el)
    scrollers.forEach(el => { el.scrollTop = 300 })
    await new Promise(requestAnimationFrame)
    const box = head.getBoundingClientRect(), host = scrollers[0]?.getBoundingClientRect()
    const hit = document.elementFromPoint(box.x + 30, box.y + box.height / 2)
    return { scrollers: scrollers.length, scrolled: scrollers[0]?.scrollTop, offset: host ? box.y - host.y : null, covered: !head.contains(hit), background: getComputedStyle(head.querySelector('tr')!).backgroundColor }
  })
  expect(result.scrollers).toBe(1)
  expect(result.scrolled).toBe(300)
  expect(Math.abs(result.offset!)).toBeLessThan(2)
  expect(result.covered).toBe(false)
  expect(result.background).not.toMatch(/, 0\)$/)
  await page.emulateMedia({ media: 'print' })
  await expect(card.locator('thead').first()).toHaveCSS('position', 'static')
})
