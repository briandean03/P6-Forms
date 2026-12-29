import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { classifyVariance, formatVariance } from '../src/boltDashboard/utils/tradePerformance'

const project = { dgt_dbp6bd00projectdataid: 'layout-project', dgt_projectid: 'P2', dgt_projectname: 'Layout Test' }
type Widget = { id: string; type: string; title: string; content: Record<string, unknown>; status?: string; ast?: Record<string, unknown> }

// The report's Week 64 WGT-014 payload.
const payload = JSON.parse(readFileSync(new URL('./fixtures/wgt-014-week-64.json', import.meta.url), 'utf8'))
const widgetOf = (ast: typeof payload): Widget => ({ id: 'WGT-014', type: ast.type, title: ast.title, content: ast.content, ast })
const gantt = widgetOf(payload)
const phases: Widget = { id: 'WGT-013', type: 'data_table', title: 'Progress by Phase', content: { columns: [{ key: 'phase', label: 'Phase' }, { key: 'planned', label: 'Planned %' }], rows: [{ phase: 'CN', planned: 50 }] } }

async function open(page: Page, widgets: Widget[]) {
  const base = { report_id: 'r1', structure_id: 's1', project_id: 'P2', week_num: 64, data_date: '2026-12-06' }
  await page.route('https://sample.supabase.co/**', async route => {
    const table = new URL(route.request().url()).pathname.split('/').pop()!
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'test_schema' }
    if (table === 'dbp6_0008_dashboard_structures') data = [{ ...base, id: 1, is_approved: true, created_at: '2026-12-06', dashboard_title: 'Layout', structure_version: '1', design_id: 'd1',
      structure_plan: { pages: [{ page_id: 'p', title: 'Progress', widgets: widgets.map((w, i) => ({ widget_id: w.id, display_order: i, grid: { column_span: 6 } })) }] } }]
    if (table === 'dbp6_0008_dashboard_designs') data = [{ id: 1, design_id: 'd1', design_name: 't', design_version: '1', design_specification: { semantic_colors: { planned: { hex: '#5741DF' }, actual: { hex: '#359D78' }, critical: { hex: '#DB694F' }, overdue: { hex: '#DB694F' }, warning: { hex: '#D99A39' }, on_track: { hex: '#359D78' } }, color_tokens: { primary: { hex: '#5741DF' }, mint: { hex: '#7CCFB4' }, chart_reference: { hex: '#24252D' }, chart_neutral: { hex: '#8A8C98' }, primary_light: { hex: '#C5BDF5' }, neutral_light: { hex: '#ECEAF6' } } } }]
    if (table === 'dbp6_0008_dashboard_widgets') data = widgets.map((w, i) => ({ ...base, id: i, widget_record_id: `w${i}`, page_id: 'p', widget_order: i, widget_id: w.id, widget_type: w.type, widget_title: w.title, data_status: w.status ?? 'available', widget_ast: { ...w.ast, content: w.content } }))
    if (route.request().headers().accept?.includes('pgrst.object') && Array.isArray(data)) data = data[0] ?? null
    await route.fulfill({ json: data })
  })
  await page.goto('/?view=app&project=layout-project&schema=test_schema&tab=online_weekly_dashboard')
  await expect(page.getByRole('region', { name: widgets[0].title, exact: true })).toBeVisible()
}
const region = (page: Page, widget: Widget) => page.getByRole('region', { name: widget.title, exact: true })

const row = (page: Page, code: string) => region(page, gantt).locator(`[data-trade="${code}"]`)
const slider = (page: Page) => region(page, gantt).getByRole('slider', { name: 'Trade progress on-time tolerance in percentage points' })

test('variance rules follow the report definition', () => {
  expect([[0.6, 0.5], [0.5, 0.5], [-0.5, 0.5], [-0.51, 0.5], [0, 0], [null, 0.5]].map(([variance, tolerance]) => classifyVariance(variance, tolerance!)))
    .toEqual(['ahead', 'on_time', 'on_time', 'delayed', 'on_time', 'unavailable'])
  // 10.3 - 10.1 is 0.2000...0018 in floating point.
  expect(classifyVariance(10.3 - 10.1, 0.2)).toBe('on_time')
  expect([0.4, -2.7961, -0.001, null].map(value => formatVariance(value))).toEqual(['+0.40 pp', '−2.80 pp', '0.00 pp', '—'])
})

test('WGT-014 shows every trade from the Week 64 report', async ({ page }) => {
  await open(page, [phases, gantt])
  const card = region(page, gantt)
  while (await card.getByRole('button', { pressed: false }).count()) await card.getByRole('button', { pressed: false }).first().click()
  const trades = payload.content.data.filter((trade: { trade_code: string }) => trade.trade_code !== 'UNASSIGNED')
  await expect(card.locator('[data-trade]')).toHaveCount(28)
  for (const trade of trades) {
    const planned = trade.trade_cumulative_planned_percent_complete, actual = trade.trade_cumulative_actual_percent_complete
    const item = row(page, trade.trade_code)
    await expect(item).toContainText(trade.trade_name)
    await expect(item).toContainText(`Planned: ${planned.toFixed(2)}%`)
    await expect(item).toContainText(`Actual: ${actual.toFixed(2)}%`)
    await expect(item.locator('[data-performance]')).toContainText(formatVariance(actual - planned))
    await expect(item.locator('[data-bar="actual"]')).toHaveCount(trade.actual_start ? 1 : 0)
  }
  await expect(row(page, 'ST')).toContainText('Delayed−2.80 pp')
  await expect(row(page, 'WP')).toContainText('On Time−0.24 pp')
  await expect(row(page, 'WA')).toContainText('On Time+0.40 pp')
  await expect(row(page, 'GR')).toContainText('Completed')
  await expect(row(page, 'WD')).toContainText('A: not started')
  await expect(row(page, 'KC')).toContainText('(dd)')
  for (const label of ['Baseline Planned', 'Actual Progress', 'Data Date']) await expect(card.getByText(label, { exact: true })).toBeVisible()
  await expect(row(page, 'ST').locator('[data-performance]')).toHaveAttribute('title', /Performance: Delayed\nPlanned: 69\.82%\nActual: 67\.02%\nVariance: −2\.80 pp\nTolerance: ±0\.50 pp\nData date: .*2026/)
})

test('WGT-014 tolerance slider reclassifies trades without changing the data', async ({ page }) => {
  await open(page, [phases, gantt])
  const card = region(page, gantt)
  await card.getByRole('button', { name: 'Wardrobes' }).click()
  const bars = () => card.locator('[data-bar]').evaluateAll(items => items.map(item => item.getAttribute('style')))
  const before = await bars()
  await expect(slider(page)).toHaveValue('0.5')
  await expect(card.locator('output')).toHaveText('±0.50 pp')
  const writes: string[] = []
  page.on('request', request => { if (request.method() !== 'GET') writes.push(request.url()) })
  await slider(page).fill('0.3')
  await expect(row(page, 'WA')).toContainText('Ahead+0.40 pp')
  await slider(page).focus()
  await page.keyboard.press('End')
  await expect(card.locator('output')).toHaveText('±2.00 pp')
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '±2.00 pp')
  await expect(row(page, 'MS')).toContainText('On Time−1.40 pp')
  await expect(row(page, 'ST')).toContainText('In ProgressDelayed−2.80 pp')
  expect(await bars()).toEqual(before)
  // Changing the trades keeps the tolerance; reloading returns to the report default.
  await card.getByRole('button', { name: 'Wardrobes' }).click()
  await expect(slider(page)).toHaveValue('2')
  expect(writes).toEqual([])
  await page.reload()
  await expect(slider(page)).toHaveValue('0.5')
})

test('WGT-014 starts with four trades and remembers a changed selection', async ({ page }) => {
  await open(page, [phases, gantt])
  const card = region(page, gantt)
  const shown = () => card.locator('[data-trade]').evaluateAll(rows => rows.map(item => item.getAttribute('data-trade')))
  expect(await shown()).toEqual(['ST', 'MS', 'PL', 'PS'])
  await expect(card.getByRole('button', { pressed: true })).toHaveCount(4)
  await card.getByRole('button', { name: 'Electrical Works' }).click()
  await page.reload()
  await expect(card.locator('[data-trade]')).toHaveCount(5)
})

test('WGT-014 marks missing percentages and keeps zeros', async ({ page }) => {
  const ast = structuredClone(payload)
  const trade = (code: string) => ast.content.data.find((item: { trade_code: string }) => item.trade_code === code)
  trade('ST').trade_cumulative_actual_percent_complete = null
  trade('EL').trade_cumulative_planned_percent_complete = 140
  trade('MS').trade_cumulative_actual_percent_complete = trade('MS').trade_cumulative_planned_percent_complete = 0
  await open(page, [phases, widgetOf(ast)])
  await region(page, gantt).getByRole('button', { name: 'Electrical Works' }).click()
  await expect(row(page, 'ST')).toContainText('Actual: —')
  await expect(row(page, 'ST')).toContainText('Unavailable—')
  await expect(row(page, 'EL')).toContainText('Unavailable—')
  await expect(row(page, 'MS')).toContainText('Actual: 0.00%')
  await expect(row(page, 'MS')).toContainText('On Time0.00 pp')
})

test('older WGT-014 payloads keep the plain Gantt', async ({ page }) => {
  await open(page, [phases, { ...gantt, content: { data: payload.content.data, time_axis: payload.content.time_axis }, ast: { render_options: {} } }])
  const card = region(page, gantt)
  await expect(row(page, 'ST')).toContainText('In Progress')
  await expect(card.getByRole('slider')).toHaveCount(0)
  await expect(card.locator('[data-performance]')).toHaveCount(0)
  await expect(card.getByText('Planned window')).toBeVisible()
})

for (const [size, width] of [['desktop', 1720], ['laptop', 1280], ['mobile', 390]] as const) test(`WGT-014 rows do not overlap: ${size}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1400 })
  await open(page, [phases, gantt])
  const problems = await region(page, gantt).locator('[data-trade]').evaluateAll(rows => rows.flatMap((item, index) => {
    const found: string[] = []
    const cells = [...item.children].map(cell => cell.getBoundingClientRect())
    cells.forEach((cell, i) => { if (i && cell.left < cells[i - 1].right - 0.5) found.push(`${index}: cell ${i} overlaps`) })
    for (const cell of item.children) if (cell.scrollWidth > cell.clientWidth + 1 && cell.clientWidth) found.push(`${index}: ${cell.textContent} clipped`)
    if (index && item.getBoundingClientRect().top < rows[index - 1].getBoundingClientRect().bottom) found.push(`${index}: row overlaps`)
    return found
  }))
  expect(problems).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  if (process.env.LAY) { await page.waitForTimeout(500); await region(page, gantt).screenshot({ path: `${process.env.LAY}-${size}-014.png` }) }
})
