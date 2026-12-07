import { test, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

test('A3 reflects dashboard pills and prints captions on one landscape sheet', async ({ page }, info) => {
  const project = { dgt_dbp6bd00projectdataid: 'uuid', dgt_projectid: 'P2', dgt_projectname: 'Test' }
  const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect width="100" height="80" fill="orange"/></svg>')
  const kpiRows = ['Concrete', 'Plumbing', 'Electrical work', 'Blockwork', 'Painting', 'Glass installation']
    .map((kpi, index) => ({ kpi_key: kpi.toLowerCase(), kpi_name: kpi, actual: 10 + index, planned: 16 + index }))
  const series = [{ value_field: 'planned', name: 'Planned' }, { value_field: 'actual', name: 'Actual' }]
  const widgets = [
    { widget_id: 'WGT-014', widget_title: 'Trade Schedule Comparison', widget_type: 'trade_schedule_gantt', widget_ast: { content: { time_axis: { start: '2026-01-01', end: '2026-12-31' }, data: [{ trade_code: 'ST', trade_label: 'Structure', trade_cumulative_planned_percent_complete: 58.2, trade_cumulative_actual_percent_complete: 59.8 }, { trade_code: 'EL', trade_label: 'Electrical', trade_cumulative_actual_percent_complete: 22 }] } } },
    { widget_id: 'WGT-044', widget_title: 'Progress Photographs', widget_type: 'photo_gallery', widget_ast: { content: { photos: Array.from({ length: 5 }, (_, index) => ({ photo_url: index === 0 ? 'https://sample.supabase.co/photo.png?sig=example' : image, caption_or_description: `Photo ${index + 1}` })) } } },
    { widget_id: 'WGT-039', widget_title: 'Cumulative KPIs', widget_type: 'grouped_bar_chart', widget_ast: { content: {
      category_field: 'kpi_key', series: [{ value_field: 'actual', name: 'Actual' }],
      data: kpiRows,
    } } },
    { widget_id: 'WGT-021', widget_title: 'Key Risks', widget_type: 'exception_table', widget_ast: { metadata: { ai_generated: true }, content: {
      columns: [{ key: 'activity_name' }, { key: 'description' }],
      rows: Array.from({ length: 6 }, (_, index) => ({
        activity_name: `Cladding procurement ${index + 1}`,
        description: 'Track material approvals and coordinate delivery with the installer ahead of the revised programme.',
      })),
    } } },
    { widget_id: 'WGT-002', widget_title: 'Overall progress', widget_type: 'kpi_group', widget_ast: { content: {
      kpis: [{ key: 'cumulative_planned_progress', value: 30.28 }, { key: 'cumulative_actual_progress', value: 30.13 }],
    } } },
    { widget_id: 'WGT-003', widget_title: 'Schedule Position', widget_type: 'kpi_group', widget_ast: { content: {
      kpis: [{ label: 'Forecast Completion', value: '2027-12-31' }, { label: 'Project Delay', value: 0, unit: 'days' }, { label: 'Schedule Status', value: 'On Schedule' }],
    } } },
    { widget_id: 'WGT-005', widget_title: 'Overall Engineering Status', widget_type: 'composite', widget_ast: { content: {
      kpis: [{ key: 'total_transmittals', value: 5197 }, { key: 'submitted_to_datadate', value: 3281 }, { key: 'overdue_not_submitted', value: 1663 }],
    } } },
    { widget_id: 'WGT-042', widget_title: 'Payment Status', widget_type: 'financial_status_table', widget_ast: { content: {
      columns: [{ key: 'certified_amount', label: 'Certified amount' }],
      rows: Array.from({ length: 12 }, () => ({ certified_amount: 2000 })),
      column_totals: { certified_amount: 24000 },
    } } },
    { widget_id: 'WGT-051', widget_title: 'Authority Handover Readiness', widget_type: 'kpi_group', widget_ast: { content: {
      kpis: ['Prerequisite approvals', 'Approved', 'Approved with conditions', 'Outstanding', 'Overdue']
        .map((label, value) => ({ label, value, unit: 'count' })),
    } } },
    { widget_id: 'WGT-043', widget_title: 'Variation Status', widget_type: 'financial_status_table', widget_ast: { content: {
      rows: [{ approved_value: 0, status: 1 }],
    } } },
    { widget_id: 'WGT-031', widget_title: 'Current Manpower Summary', widget_type: 'kpi_group', widget_ast: { content: {
      kpis: ['Actual Manpower', 'Planned Manpower', 'Manpower Variance', 'Manpower Variance %', 'Actual Manhours', 'Planned Manhours']
        .map((label, index) => ({ label, value: 1204 - index * 131, unit: 'workers' })),
    } } },
    { widget_id: 'WGT-046', widget_title: 'Safety Performance Indicators', widget_type: 'kpi_group', widget_ast: { content: {
      sections: [{ cards: ['Lost Time Injuries', 'Total Reportable Cases', 'Fatalities', 'Medical Treatment', 'Total Man-Hours', 'First Aid']
        .map(label => ({ label, value: 0 })) }],
    } } },
    { widget_id: 'WGT-017', widget_title: 'Critical Activities', widget_type: 'data_table', widget_ast: { content: {
      rows: Array.from({ length: 6 }, (_, index) => ({
        activity_id: `RM-CN-07F-AP-E1-${157 + index}`, activity_name: 'Mechanical installation and testing', forecast_start: '2026-09-09',
      })),
    } } },
    { widget_id: 'WGT-013', widget_title: 'Progress by Phase', widget_type: 'data_table', widget_ast: { content: {
      rows: ['AUH', 'CN', 'EN', 'FTC', 'GN', 'HO'].map(phase => ({ phase, planned: 50, actual: 45 })),
    } } },
    { widget_id: 'WGT-009', widget_title: 'Weekly Planned vs Actual Progress', widget_type: 'grouped_bar_chart', widget_ast: { content: {
      category_field: 'week_label', data: Array.from({ length: 9 }, (_, index) => ({ week_label: `W${48 + index}`, planned: index, actual: index + 1 })), series,
    } } },
    { widget_id: 'WGT-025', widget_title: 'Engineering Submissions', widget_type: 'hierarchical_table', widget_ast: { content: {
      rows: ['Shop Drawings', 'Material Submittals', 'Prequalification', 'Method Statements'].map(label => ({
        label, row_type: 'transmittal_type', total_transmittals: 1000, A: 300, B: 200, C: 100, D: 50, UR: 50,
      })),
    } } },
    { widget_id: 'WGT-032', widget_title: 'Manpower by Resource', widget_type: 'grouped_bar_chart', widget_ast: { content: {
      data: Array.from({ length: 14 }, (_, index) => ({ resource_name: `Resource ${index + 1}`, planned_manpower: 40 + index, actual_manpower: 35 + index })),
    } } },
    { widget_id: 'WGT-040', widget_title: 'Weekly KPIs', widget_type: 'grouped_bar_chart', widget_ast: { content: {
      category_field: 'kpi_key', data: kpiRows, series,
    } } },
  ].map((w, index) => ({ ...w, widget_record_id: `w${index}`, structure_id: 's', page_id: 'p', widget_order: index }))
  for (const id of ['WGT-011', 'WGT-012', 'WGT-036', 'WGT-037']) widgets.push({ widget_id: id, widget_title: `Hidden ${id}`, widget_type: 'kpi_group', widget_ast: { content: {} }, widget_record_id: id, structure_id: 's', page_id: 'p', widget_order: 9 } as typeof widgets[number])
  const cumulative = widgets.find(widget => widget.widget_id === 'WGT-039')!
  const dashboardWidgets = [...widgets, { ...cumulative, widget_id: 'WGT-038', widget_title: 'KPI selection' }]
  const structure = { structure_id: 's', project_id: 'P2', report_id: 'r', week_num: 56, data_date: '2026-10-12', dashboard_title: 'A3 regression', design_id: 'd', is_approved: true, structure_plan: { pages: [{ page_id: 'p', title: 'Progress', widgets: dashboardWidgets.map(widget => ({ widget_id: widget.widget_id })) }] }, a3_layout: { layout: { regions: widgets.map((w, index) => ({ region_id: `region${index}`, title: w.widget_title, widget_ids: [w.widget_id], column_span: 6, row_span: 2, region_order: index })) } } }
  await page.route('https://sample.supabase.co/**', async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split('/').pop()
    if (table === 'photo.png') {
      await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect width="100" height="80" fill="orange"/></svg>' })
      return
    }
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = req.headers().accept?.includes('object') ? project : [project]
    if (table === 'p6forms_photoupload') data = [{ imageurl: 'https://sample.supabase.co/photo.png', description: 'Updated site caption' }]
    if (table === 'p6_project_mapping') data = { schema_name: 'test_schema' }
    if (table === 'dbp6_0008_dashboard_structures') data = [structure]
    if (table === 'dbp6_0008_dashboard_widgets') data = url.searchParams.has('report_id') ? dashboardWidgets : widgets
    if (table === 'dbp6_0008_dashboard_designs') data = [{ design_id: 'd', design_specification: {} }]
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) })
  })
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/?view=app&project=uuid&schema=test_schema&tab=online_weekly_dashboard')
  await page.getByRole('button', { name: 'Plumbing', exact: true }).click()
  await page.getByRole('button', { name: 'EL', exact: true }).click()
  await page.goto('/?view=app&project=uuid&schema=test_schema&tab=weekly_dashboard')
  await expect(page.getByRole('button', { name: 'Print A3', exact: true })).toBeVisible()
  await expect(page.locator('.a3-screen-page').getByText('Progress by Trade', { exact: true })).toBeVisible()
  const screen = page.locator('.a3-screen-page')
  await expect(screen.getByText('Updated site caption')).toBeVisible()
  await expect(screen.getByAltText('AI-generated content')).toHaveCount(1)
  await expect(screen.getByText('3,281 of 5,197 submitted', { exact: true })).toBeVisible()
  await expect(screen.getByText('Concrete', { exact: true }).first()).toBeVisible()
  await expect(screen.locator('.a3-chart .recharts-wrapper > svg.recharts-surface')).toHaveCount(3)
  await expect(screen.getByText(/not yet supported/)).toHaveCount(0)
  await expect(screen.getByText('Plumbing', { exact: true })).toHaveCount(0)
  await expect(screen.getByText('Electrical', { exact: true })).toHaveCount(0)
  const widths = await page.locator('.a3-screen-page').evaluate(el => ({ width: el.getBoundingClientRect().width, available: el.parentElement!.getBoundingClientRect().width }))
  expect(Math.abs(widths.available - widths.width)).toBeLessThan(3)
  const checkLayout = async (selector: string) => {
    const regionOverflow = await page.locator(selector).evaluate(sheet => {
      const violations: string[] = []
      for (const card of sheet.querySelectorAll('[data-report-region]')) {
        const bounds = card.getBoundingClientRect()
        for (const child of card.querySelectorAll('[data-widget-body], .a3-chart, figure, figcaption, .a3-kpi')) {
          const box = child.getBoundingClientRect()
          if (box.bottom > bounds.bottom + 1 || box.right > bounds.right + 1) {
            violations.push(`${card.getAttribute('data-report-region')} → ${child.tagName}`)
          }
        }
      }
      const photos = [...sheet.querySelectorAll('.a3-photo-grid img')].map(img => img.getBoundingClientRect().height)
      if (Math.max(...photos) > 180) violations.push('oversized photo thumbnails')
      return violations
    })
    expect(regionOverflow).toEqual([])
  }
  await checkLayout('.a3-screen-page')
  await page.screenshot({ path: info.outputPath('a3-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 550, height: 860 })
  await checkLayout('.a3-screen-page')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  await expect(page.locator('.a3-print-sheet .a3m-trades [data-series="planned"] .a3m-trade-pct')).toHaveText('58%')
  await expect(page.locator('.a3-print-sheet .a3m-trades [data-series="actual"] .a3m-trade-pct')).toHaveText('60%')
  await expect(page.locator('.a3-print-sheet .a3-photo-grid img')).toHaveCount(5)
  await expect(page.locator('.a3-print-sheet .a3-empty')).toHaveCount(0)
  for (const id of ['WGT-011', 'WGT-012', 'WGT-036', 'WGT-037']) await expect(page.locator('.a3-print-sheet').getByText(`Hidden ${id}`, { exact: true })).toHaveCount(0)
  await page.emulateMedia({ media: 'print' })
  await checkLayout('.a3-print-sheet')
  const path = info.outputPath('a3.pdf')
  await page.pdf({ path, preferCSSPageSize: true, printBackground: true })
  const pdf = await createRequire(import.meta.url)('pdf-parse')(readFileSync(path))
  expect(pdf.numpages).toBe(1)
  expect(pdf.text).toContain('58%')
  expect(pdf.text).toContain('60%')
  expect(pdf.text).toContain('Updated site caption')
  // Rotated KPI axis labels are extracted letter by letter.
  expect(pdf.text.replace(/\s+/g, '')).toContain('Concrete')
  expect(pdf.text).toContain('3,281 of 5,197 submitted')
  expect(pdf.text).toContain('Photo 5')
  expect(pdf.text).toContain('Cladding procurement 4')
  expect(pdf.text).toContain('4 of 6 items')
  expect(pdf.text).not.toContain('Plumbing')
  expect(pdf.text).not.toMatch(/\bElectrical\b(?! work)/)
})
