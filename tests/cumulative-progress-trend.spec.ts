import { test, expect, type Locator, type Page } from '@playwright/test'

type Row = Record<string, unknown>
type Widget = { widget_id: string; widget_type: string; content: Row }

const project = { dgt_dbp6bd00projectdataid: 'trend-project', dgt_projectid: 'P2', dgt_projectname: 'Trend Test' }
const DATA_DATE = '2026-12-06'
const REPORT_WEEK = 64
const addDays = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10)

// Weekly rows up to `last`. Increments deliberately disagree with the
// cumulative snapshots, so a chart that sums them shows the wrong values.
const weeks = (last: number, future: (week: number) => Row = () => ({})): Row[] =>
  Array.from({ length: last - 51 }, (_, index) => {
    const week = 52 + index, past = week <= REPORT_WEEK
    return {
      week_num: week, week_label: `W${week}`, period_end: addDays(DATA_DATE, (week - REPORT_WEEK) * 7),
      planned_pp: week === REPORT_WEEK ? null : 9, actual_pp: 9,
      planned_cumulative_pp: week === REPORT_WEEK ? 43.0254 : past ? 43.0254 - (REPORT_WEEK - week) * 1.5 : null,
      actual_cumulative_pp: week === REPORT_WEEK ? 37.0547 : past ? 37.0547 - (REPORT_WEEK - week) * 1.2 : null,
      ...(past ? {} : future(week)),
    }
  })
const planned = (week: number) => ({ planned_cumulative_pp: 43.0254 + (week - REPORT_WEEK) * 2 })
const series = [{ name: 'Planned', value_field: 'planned_pp' }, { name: 'Actual', value_field: 'actual_pp' }]

const cards = (rows: Row[], extra: Widget[] = []): Widget[] => [
  { widget_id: 'WGT-008', widget_type: 'kpi_group', content: { data_date: DATA_DATE, cards: [
    { card_id: 'cumulative_planned_progress', value: 43.0254 },
    { card_id: 'cumulative_actual_progress', value: 37.0547 },
    { card_id: 'source_reported_variance', value: -5.9707 },
  ] } },
  { widget_id: 'WGT-009', widget_type: 'grouped_bar_chart', content: { category_field: 'period_end', series, data: rows } },
  ...extra,
]
const line = (rows: Row[]): Widget[] => [{ widget_id: 'WGT-008', widget_type: 'line_chart', content: {
  category_field: 'period_end', data: rows,
  series: [{ name: 'Planned', value_field: 'planned_cumulative_pp' }, { name: 'Actual', value_field: 'actual_cumulative_pp' }],
} }]

async function open(page: Page, widgets: Widget[]): Promise<Locator> {
  const base = { report_id: 'r1', structure_id: 's1', project_id: 'P2', week_num: REPORT_WEEK, data_date: DATA_DATE }
  await page.route('https://sample.supabase.co/**', async route => {
    const table = new URL(route.request().url()).pathname.split('/').pop()!
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = route.request().headers().accept?.includes('object') ? project : [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'test_schema' }
    if (table === 'dbp6_0008_dashboard_structures') data = [{ ...base, id: 1, is_approved: true, created_at: DATA_DATE, dashboard_title: 'Trend', structure_version: '1', design_id: 'd1',
      structure_plan: { pages: [{ page_id: 'p', title: 'Progress', widgets: widgets.map((w, i) => ({ widget_id: w.widget_id, display_order: i, grid: { column_span: 12 } })) }] } }]
    if (table === 'dbp6_0008_dashboard_designs') data = [{ id: 1, design_id: 'd1', design_name: 't', design_version: '1', design_specification: { semantic_colors: { planned: { hex: '#5741DF' }, actual: { hex: '#359D78' } } } }]
    if (table === 'dbp6_0008_dashboard_widgets') data = widgets.map((w, i) => ({ ...base, id: i, widget_record_id: `w${i}`, page_id: 'p', widget_order: i, widget_id: w.widget_id, widget_type: w.widget_type,
      widget_title: w.widget_id === 'WGT-008' ? 'Cumulative Progress Comparison' : w.widget_id, widget_ast: { content: w.content } }))
    if (route.request().headers().accept?.includes('pgrst.object') && Array.isArray(data)) data = data[0] ?? null
    await route.fulfill({ json: data })
  })
  await page.goto('/?view=app&project=trend-project&schema=test_schema&tab=online_weekly_dashboard')
  const region = page.getByRole('region', { name: 'Cumulative Progress Comparison', exact: true })
  await expect(region.getByRole('group', { name: 'Cumulative progress period' })).toBeVisible()
  return region
}

const mode = (region: Locator, name: 'Weekly' | 'Monthly') => region.getByRole('button', { name, exact: true })
const handle = (region: Locator, side: 'start' | 'end') => region.getByRole('slider', { name: `Range ${side}` })
const label = (region: Locator, text: string) => region.locator('svg').getByText(text, { exact: true })
const toEnd = async (region: Locator) => { await handle(region, 'end').focus(); await region.page().keyboard.press('End') }
const hover = async (region: Locator, index: number) => {
  const target = region.locator('svg rect[fill="transparent"]').nth(index)
  await target.scrollIntoViewIfNeeded()
  await target.hover()
  return region.locator('div.pointer-events-none.absolute')
}

for (const [name, build] of [['kpi_group', cards], ['line_chart', line]] as const) test(`${name}: switch, labels and the data-date snapshot`, async ({ page }) => {
  const region = await open(page, build(weeks(80, planned)))
  await expect(mode(region, 'Monthly')).toHaveAttribute('aria-pressed', 'true')
  await expect(mode(region, 'Weekly')).toHaveAttribute('aria-pressed', 'false')
  for (const month of ['Oct 2026', 'Nov 2026', 'Dec 2026']) await expect(label(region, month)).toBeVisible()
  // December holds the 6 Dec snapshot, not a later planned week.
  for (const value of ['43.0', '37.1']) await expect(label(region, value)).toBeVisible()

  await mode(region, 'Weekly').click()
  await expect(mode(region, 'Weekly')).toHaveAttribute('aria-pressed', 'true')
  for (const week of ['W62', 'W64']) await expect(label(region, week)).toBeVisible()
  for (const value of ['43.0', '37.1']) await expect(label(region, value)).toBeVisible()
  await expect(region.getByText('W56 → W68', { exact: true })).toBeVisible()
  await expect(region.locator('svg path[fill="none"]')).toHaveCount(2)
  if (name === 'kpi_group') for (const value of ['43.03%', '37.05%']) await expect(region.getByText(value, { exact: true })).toBeVisible()
})

test('right handle reaches the last supplied period and future actuals stay blank', async ({ page }) => {
  // The generator may send actuals after the data date as zeroes or carried-forward values.
  const region = await open(page, cards(weeks(80, week => ({ ...planned(week), actual_cumulative_pp: week % 2 ? 0 : 37.0547 }))))
  await toEnd(region)
  await expect(region.getByText(/→ Mar 2027$/)).toBeVisible()
  await mode(region, 'Weekly').click()
  await toEnd(region)
  await expect(region.getByText('W56 → W80', { exact: true })).toBeVisible()
  await expect(label(region, '75.0')).toBeVisible()
  const tip = await hover(region, 24)
  await expect(tip).toContainText('Cumulative Planned Progress: 75.03')
  await expect(tip).toContainText('Cumulative Actual Progress: —')

  // Returning to Monthly re-anchors on the data date instead of reusing week indices.
  await mode(region, 'Monthly').click()
  await expect(region.getByText('Sep 2026 → Jan 2027', { exact: true })).toBeVisible()
})

test('the data-date actual stays visible when it is the first period shown', async ({ page }) => {
  const region = await open(page, cards(weeks(80, planned)))
  await mode(region, 'Weekly').click()
  await handle(region, 'start').focus()
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight')
  await expect(region.getByText('W64 → W68', { exact: true })).toBeVisible()
  await expect(label(region, '37.1')).toBeVisible()
  await expect(region.locator('svg circle')).toHaveCount(1)
})

test('without future values nothing is invented after the data date', async ({ page }) => {
  const region = await open(page, cards(weeks(64)))
  await mode(region, 'Weekly').click()
  await toEnd(region)
  await expect(region.getByText('W56 → W64', { exact: true })).toBeVisible()
})

test('a supplied schedule end extends the axis with blank periods only', async ({ page }) => {
  const region = await open(page, cards(weeks(64), [{ widget_id: 'WGT-002', widget_type: 'kpi_group', content: { components: [
    { component_id: 'project_duration', duration_bar: { segments: [{ key: 'elapsed', percent: 50 }], end_marker_label: 'Finish 30 Apr 2027' } },
  ] } }]))
  await toEnd(region)
  await expect(region.getByText(/→ Apr 2027$/)).toBeVisible()
  await mode(region, 'Weekly').click()
  await toEnd(region)
  await expect(region.getByText('W56 → W85', { exact: true })).toBeVisible()
  const tip = await hover(region, 29)
  await expect(tip).toContainText('Cumulative Planned Progress: —')
  await expect(tip).toContainText('Cumulative Actual Progress: —')
  // Both lines stop at W64: 9 of the 30 visible periods carry a value.
  await expect(region.locator('svg text[font-weight="600"]')).toHaveCount(18)
})
