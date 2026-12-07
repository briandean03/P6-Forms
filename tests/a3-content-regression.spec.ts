import { test, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

test('A3 reflects dashboard pills and prints captions on one landscape sheet', async ({ page }, info) => {
  const project = { dgt_dbp6bd00projectdataid: 'uuid', dgt_projectid: 'P2', dgt_projectname: 'Test' }
  const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect width="100" height="80" fill="orange"/></svg>')
  const widgets = [
    { widget_id: 'WGT-014', widget_title: 'Trade Schedule Comparison', widget_type: 'trade_schedule_gantt', widget_ast: { content: { time_axis: { start: '2026-01-01', end: '2026-12-31' }, data: [{ trade_code: 'ST', trade_label: 'Structure', trade_cumulative_planned_percent_complete: 58.2, trade_cumulative_actual_percent_complete: 59.8 }, { trade_code: 'EL', trade_label: 'Electrical', trade_cumulative_actual_percent_complete: 22 }] } } },
    { widget_id: 'WGT-044', widget_title: 'Progress Photographs', widget_type: 'photo_gallery', widget_ast: { content: { photos: Array.from({ length: 5 }, (_, index) => ({ photo_url: index === 0 ? 'https://sample.supabase.co/photo.png?sig=example' : image, caption_or_description: `Photo ${index + 1}` })) } } },
    { widget_id: 'WGT-039', widget_title: 'Cumulative KPIs', widget_type: 'grouped_bar_chart', widget_ast: { content: {
      category_field: 'kpi_key', series: [{ value_field: 'actual', name: 'Actual' }],
      data: [{ kpi_key: 'concrete', kpi_name: 'Concrete', actual: 10 }, { kpi_key: 'plumbing', kpi_name: 'Plumbing', actual: 20 }],
    } } },
    { widget_id: 'WGT-021', widget_title: 'Key Risks', widget_type: 'exception_table', widget_ast: { metadata: { ai_generated: true }, content: {
      columns: [{ key: 'activity_name' }], rows: [{ activity_name: 'Cladding procurement' }],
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
  await expect(screen.getByText('Concrete', { exact: true })).toBeVisible()
  await expect(screen.getByText('Plumbing', { exact: true })).toHaveCount(0)
  await expect(screen.getByText('Electrical', { exact: true })).toHaveCount(0)
  const widths = await page.locator('.a3-screen-page').evaluate(el => ({ width: el.getBoundingClientRect().width, available: el.parentElement!.getBoundingClientRect().width }))
  expect(Math.abs(widths.available - widths.width)).toBeLessThan(3)
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  await expect(page.locator('.a3-print-sheet .a3-trades')).toContainText('59.8%')
  await expect(page.locator('.a3-print-sheet .a3-photo-grid img')).toHaveCount(5)
  await expect(page.locator('.a3-print-sheet .a3-empty')).toHaveCount(0)
  for (const id of ['WGT-011', 'WGT-012', 'WGT-036', 'WGT-037']) await expect(page.locator('.a3-print-sheet').getByText(`Hidden ${id}`, { exact: true })).toHaveCount(0)
  await page.emulateMedia({ media: 'print' })
  const path = info.outputPath('a3.pdf')
  await page.pdf({ path, preferCSSPageSize: true, printBackground: true })
  const pdf = await createRequire(import.meta.url)('pdf-parse')(readFileSync(path))
  expect(pdf.numpages).toBe(1)
  expect(pdf.text).toContain('59.8%')
  expect(pdf.text).toContain('Updated site caption')
  expect(pdf.text).toContain('Concrete')
  expect(pdf.text).not.toContain('Plumbing')
  expect(pdf.text).not.toContain('Electrical')
})
