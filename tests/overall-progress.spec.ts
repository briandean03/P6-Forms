import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { withSeparateProgressCards } from '../src/lib/overallProgress'

// The report's Week 64 WGT-002 payload.
const wgt002 = JSON.parse(readFileSync(new URL('./fixtures/wgt-002-week-64.json', import.meta.url), 'utf8'))
const project = { dgt_dbp6bd00projectdataid: 'progress-project', dgt_projectid: 'P2', dgt_projectname: 'Progress Test' }
const widgets = [
  { id: 'WGT-002', type: 'kpi_group', title: 'Overall Progress', content: wgt002.content },
  { id: 'WGT-003', type: 'kpi_group', title: 'Schedule Position', content: { kpis: [{ key: 'forecast_completion_date', label: 'Forecast Completion', value: '2028-06-30' }] } },
  { id: 'WGT-008', type: 'kpi_group', title: 'Cumulative Progress Comparison', content: { data_date: '2026-12-06', cards: [
    { card_id: 'cumulative_planned_progress', value: 43.0254 }, { card_id: 'cumulative_actual_progress', value: 37.0547 }] } },
  { id: 'WGT-009', type: 'grouped_bar_chart', title: 'Weekly Progress', content: { category_field: 'period_end', series: [], data: [
    { week_num: 63, period_end: '2026-11-29', planned_cumulative_pp: 42.3438, actual_cumulative_pp: 36.5835 },
    { week_num: 64, period_end: '2026-12-06', planned_cumulative_pp: 43.0254, actual_cumulative_pp: 37.0547 }] } },
]

async function open(page: Page, tab: string) {
  const base = { report_id: 'r1', structure_id: 's1', project_id: 'P2', week_num: 64, data_date: '2026-12-06' }
  await page.route('https://sample.supabase.co/**', async route => {
    const table = new URL(route.request().url()).pathname.split('/').pop()!
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'test_schema' }
    if (table === 'dbp6_0008_dashboard_structures') data = [{ ...base, id: 1, is_approved: true, created_at: '2026-12-06', dashboard_title: 'Progress', structure_version: '1', design_id: 'd1',
      a3_layout: { layout: { regions: [] } },
      structure_plan: { pages: [{ page_id: 'p', title: 'Progress', widgets: widgets.map((w, i) => ({ widget_id: w.id, display_order: i, grid: { column_span: 12 } })) }] } }]
    if (table === 'dbp6_0008_dashboard_designs') data = [{ id: 1, design_id: 'd1', design_name: 't', design_version: '1', design_specification: { semantic_colors: { planned: { hex: '#5741DF' }, actual: { hex: '#359D78' } } } }]
    if (table === 'dbp6_0008_dashboard_widgets') data = widgets.map((w, i) => ({ ...base, id: i, widget_record_id: `w${i}`, page_id: 'p', widget_order: i, widget_id: w.id, widget_type: w.type, widget_title: w.title, widget_ast: { content: w.content } }))
    if (route.request().headers().accept?.includes('pgrst.object') && Array.isArray(data)) data = data[0] ?? null
    await route.fulfill({ json: data })
  })
  await page.goto(`/?view=app&project=progress-project&schema=test_schema&tab=${tab}`)
}

test('online WGT-002 follows the three-card report shape', async ({ page }) => {
  await open(page, 'online_weekly_dashboard')
  const card = page.getByRole('region', { name: 'Overall Progress', exact: true })
  for (const text of ['43.03%', '37.05%', '+0.68 pp', '+0.47 pp', 'Behind plan', '42.34%', '36.58%', '570 OF 960 DAYS ELAPSED', '15 May 2025', 'As of 06 Dec 2026', 'Finish 31 Dec 2027'])
    await expect(card.getByText(text, { exact: true })).toBeVisible()
  await expect(card.getByText('-5.97 pp vs plan')).toBeVisible()
  const bar = card.getByRole('img', { name: 'Elapsed: 570 days (59.4%) · Remaining: 390 days (40.6%)' })
  await expect(bar.locator('div')).toHaveCSS('background-color', 'rgb(200, 120, 97)')
  const [track, fill] = [await bar.boundingBox(), await bar.locator('div').boundingBox()]
  expect(fill!.width / track!.width).toBeCloseTo(0.59375, 2)
})

test('WGT-008 extends to the planned finish in the new WGT-002 shape', async ({ page }) => {
  await open(page, 'online_weekly_dashboard')
  const trend = page.getByRole('region', { name: 'Cumulative Progress Comparison', exact: true })
  await trend.getByRole('slider', { name: 'Range end' }).focus()
  await page.keyboard.press('End')
  await expect(trend.getByText(/→ Dec 2027$/)).toBeVisible()
})

test('A3 keeps variance and duration dates from the new WGT-002 shape', async ({ page }) => {
  await open(page, 'weekly_dashboard')
  const card = page.locator('.a3-screen-page [data-report-region="overall-progress"]')
  await expect(card).toContainText('-5.97 pp')
  await expect(card).toContainText('570 of 960 days elapsed')
  for (const text of ['15 May 2025', 'Finish 31 Dec 2027']) await expect(card).toContainText(text)
  await expect(card.getByRole('img', { name: /59\.4% of project duration elapsed/ })).toBeAttached()
})

test('older WGT-002 shapes pass through unchanged', () => {
  const older = { kpis: [{ key: 'cumulative_planned_progress', value: 1 }, { key: 'project_duration', duration_bar: { segments: [{ key: 'elapsed', days: 5 }], end_marker_label: 'Finish 31 Dec 2027' } }] }
  expect(withSeparateProgressCards(older)).toBe(older)
  const components = { components: [{ component_id: 'cumulative_actual_progress', value: 2 }] }
  expect(withSeparateProgressCards(components)).toBe(components)
})
