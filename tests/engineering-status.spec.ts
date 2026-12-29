import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { engineeringTileCounts } from '../src/lib/a3ReportPresentation'

const project = { dgt_dbp6bd00projectdataid: 'layout-project', dgt_projectid: 'P2', dgt_projectname: 'Layout Test' }
type Widget = { id: string; type: string; title: string; content: Record<string, unknown>; status?: string; ast?: Record<string, unknown> }

// The report's Week 64 WGT-005 payload.
const payload = JSON.parse(readFileSync(new URL('./fixtures/wgt-005-week-64.json', import.meta.url), 'utf8'))
const widgetOf = (ast: typeof payload): Widget => ({ id: 'WGT-005', type: ast.type, title: ast.title, content: ast.content, ast })
const engineering = widgetOf(payload)

async function open(page: Page, widgets: Widget[]) {
  const base = { report_id: 'r1', structure_id: 's1', project_id: 'P2', week_num: 64, data_date: '2026-12-06' }
  await page.route('https://sample.supabase.co/**', async route => {
    const table = new URL(route.request().url()).pathname.split('/').pop()!
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'test_schema' }
    if (table === 'dbp6_0008_dashboard_structures') data = [{ ...base, id: 1, is_approved: true, created_at: '2026-12-06', dashboard_title: 'Layout', structure_version: '1', design_id: 'd1',
      structure_plan: { pages: [{ page_id: 'p', title: 'Progress', widgets: widgets.map((w, i) => ({ widget_id: w.id, display_order: i, grid: { column_span: 6 } })) }] } }]
    if (table === 'dbp6_0008_dashboard_designs') data = [{ id: 1, design_id: 'd1', design_name: 't', design_version: '1', design_specification: { semantic_colors: { planned: { hex: '#5741DF' }, actual: { hex: '#359D78' }, critical: { hex: '#DB694F' }, overdue: { hex: '#DB694F' }, warning: { hex: '#D99A39' }, on_track: { hex: '#359D78' } }, color_tokens: { chart_neutral: { hex: '#8A8C98' }, primary_light: { hex: '#C5BDF5' }, neutral_light: { hex: '#ECEAF6' } } } }]
    if (table === 'dbp6_0008_dashboard_widgets') data = widgets.map((w, i) => ({ ...base, id: i, widget_record_id: `w${i}`, page_id: 'p', widget_order: i, widget_id: w.id, widget_type: w.type, widget_title: w.title, data_status: w.status ?? 'available', widget_ast: { ...w.ast, content: w.content } }))
    if (route.request().headers().accept?.includes('pgrst.object') && Array.isArray(data)) data = data[0] ?? null
    await route.fulfill({ json: data })
  })
  await page.goto('/?view=app&project=layout-project&schema=test_schema&tab=online_weekly_dashboard')
  await expect(page.getByRole('region', { name: widgets[0].title, exact: true })).toBeVisible()
}
const region = (page: Page, widget: Widget) => page.getByRole('region', { name: widget.title, exact: true })

for (const [size, width] of [['desktop', 1920], ['mobile', 390]] as const) test(`WGT-005 matches the Week 64 report: ${size}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1400 })
  await open(page, [engineering])
  const card = region(page, engineering)
  const [donut, totals, byType] = payload.content.components
  await expect(card.getByText('Data date: 06 Dec 2026')).toBeVisible()
  await expect(card.getByRole('img', { name: donut.chart_summary_text })).toBeVisible()
  const ring = card.locator('section').filter({ hasText: 'Total Transmittals' })
  for (const text of ['A00.0%', 'B3,23851.4%', 'C751.2%', 'D2754.4%', 'UR470.7%', 'Planned to Data Date5,43586.3%', 'No recorded status2,66442.3%']) await expect(ring).toContainText(text)
  await expect(ring).not.toContainText('Not submitted')
  await expect(card.locator('dt')).toHaveText(totals.metrics.map((metric: { label: string }) => metric.label))
  await expect(card.locator('dd')).toHaveText(['5,435transmittals', '3,611transmittals', '2,546transmittals'])
  await expect(card.getByRole('columnheader')).toHaveText(byType.columns.map((column: { label: string }) => column.label))
  await expect(card.locator('tbody tr')).toHaveText(['DWG3,02212142', 'MAT172132', 'MST11462', 'PRQ85101', 'UNASSIGNED000'])
  await expect(card.locator('tbody tr').first().locator('td').nth(2)).toHaveAttribute('title', 'C: 64, D: 57')
  const boxes = await card.locator('section').evaluateAll(sections => sections.map(section => { const { x, y, width } = section.getBoundingClientRect(); return { x, y, width } }))
  expect(boxes).toHaveLength(3)
  if (size === 'desktop') {
    expect(new Set(boxes.map(box => Math.round(box.y))).size).toBe(1)
    expect(boxes[0].width / boxes[1].width).toBeCloseTo(38 / 25, 1)
  } else {
    expect(new Set(boxes.map(box => Math.round(box.x))).size).toBe(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})

test('WGT-005 marks missing values instead of showing zero', async ({ page }) => {
  const ast = structuredClone(payload)
  const [donut, totals, byType] = ast.content.components
  donut.status_ring.data[2].count = null
  totals.metrics[2].value = null
  byType.rows[1].resubmit_count = null
  await open(page, [widgetOf(ast)])
  const card = region(page, engineering)
  await expect(card.locator('dd').last()).toHaveText('—')
  await expect(card.locator('tbody tr').nth(1)).toHaveText('MAT17—2')
  await expect(card.locator('section').first()).toContainText('C—D')
})

test('A3 engineering totals read the new WGT-005 payload', () => {
  expect(engineeringTileCounts(payload.content, {})).toEqual({ submitted: 3611, total: 6299, overdue: 2546 })
})

test('older WGT-005 payloads keep the donut, totals and table', async ({ page }) => {
  await open(page, [{ id: 'WGT-005', type: 'composite', title: payload.title, content: { components: [
    { component_type: 'donut_chart', data: [{ status_code: 'A', count: 2 }], center_total: 10, percentage_base: 'total_transmittals', percentage_precision: 1,
      separate_non_status_metrics: [{ key: 'submitted_to_datadate', label: 'Actual Submissions to Data Date', value: 3 }, { key: 'awaiting', label: 'Awaiting verification', value: null }] },
    { component_type: 'data_table', title: 'By Discipline', columns: [{ key: 'discipline', label: 'Discipline' }, { key: 'total', label: 'Total' }], rows: [{ discipline: 'CIV', total: 10 }] },
  ] } }])
  const card = region(page, engineering)
  await expect(card.getByText('20.0%', { exact: true })).toBeVisible()
  await expect(card.getByText('Actual Submissions to Data Date').locator('..')).toContainText('3')
  await expect(card.getByText('Awaiting verification').locator('..')).toContainText('—')
  await expect(card.getByRole('cell', { name: 'CIV' })).toBeVisible()
  await expect(card.getByText('No recorded status')).toHaveCount(0)
})

const arcs = (page: Page, widget: Widget) => region(page, widget).locator('svg g').first().locator('circle').evaluateAll(circles => circles.map(circle => circle.getAttribute('stroke')))

test('WGT-005 donut uses only the colours named in the report', async ({ page }) => {
  await open(page, [engineering])
  // A+B on_track, C+D critical, UR neutral.
  expect(await arcs(page, engineering)).toEqual(['#359D78', '#359D78', '#DB694F', '#DB694F', '#8A8C98'])
  const svg = region(page, engineering).getByRole('img')
  await expect(svg.locator(':scope > circle')).toHaveAttribute('stroke', '#ECEAF6')
  await expect(svg.locator('g').nth(1).locator('circle')).toHaveAttribute('stroke', '#C5BDF5')
  // B and C are separated by the supplied gap.
  const [drawn] = (await svg.locator('g').first().locator('circle').nth(1).getAttribute('stroke-dasharray'))!.split(' ').map(Number)
  expect((3238 / 6299) * 2 * Math.PI * 70 - drawn).toBeCloseTo((2 * 160) / 250)
})

test('WGT-005 donut follows a colour change in the report', async ({ page }) => {
  const ast = structuredClone(payload)
  ast.content.components[2].semantic_color_tokens.resubmit = 'warning'
  await open(page, [widgetOf(ast)])
  expect((await arcs(page, engineering)).slice(2, 4)).toEqual(['#D99A39', '#D99A39'])
})

const data = [['A', 10], ['B', 20], ['C', 5], ['D', 3], ['UR', 2]].map(([status, count]) => ({ status, status_code: status, count, semantic_status: 'neutral' }))
const rings = ['WGT-022', 'WGT-023', 'WGT-024'].map((id): Widget => ({ id, type: 'donut_chart', title: `Transmittals ${id}`, content: { data, status_ring: { data }, category_field: 'status', total_transmittals: 50, center_total: 50, planned_inner_ring: { planned_count: 45 } } }))

for (const changed of [false, true]) test(`WGT-022 to WGT-024 match WGT-005${changed ? ' after a colour change' : ''}`, async ({ page }) => {
  const ast = structuredClone(payload)
  if (changed) ast.content.components[2].semantic_color_tokens.resubmit = 'warning'
  await open(page, [widgetOf(ast), ...rings])
  const expected = await arcs(page, engineering)
  expect(expected[2]).toBe(changed ? '#D99A39' : '#DB694F')
  for (const widget of rings) {
    expect(await arcs(page, widget), widget.id).toEqual(expected)
    const svg = region(page, widget).locator('svg').filter({ hasText: 'Total Transmittals' })
    await expect(svg.locator(':scope > circle')).toHaveAttribute('stroke', '#ECEAF6')
    await expect(svg.locator('g').nth(1).locator('circle')).toHaveAttribute('stroke', '#C5BDF5')
  }
})

test('reports without WGT-005 colours keep the theme palette', async ({ page }) => {
  const quality: Widget = { id: 'WGT-060', type: 'donut_chart', title: 'QA/QC Status', content: { category_field: 'status_code', data: [{ status_code: 'OPN', count: 8 }, { status_code: 'CLS', count: 88 }] } }
  await open(page, [...rings, quality])
  for (const widget of rings) expect(await arcs(page, widget), widget.id).toEqual(['#359D78', '#359D78', '#D99A39', '#5741DF', '#8A8C98'])
  // The second slice of an unrelated donut keeps its colour.
  expect(await arcs(page, quality)).toEqual(['#359D78', '#DB694F'])
})
