import { test, expect, type Page } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

// Dense Week 56-style A3 report built entirely from mocked Supabase responses.
// Every request to the mocked Supabase host is fulfilled locally and every
// other non-local request is aborted, so no live data or webhooks are touched.

const SUPABASE = 'https://sample.supabase.co'
const project = { dgt_dbp6bd00projectdataid: 'uuid', dgt_projectid: 'P56', dgt_contractvalue: 240345678.95, dgt_projectname: 'Radiant Marina Towers, Reem Island, Abu Dhabi, UAE', dgt_projectstartdate: '2025-05-15', dgt_projectenddate: '2027-12-31' }

const photoSvg = (w: number, h: number, fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${fill}"/><path d="M0 ${h} L${w / 2} ${h / 3} L${w} ${h}Z" fill="#00000033"/></svg>`
const PHOTOS = [
  { name: 'p1.png', svg: photoSvg(1600, 900, '#8c9aa8'), date: '2026-10-06', caption: 'Level 14 slab: rebar fixing and formwork for the core walls ahead of the concrete pour scheduled for next week, including the east stair core and lift shaft openings' },
  { name: 'p2.png', svg: photoSvg(900, 1600, '#a08c70'), date: '2026-09-23', caption: 'Podium roof waterproofing primer application in progress around the drainage outlets' },
  { name: 'p3.png', svg: photoSvg(1200, 1200, '#6f8f7a'), date: '2026-10-06', caption: 'Tower crane TC-02 lifting precast stair flights to Level 13 with tag lines and exclusion zone in place' },
  { name: 'p4.png', svg: photoSvg(2000, 800, '#7c7aa8'), date: '2026-10-09', caption: 'Façade mock-up panel installed for consultant inspection; sealant colour sample awaiting approval' },
  { name: 'p5.png', svg: photoSvg(1600, 1000, '#9a7f86'), date: '2026-10-10', caption: 'Basement B2 MEP coordination: sleeves and cable tray brackets fixed before the blockwork closes the plant room' },
  { name: 'p6.png', svg: photoSvg(1000, 1500, '#7f9a99'), date: '2026-10-11', caption: 'Temporary works inspection of the hoist tie-ins at Level 12 completed by the third-party engineer' },
]

// Two dense variants: four photos and five risks (the mockup's 2 × 2 grid), and a
// heavier week with six photos and seven risks that must summarise the overflow.
type Scenario = { name: string; photos: number; risks: number }
const SCENARIOS: Scenario[] = [{ name: 'week56', photos: 4, risks: 5 }, { name: 'week56-heavy', photos: 6, risks: 7 }]

const KPI_ROWS = [
  ['block_works', 'Block Works (m²)', 31022, 32408, 1296, 3584],
  ['concrete_works', 'Concrete Works (m³)', 37915, 37937, 2525, 2232],
  ['drainage', 'Drainage (m)', 0, 1290, 960, 1286],
  ['false_ceiling', 'False Ceiling (m²)', 1324, 470, 273, 878],
  ['fcu_install', 'FCU Installation (nr)', 56, 28, 225, 297],
  ['hvac_duct', 'HVAC Works (Ductwork)', 273, 1983, 449, 112],
  ['hvac_pipe', 'HVAC Works (Pipework)', 151, 11, 112, 26],
  ['paint_wall', 'Paint & Wall Finishes (m²)', 5144, 3704, 288, 1067],
  ['plaster', 'Plaster Works (m²)', 23134, 20049, 139, 317],
  ['plumbing', 'Plumbing (m)', 1224, 1820, 0, 917],
  ['tiling', 'Tiling & Marble (m²)', 5300, 0, 1.3, 0],
  ['waterproofing', 'Waterproofing (m²)', 12241, 10941, 8.8, 4],
] as const

const TRADES = [
  ['ST', 'ST', 58, 59, '2025-06-01', '2026-11-30', '2025-06-10'], ['SW', 'Substructure Works', 57, 54, '2025-07-01', '2027-01-15', '2025-07-05'],
  ['EL', 'Electrical', 8, 8, '2026-01-10', '2027-12-01', '2026-01-20'], ['HV', 'HVAC', 10, 13, '2026-01-10', '2027-11-20', '2026-01-25'],
  ['PL', 'Plumbing', 10, 12, '2026-01-10', '2027-12-01', '2026-01-18'], ['PS', 'Plaster & Screed', 20, 20, '2026-01-01', '2027-10-15', '2026-01-12'],
  ['WD', 'WD', 100, 0, '2026-06-01', '2026-08-15', '2026-07-20'], ['MS', 'MS', 1, 0, '2026-06-01', '2027-12-01', '2026-06-20'],
  ['TL', 'Tiling', 2, 0, '2026-06-10', '2027-12-31', '2026-05-15'], ['FC', 'False Ceiling', 6, 1, '2026-06-20', '2027-11-01', '2026-05-15'],
  ['CW', 'Aluminum Curtain Walls & Composited', 4, 0, '2026-10-05', '2027-08-24', ''], ['DR', 'Drainage Works', 12, 11, '2026-07-01', '2027-04-15', '2026-07-10'],
  ['WP', 'Waterproofing Works', 20, 18, '2026-02-05', '2027-11-23', '2026-02-15'], ['FA', 'Fire Alarm Installation', 2, 0, '2026-09-22', '2027-12-01', ''],
] as const

function buildWidgets(scenario: Scenario) {
  const photos = PHOTOS.slice(0, scenario.photos)
  const kpiSeries = (kind: 'cumulative' | 'weekly') => ({
    category_field: 'kpi_key',
    series: [{ value_field: 'planned', name: kind === 'cumulative' ? 'Cumulative Planned' : 'Planned' }, { value_field: 'actual', name: kind === 'cumulative' ? 'Cumulative Actual' : 'Actual' }],
    data: KPI_ROWS.map(([key, name, cp, ca, wp, wa]) => ({ kpi_key: key, kpi_name: name, planned: kind === 'cumulative' ? cp : wp, actual: kind === 'cumulative' ? ca : wa })),
  })
  const widgets = [
    { widget_id: 'WGT-002', widget_title: 'Overall Progress Position', widget_type: 'composite', widget_ast: { content: { components: [
      { component_id: 'cumulative_planned_progress', label: 'Planned', value: 30.28, unit: '%' },
      { component_id: 'cumulative_actual_progress', label: 'Actual', value: 30.13, unit: '%' },
      { component_id: 'planned_vs_actual_variance', label: 'Variance', value: -0.15, display_value: '-0.15 pp' },
      { component_id: 'project_duration', display_value: '514 of 960 days elapsed', duration_bar: { segments: [{ key: 'elapsed', days: 514, percent: 53.5, label: 'Elapsed' }, { key: 'remaining', days: 446, percent: 46.5, label: 'Remaining' }], start_marker_label: 'Start 05-Jul-2025', data_date_marker_label: '30-Nov-2026', end_marker_label: 'Finish 20-Feb-2028' } },
    ] } } },
    { widget_id: 'WGT-003', widget_title: 'Executive Schedule Position', widget_type: 'kpi_group', widget_ast: { content: { kpis: [
      { key: 'forecast_completion_date', label: 'Forecast Completion', value: '2027-12-31' },
      { key: 'current_project_delay', label: 'Current Delay', value: 0, unit: 'days' },
      { key: 'critical_activities', label: 'Critical Activities', value: scenario.name === 'week56' ? 2257 : null, unit: 'activities', data_type: 'count', comparison_label: 'Critical activities in previous reporting week (W55)', comparison_value: 2190 },
      { key: 'schedule_status', label: 'Schedule Status', value: 'On Schedule' },
    ] } } },
    { widget_id: 'WGT-016', widget_title: 'Critical and Longest-Path Summary', widget_type: 'kpi_group', widget_ast: { content: {
      metrics: [
        { key: 'near_critical_activity_count', label: 'Near-Critical Activities', value: 1099 },
        { key: 'critical_activity_count', label: 'Critical Activities', display_value: '2,258', unit: 'activities' },
      ],
    } } },
    ...(scenario.name === 'week56' ? [
      { widget_id: 'WGT-005', widget_title: 'Overall Engineering Status', widget_type: 'composite', widget_ast: { content: {
        context_metrics: [{ key: 'total_transmittals', value: 5197 }],
        components: [{ component_type: 'donut_chart', submission_annotation: { submitted_to_datadate: 3281, overdue_not_submitted: 1663 } }],
      } } },
      { widget_id: 'WGT-006', widget_title: 'QA/QC Status', widget_type: 'composite', widget_ast: { content: {
        components: [{ component_type: 'donut_chart', content: { data: [{ status_code: 'OPN', count: 8 }, { status_code: 'CLS', count: 88 }] } }],
        summary: { open_over_14_days: 7 },
      } } },
    ] : [
      { widget_id: 'WGT-029', widget_title: 'Quality by Discipline', widget_type: 'grouped_bar_chart', widget_ast: { content: {
        totals: { closed_items_count: 88 },
        rows: [{ discipline_code: 'CIV', open_items_count: 6, overdue_items_count: 5 }, { discipline_code: 'MEP', open_items_count: 2, overdue_items_count: 2 }],
      } } },
    ]),
    { widget_id: 'WGT-031', widget_title: 'Current Manpower Summary', widget_type: 'kpi_group', widget_ast: { content: { kpis: [
      { key: 'actual_manpower', label: 'Actual Manpower', value: 1204, unit: 'workers' },
      { key: 'planned_manpower', label: 'Planned Manpower', value: 1073, unit: 'workers' },
      { key: 'manpower_variance', label: 'Manpower Variance', value: 131, unit: 'workers' },
      { key: 'manpower_variance_percent', label: 'Manpower Variance %', value: 12.2, unit: '%' },
      { key: 'actual_manhours', label: 'Actual Manhours', value: 57792, unit: 'hours' },
    ] } } },
    { widget_id: 'WGT-042', widget_title: 'Payment Status', widget_type: 'financial_status_table', widget_ast: { content: {
      columns: [{ key: 'ipc_no', label: 'IPC' }, { key: 'certified_amount', label: 'Certified amount' }],
      rows: Array.from({ length: 12 }, (_, i) => ({ ipc_no: `IPC-${i + 1}`, certified_amount: 9194955.66 })),
      column_totals: { certified_amount: 110339467.95 },
    } } },
    { widget_id: 'WGT-043', widget_title: 'Variation Status', widget_type: 'financial_status_table', widget_ast: { content: {
      columns: [{ key: 'vo_no', label: 'VO' }, { key: 'approved_value', label: 'Approved value' }],
      rows: [{ vo_no: 'VO-01', approved_value: 0 }],
    } } },
    { widget_id: 'WGT-046', widget_title: 'Safety Performance Trend', widget_type: 'line_chart', widget_ast: { content: { data: [], current_snapshot: { metrics: {
      ltifr: { ytd: 0, inception: 0 }, trcf: { ytd: 0.09, inception: 0.11 }, fatalities: { ytd: 0, inception: 0 }, lta: { ytd: 1, inception: scenario.name === 'week56' ? 2 : '—' },
      lost_time_injuries: { ytd: 0, inception: 0 }, manhours_without_lti: { ytd: 1131928, inception: 2153400 },
      total_manhours_worked: { ytd: 1131928, inception: 2153400 }, total_reportable_cases: { ytd: 1, inception: 1 },
    } } } } },
    { widget_id: 'WGT-051', widget_title: 'Authority Handover Readiness', widget_type: 'kpi_group', widget_ast: { content: { kpis: [
      { kpi_id: 'total_prerequisite_approvals', label: 'Total prerequisite approvals', value: 12, unit: 'approvals' },
      { kpi_id: 'approved', label: 'Approved', value: 0, unit: 'approvals' },
      { kpi_id: 'approved_with_conditions', label: 'Approved with conditions', value: 0, unit: 'approvals' },
      { kpi_id: 'outstanding', label: 'Outstanding', value: 12, unit: 'approvals' },
      { kpi_id: 'overdue', label: 'Overdue', value: 3, unit: 'approvals' },
    ] } } },
    { widget_id: 'WGT-014', widget_title: 'Trade Schedule Comparison', widget_type: 'trade_schedule_gantt', widget_ast: { content: {
      time_axis: { start: '2025-05-15', end: '2027-12-31' },
      data: [...TRADES, ['UNASSIGNED', 'Unassigned', 0, 0, '2026-03-01', '2027-01-01', ''] as const].map(([code, name, planned, actual, plannedStart, plannedFinish, actualStart]) => code === 'ST'
        ? { trade_code: code, trade_name: name, planned: { start: plannedStart, finish: plannedFinish, cumulative_percent_complete: planned }, actual: { start: actualStart, cumulative_percent_complete: actual } }
        : { trade_code: code, trade_name: name, trade_label: name, planned_start: plannedStart, planned_finish: plannedFinish, actual_start: actualStart, trade_cumulative_planned_percent_complete: planned, trade_cumulative_actual_percent_complete: actual }),
    } } },
    { widget_id: 'WGT-013', widget_title: 'Progress by Phase', widget_type: 'data_table', widget_ast: { content: {
      columns: [{ key: 'phase', label: 'Phase' }, { key: 'planned', label: 'Planned Progress %' }, { key: 'actual', label: 'Actual Progress %' }],
      rows: [['AUH', 41.2, 38.7], ['CN', 33.5, 33.9], ['EN', 71.8, 69.4], ['FTC', 0, 0], ['GN', 52.0, 52.0], ['HO', 0, 0], ['  Unassigned  ', 90, 80]].map(([phase, planned, actual]) => ({ phase, planned, actual })),
    } } },
    { widget_id: 'WGT-009', widget_title: 'Weekly Planned vs Actual Progress', widget_type: 'grouped_bar_chart', widget_ast: { content: {
      category_field: 'week_label', series: [{ value_field: 'planned', name: 'Weekly Planned Progress' }, { value_field: 'actual', name: 'Weekly Actual Progress' }],
      data: [[1.3, 0.3], [1.7, 0.2], [1.0, 0.2], [1.1, 0], [1.2, 0.5], [1.3, 0.6], [1.2, 1.4], [1.0, 0], [1.0, 1.9]].map(([planned, actual], i) => ({ week_label: `W${48 + i}`, planned, actual })),
    } } },
    { widget_id: 'WGT-025', widget_title: 'Engineering Submissions Status', widget_type: 'hierarchical_table', widget_ast: { content: { rows: [
      ['PRQ', 'Prequalification', 87, 85], ['DWG', 'Shop Drawings', 4714, 2897], ['MAT', 'Material Submittals', 276, 183], ['MST', 'Method Statements', 116, 116], ['UNASSIGNED', 'UNASSIGNED', 4, 0],
    ].map(([code, label, total, submitted]) => ({ row_id: `transmittal_type:${code}`, row_type: 'transmittal_type', label, total_transmittals: total, A: Math.round(Number(submitted) * 0.5), B: Math.round(Number(submitted) * 0.3), C: Math.round(Number(submitted) * 0.1), D: 0, UR: Number(submitted) - Math.round(Number(submitted) * 0.5) - Math.round(Number(submitted) * 0.3) - Math.round(Number(submitted) * 0.1) })) } } },
    { widget_id: 'WGT-032', widget_title: 'Manpower by Resource', widget_type: 'grouped_bar_chart', widget_ast: { content: {
      data: [['Steel Fixer', 149, 380], ['General Helper', 229, 196], ['Plaster Mason', 109, 144], ['Plaster Helper', 66, 88], ['Plumbers', 48, 92], ['Electrician', 98, 8], ['Painter', 85, 20], ['AC Technician', 32, 62], ['Carpenter', 22, 56], ['Scaffolder', 40, 51], ['Mason', 75, 69]]
        .map(([resource_name, planned_manpower, actual_manpower]) => ({ resource_name, planned_manpower, actual_manpower })),
    } } },
    { widget_id: 'WGT-039', widget_title: 'Cumulative Planned vs Actual KPI Quantity', widget_type: 'grouped_bar_chart', widget_ast: { content: kpiSeries('cumulative') } },
    { widget_id: 'WGT-040', widget_title: 'Weekly Planned vs Actual KPI Quantity', widget_type: 'grouped_bar_chart', widget_ast: { content: kpiSeries('weekly') } },
    { widget_id: 'WGT-021', widget_title: 'Key Risks & Areas of Concern', widget_type: 'exception_table', widget_ast: { metadata: { ai_generated: true }, content: {
      columns: [{ key: 'activity_name', label: 'Activity' }, { key: 'description', label: 'Description' }],
      rows: [
        ['Wet Area Waterproofing – surface preparation and application of primer coat', 'Manpower 1,073.0412, deviation 12.2045%, planned manhours 51,505.9762.'],
        ['Fix Flush Tanks', 'Not started – Mechanical Works, 2nd Fix; total float 72 days.'],
        ['Installation of GRP Lining', 'Not started – Condensation Water Tank; total float 287.99 days.'],
        ['Installation of Access Hatch', 'Not started – Condensation Water Tank; total float 310.99 days.'],
        ['Façade bracket procurement', 'Supplier lead time extended by three weeks; mitigation via second fabricator under review.'],
        ['Chiller delivery', 'Shipping slot moved; delivery now forecast two weeks after the planned rigging window for the roof plant.'],
        ['Authority inspection booking', 'Civil Defence inspection slots for the podium are not yet confirmed for the planned date.'],
      ].slice(0, scenario.risks).map(([activity_name, description]) => ({ activity_name, description })),
    } } },
    { widget_id: 'WGT-044', widget_title: 'Progress Photographs', widget_type: 'photo_gallery', widget_ast: { content: {
      photos: photos.map((photo, i) => ({ photo_url: `${SUPABASE}/storage/v1/object/public/photos/${photo.name}?token=t${i}`, photo_date: photo.date, caption_or_description: i >= 3 ? photo.caption : `Stored caption ${i + 1}` })),
    } } },
  ].map((w, index) => ({ ...w, widget_record_id: `w${index}`, structure_id: 's56', page_id: 'p', widget_order: index }))
  const cumulative = widgets.find(w => w.widget_id === 'WGT-039')!
  return [...widgets, { ...cumulative, widget_id: 'WGT-038', widget_title: 'KPI selection', widget_record_id: 'w38' }]
}

async function mockSupabase(page: Page, scenario: Scenario, includeEarlierWeek = false) {
  const widgets = buildWidgets(scenario).map(widget => ({ ...widget, structure_id: ['WGT-005', 'WGT-006', 'WGT-025', 'WGT-029'].includes(widget.widget_id) ? 'old-s56' : 's56' }))
  const structure = {
    structure_id: 's56', project_id: 'P56', report_id: 'r56', week_num: 56, data_date: '2026-10-11',
    dashboard_title: 'Radiant Marina Towers, Reem Island, Abu Dhabi, UAE', design_id: 'd', is_approved: true, processing_status: 'completed',
    structure_plan: { pages: [{ page_id: 'p', title: 'Progress', widgets: widgets.map(w => ({ widget_id: w.widget_id })) }] },
    a3_layout: {
      dashboard_context: { week_num: 56, data_date: '2026-10-11', dashboard_title: 'Radiant Marina Towers, Reem Island, Abu Dhabi, UAE', report_type: 'Weekly Progress Report', reporting_period_start: '2026-10-05', reporting_period_end: '2026-10-11', project_start_date: '2025-05-15', project_finish_date: '2027-12-31' },
      layout: { regions: widgets.map((w, i) => ({ region_id: `r${i}`, title: w.widget_title, widget_ids: [w.widget_id], column_span: 4, row_span: 1, region_order: i })) },
    },
  }
  const earlier = {
    ...structure, structure_id: 's55', report_id: 'r55', week_num: 55, data_date: '2026-10-04',
    a3_layout: { ...structure.a3_layout, dashboard_context: {
      ...structure.a3_layout.dashboard_context, week_num: 55, data_date: '2026-10-04',
      reporting_period_start: '2026-09-28', reporting_period_end: '2026-10-04',
    } },
  }
  await page.route(url => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url.toString()) && !url.toString().startsWith(SUPABASE), route => route.abort())
  await page.route(`${SUPABASE}/**`, async route => {
    const req = route.request(), url = new URL(req.url())
    if (req.method() === 'POST' && url.pathname === '/storage/v1/object/list/weekly-report-appendix') {
      await route.fulfill({ json: [] })
      return
    }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') { await route.abort(); return }
    const photo = PHOTOS.find(p => url.pathname.endsWith(`/${p.name}`))
    if (photo) { await route.fulfill({ contentType: 'image/svg+xml', body: photo.svg }); return }
    const table = url.pathname.split('/').pop()
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = req.headers().accept?.includes('object') ? project : [project]
    if (table === 'p6forms_photoupload') data = PHOTOS.slice(0, 3).map(p => ({ imageurl: `${SUPABASE}/storage/v1/object/public/photos/${p.name}`, description: p.caption }))
    if (table === 'dbp6_0015_trades') data = [{ dgt_tradecode: 'WD', dgt_tradename: 'Wooden Doors & Joinery' }]
    if (table === 'p6_project_mapping') data = { schema_name: 'test_schema' }
    if (table === 'dbp6_0008_dashboard_structures') {
      const structures = includeEarlierWeek ? [structure, earlier] : [structure]
      const id = url.searchParams.get('structure_id')
      data = id ? structures.filter(row => id === `eq.${row.structure_id}`) : structures
    }
    if (table === 'dbp6_0008_dashboard_widgets') {
      if (url.searchParams.has('structure_id')) {
        data = widgets.filter(widget => url.searchParams.get('structure_id') === `eq.${widget.structure_id}`)
      } else {
        expect(url.searchParams.get('project_id')).toBe('eq.P56')
        expect(includeEarlierWeek ? ['eq.r56', 'eq.r55'] : ['eq.r56']).toContain(url.searchParams.get('report_id'))
        data = widgets
      }
    }
    if (table === 'dbp6_0008_dashboard_designs') data = [{ design_id: 'd', design_specification: {} }]
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) })
  })
}

for (const scenario of SCENARIOS) test(`dense ${scenario.name} A3 preview and PDF`, async ({ page }, info) => {
  test.setTimeout(120_000)
  const outDir = path.join(process.env.A3_ARTIFACT_DIR ?? info.outputPath(), scenario.name)
  mkdirSync(outDir, { recursive: true })
  await mockSupabase(page, scenario)
  await page.setViewportSize({ width: 1920, height: 1080 })

  // Make selections on the online dashboard; they must carry into the A3 sheet.
  await page.goto('/?view=app&project=uuid&schema=test_schema&tab=online_weekly_dashboard')
  await page.getByRole('button', { name: 'Plumbing (m)', exact: true }).first().click()
  await page.getByRole('button', { name: 'EL', exact: true }).click()
  await page.getByRole('button', { name: 'TL', exact: true }).click()
  if (scenario.name === 'week56-heavy') {
    await page.evaluate(codes => localStorage.setItem('bolt-dashboard:test_schema:P56:trades', JSON.stringify(codes)), [...TRADES.map(([code]) => code), 'UNASSIGNED'])
  }

  await page.goto('/?view=app&project=uuid&schema=test_schema&tab=weekly_dashboard')
  const screen = page.locator('.a3-screen-page')
  await expect(screen.locator('.a3-sheet')).toBeVisible()
  await expect(screen.locator('.a3m-photo-grid img')).toHaveCount(scenario.photos)
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.a3-screen-page img')].every(img => img.complete))
  await page.waitForTimeout(500)
  await page.setViewportSize({ width: 1920, height: 1500 })
  await page.waitForTimeout(300)
  await screen.screenshot({ path: path.join(outDir, 'a3-preview.png') })
  await page.setViewportSize({ width: 1920, height: 1080 })

  await checkSheet(page, '.a3-screen-page .a3-sheet', scenario)

  await page.emulateMedia({ media: 'print' })
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  await expect(page.locator('.a3-print-sheet .a3-sheet')).toBeVisible()
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.a3-print-sheet img')].every(img => img.complete))
  await page.waitForTimeout(600)
  await checkSheet(page, '.a3-print-sheet .a3-sheet', scenario)
  const pdfPath = path.join(outDir, 'a3.pdf')
  await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true })
  const pdf = await createRequire(import.meta.url)('pdf-parse')(readFileSync(pdfPath))
  expect(pdf.numpages).toBe(1)
  expect(pdf.text).toMatch(/Weekly Progress Report\s*-\s*Week 56\s*-\s*As of 11 Oct 2026/)
  expect(pdf.text).not.toMatch(/unassigned/i)
  // pdf-parse drops some punctuation and spaces out rotated axis labels, so compare letters and digits only.
  const plain = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, '')
  const pdfText = plain(pdf.text)
  if (scenario.name === 'week56-heavy') {
    for (const [, name] of TRADES.slice(10)) expect(pdfText).toContain(plain(name))
  }
  for (const photo of PHOTOS.slice(0, scenario.photos)) expect(pdfText).toContain(plain(photo.caption))
  expect(pdfText).toContain(plain(`3,281 of ${scenario.name === 'week56' ? '5,197' : '5,193'} submitted`))
  expect(pdfText).toContain(plain(scenario.name === 'week56' ? '2,257 activities' : '2,258 activities'))
  expect(pdfText).toContain(plain('Block Works (m²)'))
  expect(pdf.text).toContain('1,073')
  expect(pdf.text).not.toContain('1,073.04')
  expect(pdf.text).toContain('12.20%')
  expect(pdf.text).toContain('51,506')
  expect(pdf.text).not.toContain('51,505.98')
  expect(pdf.text).toMatch(/Contract value:\s*240,345,678.95/i)
  expect(pdf.text).not.toContain('12.2045%')
  expect(pdfText).not.toContain(plain('Plumbing (m)'))
  expect(pdfText).toContain(plain('Engineering Submissions Status by Transmittal Type'))
  if (scenario.risks > 5) expect(pdfText).toContain(plain(`4 of ${scenario.risks} items`))
})

test('Print report exports the selected online week and all selected trades on one A3 page', async ({ page }, info) => {
  await mockSupabase(page, SCENARIOS[0], true)
  const pdfPath = info.outputPath('online-a3.pdf')
  await page.exposeBinding('captureA3Print', async () => {
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('.bolt-dashboard')).toBeHidden()
    await expect(page.locator('.a3-print-sheet .a3-sheet')).toBeVisible()
    await expect(page.locator('.a3-print-sheet .a3m-weekly').getByText(/^W\d+$/))
      .toHaveText(Array.from({ length: 9 }, (_, i) => `W${49 + i}`))
    await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true })
    await page.emulateMedia({ media: 'screen' })
  })
  await page.addInitScript(() => {
    window.print = () => (window as unknown as { captureA3Print: () => Promise<void> }).captureA3Print()
  })
  await page.goto('/?view=app&project=uuid&schema=test_schema&tab=online_weekly_dashboard')
  await page.getByRole('button', { name: 'Show navigation', exact: true }).click()
  await expect(page.getByRole('button', { name: 'A3 Dashboard', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Hide navigation', exact: true }).click()
  await page.getByLabel('Select reporting week').selectOption('s55')
  await page.getByRole('button', { name: 'Plumbing (m)', exact: true }).first().click()
  for (const code of ['SW', 'DR', 'WP', 'FA', 'UNASSIGNED']) {
    await page.getByRole('button', { name: code, exact: true }).click()
  }
  await page.getByRole('button', { name: 'Print report', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Print report', exact: true })).toBeEnabled({ timeout: 15000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByLabel('Select reporting week')).toHaveValue('s55')
  await expect(page).toHaveURL(/tab=online_weekly_dashboard/)
  const pdfBytes = readFileSync(pdfPath)
  const pdf = await createRequire(import.meta.url)('pdf-parse')(pdfBytes)
  expect(pdf.numpages).toBe(1)
  expect(pdf.text).toMatch(/Weekly Progress Report\s*-\s*Week 55\s*-\s*As of 04 Oct 2026/)
  expect(pdf.text).not.toMatch(/unassigned/i)
  expect(pdf.text).toMatch(/Week\s*55/i)
  expect(pdf.text).toMatch(/As of 04 Oct 2026/i)
  expect(pdf.text).not.toMatch(/Week\s*56/i)
  const compactPdfText = pdf.text.replace(/\s/g, '')
  expect(compactPdfText).toContain('EngineeringSubmissionsStatusbyTransmittalType')
  expect(compactPdfText).not.toContain('Plumbing(m)')
  for (const [, name] of TRADES.slice(10)) expect(compactPdfText).toContain(name.replace(/\s/g, ''))
  expect(compactPdfText).toContain('SubstructureWorks')
  expect(pdfBytes.toString('latin1')).toMatch(/\/MediaBox\s*\[0 0 119[01](?:\.\d+)? 84[12](?:\.\d+)?\]/)
})

// Every panel must hold its content: no overflowing or clipped bodies, captions
// fully visible, equal thumbnails, both KPI charts filtered, deselected trades gone.
async function checkSheet(page: Page, selector: string, scenario: Scenario) {
  const report = await page.locator(selector).evaluate(sheet => {
    const problems: string[] = []
    const bounds = sheet.getBoundingClientRect()
    for (const region of sheet.querySelectorAll<HTMLElement>('[data-report-region]')) {
      const box = region.getBoundingClientRect()
      if (box.bottom > bounds.bottom + 1 || box.right > bounds.right + 1) problems.push(`region outside sheet: ${region.dataset.reportRegion}`)
      const bodies = [region, ...region.querySelectorAll<HTMLElement>('.a3m-card-body, .a3m-trade-list, figcaption, .a3m-tile-value')]
      for (const body of bodies) {
        if (body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1) {
          problems.push(`clipped content in ${region.dataset.reportRegion}: ${body.className || body.tagName} ${body.scrollWidth}x${body.scrollHeight} > ${body.clientWidth}x${body.clientHeight}`)
        }
      }
    }
    const regions = [...sheet.querySelectorAll<HTMLElement>('[data-report-region]')].map(r => ({ id: r.dataset.reportRegion, box: r.getBoundingClientRect() }))
    for (let i = 0; i < regions.length; i++) for (let j = i + 1; j < regions.length; j++) {
      const a = regions[i].box, b = regions[j].box
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) problems.push(`overlap ${regions[i].id} / ${regions[j].id}`)
    }
    const photoHeights = [...sheet.querySelectorAll('.a3m-photo-grid img')].map(img => Math.round(img.getBoundingClientRect().height))
    if (new Set(photoHeights).size !== 1) problems.push(`unequal thumbnails ${photoHeights.join(',')}`)
    const captions = [...sheet.querySelectorAll('.a3m-photo-caption')].map(caption => caption.textContent ?? '')
    const kpiCards = [...sheet.querySelectorAll('.a3m-kpi-card')]
    const kpiCharts = kpiCards.map(card => card.textContent ?? '')
    const kpiCategories = kpiCards.map(card => [...card.querySelectorAll('.recharts-xAxis .recharts-cartesian-axis-tick')].map(tick => tick.textContent))
    const kpiBars = kpiCards.map(card => card.querySelectorAll('.recharts-bar-rectangle').length)
    const detailBand = sheet.querySelector('.a3m-band-detail')?.getBoundingClientRect()
    const tradeCard = sheet.querySelector('.a3m-trade-card')?.getBoundingClientRect()
    if (detailBand && tradeCard && tradeCard.width / detailBand.width < 0.30) problems.push('trade panel too narrow')
    const trades = [...sheet.querySelectorAll('.a3m-trade-name')].map(name => name.textContent)
    const tradeTrack = sheet.querySelector('.a3m-trade-line i')?.getBoundingClientRect()
    if (tradeTrack && tradeCard && tradeTrack.width / tradeCard.width < 0.36) problems.push('trade progress bars too narrow')
    const tradeLegend = sheet.querySelector('.a3m-trades .a3m-legend')
    if (tradeLegend?.textContent?.includes('Data date')) problems.push('trade legend shows a data-date label')
    if (!sheet.querySelector('.a3m-trade-dd')) problems.push('trade bars are missing the reference line')
    const firstTrade = sheet.querySelector('.a3m-trade-row')
    const tradeDates = [...(firstTrade?.querySelectorAll('.a3m-trade-dates') ?? [])].map(date => date.textContent)
    const dateHeadings = [...sheet.querySelectorAll('.a3m-trade-head .a3m-trade-start, .a3m-trade-head .a3m-trade-finish')]
      .map(heading => heading.textContent)
    for (const row of sheet.querySelectorAll('.a3m-trade-row')) {
      const dates = [...row.querySelectorAll<HTMLElement>('.a3m-trade-dates')]
      if (dates.some(date => date.scrollWidth > date.clientWidth + 1)) problems.push('planned date text overflows')
      const [start, finish] = dates.map(date => date.getBoundingClientRect())
      if (!start || !finish || start.right >= finish.left || Math.abs(start.top - finish.top) > 1) {
        problems.push('planned dates are not in separate aligned columns')
      }
    }
    if (/unassigned/i.test(sheet.textContent ?? '')) problems.push('unassigned entry shown')
    const tradeId = sheet.querySelector('.a3m-trade-card .a3m-widget-id')?.textContent
    const weeklyTicks = [...sheet.querySelectorAll('.a3m-weekly svg text')].map(tick => tick.textContent).filter(text => /^W\d+$/.test(text ?? ''))
    const weeklyLabels = [...sheet.querySelectorAll('.a3m-weekly .recharts-label-list text')].map(label => label.textContent)
    const phases = [...sheet.querySelectorAll('.a3m-phase tbody tr td:first-child')].map(cell => cell.textContent)
    const durationMarker = sheet.querySelector('.a3m-duration-axis span:nth-child(2)')?.textContent
    for (const box of sheet.querySelectorAll('.a3m-card, .a3m-tile, .a3m-risk-list li')) {
      const style = getComputedStyle(box)
      if (style.borderLeftWidth !== style.borderRightWidth || style.borderTopWidth !== style.borderBottomWidth) {
        problems.push('one-sided widget accent')
      }
    }
    const stars = [...sheet.querySelectorAll('.a3-ai-indicator')].map(star => star.closest('[data-report-region]')?.getAttribute('data-report-region'))
    const track = sheet.querySelector('.a3m-duration i')?.getBoundingClientRect()
    const fill = sheet.querySelector('.a3m-duration i b')?.getBoundingClientRect()
    const durationShare = track && fill ? Math.round(fill.width / track.width * 1000) / 10 : 0
    const tileText = (id: string) => (sheet.querySelector<HTMLElement>(`[data-report-region="${id}"]`)?.innerText ?? '').replace(/\s+/g, ' ').trim()
    const tiles = Object.fromEntries(['tile-engineering', 'tile-quality', 'tile-safety', 'tile-critical'].map(id => [id, tileText(id)]))
    const handoverCards = [...sheet.querySelectorAll('[data-report-region="tile-handover"] .a3m-kpi-mini')].map(card => card.textContent?.replace(/\s+/g, ' ').trim())
    return { problems, captions, kpiCharts, kpiCategories, kpiBars, trades, tradeDates, dateHeadings, tradeId, phases, weeklyTicks, weeklyLabels, durationMarker, stars, durationShare, handoverCards, tiles }
  })
  expect(report.problems).toEqual([])
  expect(report.captions).toHaveLength(scenario.photos)
  expect(report.captions.every(caption => caption.length > 20 && caption !== 'Caption unavailable')).toBe(true)
  expect(report.kpiCharts).toHaveLength(2)
  for (const chart of report.kpiCharts) {
    expect(chart).toContain('Block Works')
    expect(chart).not.toContain('Plumbing (m)')
    expect(chart).toContain('Showing 8 of 11 KPIs')
  }
  expect(report.trades).toEqual(scenario.name === 'week56'
    ? ['Structural Works', 'Masonry Block Works', 'Plaster & Screed', 'Plumbing', 'False Ceiling', 'Aluminum Curtain Walls & Composited', 'Wooden Doors & Joinery', 'HVAC']
    : ['Structural Works', ...TRADES.slice(1).map(([code, name]) => code === 'WD' ? 'Wooden Doors & Joinery' : code === 'MS' ? 'Masonry Block Works' : name)])
  expect(report.kpiCategories[0]).toHaveLength(8)
  expect(report.kpiCategories[1]).toEqual(report.kpiCategories[0])
  expect(report.kpiBars.every(count => count > 0 && count <= 16)).toBe(true)
  expect(report.dateHeadings).toEqual(['Planned start', 'Planned finish'])
  expect(report.tradeDates).toEqual(['1 Jun 25', '30 Nov 26'])
  expect(report.tradeId).toBe('WGT-014')
  expect(report.weeklyTicks).toEqual(Array.from({ length: 9 }, (_, i) => `W${50 + i}`))
  expect(report.weeklyLabels).toContain('1.20')
  expect(report.weeklyLabels.filter(Boolean).every(label => /^\d+\.\d{2}$/.test(label ?? ''))).toBe(true)
  expect(report.phases).toEqual(['General', 'Engineering', 'Construction', 'Handover', 'Authorities', 'Testing & Commissioning'])
  expect(report.durationMarker).toMatch(/^As of 11 Oct 2026$/)
  expect(report.stars).toEqual(['risks'])
  expect(report.durationShare).toBeCloseTo(53.5, 0)
  expect(report.handoverCards).toEqual(['Total prerequisite approvals12 approvals', 'Approved0 approvals', 'Approved with conditions0 approvals', 'Outstanding12 approvals', 'Overdue3 approvals'])
  expect(report.tiles).toEqual({
    'tile-engineering': `OVERALL ENGINEERING ${scenario.name === 'week56' ? 'WGT-005' : 'WGT-025'} 3,281 of ${scenario.name === 'week56' ? '5,197' : '5,193'} submitted${scenario.name === 'week56' ? ' 1,663 overdue not submitted' : ''} Transmittal submissions to data date`,
    'tile-quality': `OVERALL QUALITY ${scenario.name === 'week56' ? 'WGT-006' : 'WGT-029'} 8 open items 88 closed 7 open > 14 days`,
    'tile-safety': `OVERALL SAFETY WGT-046 0 LTI / ${scenario.name === 'week56' ? 2 : 0} LTA 1 reportable cases LTIFR 0 · TRCF 0.11 · Safe man-hours: 1,131,928 hours`,
    'tile-critical': scenario.name === 'week56'
      ? 'CRITICAL ACTIVITIES WGT-003 2,257 activities Critical activities in previous reporting week (W55): 2,190'
      : 'CRITICAL ACTIVITIES WGT-016 2,258 activities',
  })
}
