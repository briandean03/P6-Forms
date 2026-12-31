import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'

const project = { dgt_dbp6bd00projectdataid: '00000000-0000-0000-0000-000000000001', dgt_projectid: 'P2', dgt_projectname: 'Test Project' }
const url = `/?view=app&project=${project.dgt_dbp6bd00projectdataid}&schema=other_project&tab=online_weekly_dashboard`
const structures = [56, 55].map(week => ({
  is_approved: true, created_at: '2026-11-27T04:00:00Z', id: week, structure_id: `s${week}`, report_id: `r${week}`, project_id: 'P2', week_num: week, data_date: week === 56 ? '2026-10-12' : '2026-10-05', dashboard_title: `Construction intelligence week ${week}`, structure_version: '1', design_id: `d${week}`,
  structure_plan: JSON.stringify({ pages: [{ page_id: `overview-${week}`, title: `Executive overview ${week}`, widgets: ['WGT-002', 'WGT-008', 'WGT-NEW', 'WGT-025', 'WGT-027', 'WGT-WIDE', 'WGT-026', 'WGT-009', 'WGT-010', 'WGT-013', 'WGT-014', 'WGT-016', 'WGT-018', 'WGT-038', 'WGT-011', 'WGT-012', 'WGT-036', 'WGT-037', 'WGT-007', 'WGT-021', 'WGT-028', 'WGT-029', 'WGT-030', 'WGT-032', 'WGT-033', 'WGT-020', 'WGT-006', 'WGT-034', 'WGT-035', 'WGT-045', 'WGT-047', 'WGT-049', 'WGT-048'].map((id, index) => ({ widget_id: id, display_order: index, grid: { column_span: ['WGT-014', 'WGT-018'].includes(id) ? 3 : 12 } })) }] }),
}))

for (const mode of ['ready', 'empty', 'denied', 'matrix'] as const) test(`Bolt dashboard: ${mode}`, async ({ page }, testInfo) => {
  const attachments = new Map<string, string>()
  let removals = 0
  let denyRemoval = true
  let deny = mode === 'denied'
  let releaseActivityDetails: () => void = () => {}
  const waitForInitialRender = new Promise<void>(resolve => { releaseActivityDetails = resolve })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const reads: { table: string; report?: string | null }[] = []
  await page.route('https://sample.supabase.co/**', async route => {
    const request = route.request(), uri = new URL(request.url()), table = uri.pathname.split('/').pop()!
    if (uri.pathname.includes('/storage/v1/')) {
      const path = decodeURIComponent(uri.pathname)
      if (path.includes('/object/list/')) {
        const prefix = request.postDataJSON().prefix
        await route.fulfill({ json: [...attachments.keys()].filter(key => key.startsWith(prefix + '/')).map(key => ({ id: key, name: key.slice(prefix.length + 1), created_at: '2026-11-20', metadata: { mimetype: 'image/png' } })) })
      } else if (path.includes('/object/sign/') && request.method() === 'POST') {
        await route.fulfill({ json: { signedURL: '/object/sign/weekly-report-appendix/test.png?token=test' } })
      } else if (request.method() === 'DELETE') {
        removals++
        if (denyRemoval) {
          denyRemoval = false
          await route.fulfill({ status: 403, json: { statusCode: '403', error: 'Forbidden', message: 'Deletion denied' } })
        } else {
          const keys = request.postDataJSON().prefixes as string[]
          keys.forEach(key => attachments.delete(key))
          await route.fulfill({ json: keys.map(name => ({ name })) })
        }
      } else if (request.method() === 'GET') {
        await route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6k9sAAAAASUVORK5CYII=', 'base64') })
      } else {
        const key = path.split('/object/weekly-report-appendix/')[1]
        if (key.includes('Rejected.png')) { await route.fulfill({ status: 403, json: { statusCode: '403', error: 'Forbidden', message: 'Upload rejected' } }); return }
        attachments.set(key, key)
        await route.fulfill({ json: { Key: key } })
      }
      return
    }
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = request.headers().accept?.includes('object') ? project : [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'other_project' }
    if (table === 'dbp6_0001_activitybasedata') {
      if (mode === 'ready') await waitForInitialRender
      expect(request.method()).toBe('GET')
      expect(request.headers()['accept-profile']).toBe('other_project')
      expect(uri.searchParams.get('dgt_projectid')).toBe('eq.P2')
      expect(uri.searchParams.get('select')).toBe('dgt_activityid,dgt_floorlevel,dgt_area_type')
      const ids = uri.searchParams.get('dgt_activityid')?.slice(4, -1).split(',') ?? []
      data = [
        { dgt_activityid: 'A1', dgt_floorlevel: 'L03', dgt_area_type: 'Podium' },
        { dgt_activityid: 'BLOCK-1', dgt_floorlevel: 'L1', dgt_area_type: 'Tower' },
        { dgt_activityid: 'BLOCK-2', dgt_floorlevel: 'L2', dgt_area_type: 'Annex' },
      ].filter(row => ids.includes(row.dgt_activityid))
    }
    if (table.startsWith('dbp6_0008_dashboard')) {
      expect(request.method()).toBe('GET')
      expect(request.headers()['accept-profile']).toBe('other_project')
      reads.push({ table, report: uri.searchParams.get('report_id') })
      if (table !== 'dbp6_0008_dashboard_designs') expect(uri.searchParams.get('project_id')).toBe('eq.P2')
      if (deny) {
        await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'permission denied for table dbp6_0008_dashboard_structures' }) })
        return
      }
      if (table === 'dbp6_0008_dashboard_structures') {
        data = mode === 'empty' ? [] : [{ ...structures[0], structure_id: 's56-obsolete', is_approved: false, created_at: '2026-11-28T04:00:00Z' }, ...structures]
        if (uri.searchParams.has('structure_id')) data = structures.filter(row => `eq.${row.structure_id}` === uri.searchParams.get('structure_id'))
      }
      if (table === 'dbp6_0008_dashboard_designs') {
        const id = uri.searchParams.get('design_id')!.slice(3)
        data = [{ id: 1, design_id: id, design_name: 'Bolt test theme', design_version: id, design_specification: JSON.stringify({ color_tokens: { primary: { hex: id === 'd56' ? '#5741DF' : '#087F5B' }, text_primary: { hex: '#24252D' }, text_secondary: { hex: '#666675' } } }) }]
      }
      if (table === 'dbp6_0008_dashboard_widgets') {
        expect(uri.searchParams.has('structure_id')).toBe(false)
        expect(['eq.r56', 'eq.r55']).toContain(uri.searchParams.get('report_id'))
        const week = uri.searchParams.get('report_id') === 'eq.r56' ? 56 : 55
        const widgets = [
          { widget_id: 'WGT-002', widget_type: 'kpi_group', widget_title: 'Progress summary', content: { kpis: [{ key: 'cumulative_actual_progress', label: 'Overall actual progress', value: week, unit: '%' }] } },
          { widget_id: 'WGT-008', widget_type: week === 56 ? 'kpi_group' : 'line_chart', widget_title: 'Progress trend', content: week === 56 ? {
            data_date: '2026-10-12', cards: [
              { card_id: 'cumulative_planned_progress', value: 43.0254 },
              { card_id: 'cumulative_actual_progress', value: 37.0547 },
            ],
          } : { category_field: 'date', series: [{ name: 'Actual', value_field: 'actual', color_token: 'primary' }], data: [{ date: '2026-10-01', actual: 20 }, { date: '2026-10-12', actual: week }] } },
          { widget_id: 'WGT-NEW', widget_type: 'future_widget', widget_title: 'Future data', content: {} },
        ]
        for (const id of ['WGT-025', 'WGT-027']) widgets.push({ widget_id: id, widget_type: 'hierarchical_table', widget_title: `Hierarchy ${id}`, content: {
          columns: [{ key: 'label', label: 'Discipline' }, { key: 'count', label: 'Count', alignment: 'right' }],
          hierarchy: { row_id_field: 'code', parent_id_field: 'parent', level_field: 'depth', default_expand_level: 1 },
          [id === 'WGT-025' ? 'data' : 'items']: [
            { code: 'root', parent: null, depth: 0, label: 'Engineering', count: 10 },
            { code: 'child', parent: 'root', depth: 1, label: 'Civil', count: 7 },
            { code: 'leaf', parent: 'child', depth: 2, label: `Drawings ${week}`, count: 0 },
          ],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-WIDE', widget_type: 'data_table', widget_title: 'Wide print table', content: {
          columns: Array.from({ length: 10 }, (_, index) => ({ key: `column${index}`, label: `Column ${index}` })),
          rows: Array.from({ length: 35 }, (_, row) => Object.fromEntries(Array.from({ length: 10 }, (_, col) => [`column${col}`, `R${row}-C${col}-longvalue`]))),
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-038', widget_type: 'grouped_bar_chart', widget_title: 'KPI selection', content: {
          category_field: 'kpi_key', series: [{ name: 'Actual', value_field: 'actual' }],
          data: ['Concrete', 'Drainage', 'Plumbing'].map(kpi => ({ kpi_key: kpi, kpi_label: kpi, actual: 10 })),
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-007', widget_type: 'narrative_summary', widget_title: 'Weekly narrative', content: {
          sections: [{ title: 'Achievements', bullets: [{ activity: `Concrete pour week ${week}`, verified_achievement: 'Completed slab pour' }] }],
        } } as typeof widgets[number])
        if (week === 56) widgets.push({ widget_id: 'WGT-021', widget_type: 'exception_table', widget_title: 'Key risks', content: {
          columns: [{ key: 'activity_name' }, { key: 'exception_type' }, { key: 'exception_severity' }],
          rows: [{ activity_id: 'A1', activity_name: 'Cladding procurement', description: 'Deviation 12.2045%', exception_type: 'Late delivery', exception_severity: 'high' }],
        } } as typeof widgets[number])
        else widgets.push({ widget_id: 'WGT-021', widget_type: 'kpi_group', widget_title: 'Engineering Submission Summary', content: {
          metrics: [
            { key: 'total_transmittals', label: 'Total Transmittals', value: 12, phase_code: 'EN', phase_name: 'Engineering' },
            { key: 'submitted', label: 'Submitted', value: 8, phase_code: 'EN', phase_name: 'Engineering' },
            { key: 'submitted', label: 'Submitted', value: 4, phase_code: 'CN', phase_name: 'Construction' },
          ],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-028', widget_type: 'exception_table', widget_title: 'QA/QC Overdue Exceptions', content: {
          rows: Array.from({ length: 24 }, (_, index) => ({ activity_id: `QA-${index}`, activity_name: `Quality issue ${index}`, description: 'Requires follow-up' })),
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-029', widget_type: 'bar_chart', widget_title: 'QA/QC Discipline Breakdown', content: {
          data: [{ discipline_code: 'CIV', open_items_count: 5 }],
          series: [{ key: 'open_items_count', label: 'Open Items' }],
          category_field: 'discipline_code',
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-030', widget_type: 'exception_table', widget_title: 'QA/QC Open Exceptions', content: {
          columns: [{ key: 'doc_ref', label: 'Document Reference' }, { key: 'status', label: 'Status' }],
          rows: [{ doc_ref: 'DOC-01', status: 'UNASSIGNED' }, { doc_ref: 'DOC-02', status: 'Open' }],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-032', widget_type: 'grouped_bar_chart', widget_title: 'Manpower comparison', content: {
          data: [{ resource_name: 'Steel fixers', planned_manpower: 25, actual_manpower: 20 }],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-033', widget_type: 'line_chart', widget_title: 'Manpower Trend', content: {
          category_field: 'period_end', series: [{ name: 'Actual Manpower', value_field: 'actual' }],
          data: [{ period_end: '2026-10-01', actual: 20 }, { period_end: '2026-10-12', actual: 24 }],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-009', widget_type: 'line_chart', widget_title: 'Weekly planned actual', content: {
          category_field: 'period_end', series: [{ name: 'Actual', value_field: 'actual_pp' }], data: [
            { period_end: '2026-10-12', planned_pp: null, actual_pp: 2, planned_cumulative_pp: 43.0254, actual_cumulative_pp: 37.0547 },
            { period_end: '2026-09-27', planned_pp: 6, actual_pp: 1, planned_cumulative_pp: 36.84, actual_cumulative_pp: 35 },
            { period_end: '2026-10-01', planned_pp: 1, actual_pp: 1, planned_cumulative_pp: 38, actual_cumulative_pp: 36 },
          ],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-010', widget_type: 'grouped_bar_chart', widget_title: 'Weekly variance', content: {} } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-013', widget_type: 'data_table', widget_title: 'Phase width check', content: {
          columns: [{ key: 'phase', label: 'Phase' }, { key: 'planned', label: 'Planned Progress %' }, { key: 'actual', label: 'Actual Progress %' }],
          rows: [{ phase: 'Construction', planned: 21, actual: 22 }],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-014' , widget_type: 'trade_schedule_gantt', widget_title: 'Trade schedule width check', content: {
          time_axis: { start: '2026-01-01', end: '2026-12-31' },
          data: [
            { row_id: 'ST', trade_code: 'ST', trade_name: 'Structural Works', trade_label: 'ST', planned_start: '2026-01-01', planned_finish: '2026-12-31' },
            { row_id: 'MS', trade_code: 'MS', trade_name: 'Blockwork', planned_start: '2026-01-01', planned_finish: '2026-12-31' },
            { row_id: 'unassigned', trade_code: 'UNASSIGNED', planned_start: '2026-01-01', planned_finish: '2026-12-31' },
          ],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-016', widget_type: 'kpi_group', widget_title: 'Schedule Health Summary', content: {
          items: [{ key: 'critical_activity_count', label: 'Critical Activities', value: 126 },
            { card_id: 'longest_path_activity_count', label: 'Longest-Path Activities', value: 128 }],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-018', widget_type: 'lookahead_table', widget_title: 'Lookahead width check', content: {
          columns: [{ key: 'activity_id', label: 'Activity ID' }, { key: 'area_type', label: 'Area Type' }, { key: 'activity_name', label: 'Activity Name' }],
          rows: [{ activity_id: 'A1', activity_name: 'Upcoming work', level: 'Stale level', area_type: 'Stale area' }],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-020', widget_type: 'data_table', widget_title: 'Trade progress by level', content: {
          columns: [{ key: 'activity_name', label: 'Activity' }, { key: 'dgt_area_type', label: 'Area Type' }, { key: 'area_type_name', label: 'Area Type Name' }, { key: 'location', label: 'Location Name' }, { key: 'level:L1', label: 'Level 1', data_type: 'percentage', value_source: 'progress_by_level', level_code: 'L1' }],
          rows: [{ row_id: 'single', activity_name: 'Single-floor lift installation', trade_label: 'Conveying', progress_by_level: { L1: { planned_percent: 100, actual_percent: 0 } } }, { row_id: 'all', activity_name: 'Project-wide activity', trade_label: 'General', progress_by_level: { All: { planned_percent: 50, actual_percent: 0 } } }, { row_id: 'a', activity_name: 'Install blockwork', area_type: 'TW', dgt_area_type: 'TW', area_type_name: 'Legacy area name', location_name: 'Tower, Annex', trade_label: 'Blockwork', trade_code: 'MS', trade_display_order: 1, progress_by_level: { L1: { planned_percent: 60, actual_percent: 45, source_activity_ids: ['BLOCK-1'] }, L2: { planned_percent: 0, actual_percent: 0, source_activity_ids: ['BLOCK-2'] } } }],
        } } as typeof widgets[number])
        const areaMatrix = widgets.find(widget => widget.widget_id === 'WGT-020')!.content as {
          rows: Record<string, unknown>[]
        }
        areaMatrix.rows.push({
          row_id: 'unmapped-location', activity_name: 'Unmapped location activity', trade_label: 'Blockwork', trade_code: 'MS',
          location_name: null, area_type: 'S2', dgt_area_type: 'S2',
          progress_by_level: { L1: { actual_percent: 1 }, L2: { actual_percent: 1 } },
        })
        areaMatrix.rows.push({
          row_id: 'structural', activity_name: 'Formwork installation', trade_code: 'ST',
          trade_label: 'Structural Works', trade_display_order: 2,
          progress_by_level: { L1: { actual_percent: 1 }, L2: { actual_percent: 1 } },
        })
        for (const id of ['WGT-006', 'WGT-034', 'WGT-035', 'WGT-045', 'WGT-047']) widgets.push({ widget_id: id, widget_type: 'kpi_group', widget_title: `Hidden ${id}`, content: {} } as typeof widgets[number])
        for (const id of ['WGT-011', 'WGT-012', 'WGT-036', 'WGT-037']) widgets.push({ widget_id: id, widget_type: 'kpi_group', widget_title: `Hidden ${id}`, content: {} } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-026', widget_type: 'line_chart', widget_title: 'Engineering weekly trend', content: {
          category_field: 'period_end', series: [{ name: 'Materials', value_field: 'materials' }],
          data: [
            { period_end: '2026-09-01', materials: null },
            { period_end: '2026-09-08', materials: 10 },
            { period_end: '2026-09-15', materials: null },
            { period_end: '2026-09-22', materials: 20 },
          ],
        } } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-049', widget_type: 'status_summary', widget_title: 'Authority Approval Register and Exceptions', content: {} } as typeof widgets[number])
        widgets.push({ widget_id: 'WGT-048', widget_type: 'kpi_group', widget_title: 'Authority Approval Overall Status', content: {
          kpis: [
            { key: 'total_required', label: 'Total Approvals Required', value: 52 },
            { key: 'unverified_reported_approval_count', label: 'Reported Approved (Unverified)', value: 1 },
            { key: 'approved_with_conditions', label: 'Approved with Conditions', value: 0 },
          ],
        } } as typeof widgets[number])
        if (mode === 'matrix') {
          const matrix = widgets.find(widget => widget.widget_id === 'WGT-020')!.content as any
          matrix.columns.unshift({ key: 'serial_no', label: 'No.' })
          for (let floor = 1; floor <= 45; floor++) matrix.columns.push({ key: `level:L${String(floor).padStart(2, '0')}`, label: `L${String(floor).padStart(2, '0')}`, data_type: 'percentage', value_source: 'progress_by_level', level_code: `L${String(floor).padStart(2, '0')}` })
          matrix.rows.push({ row_id: 'conflict', activity_name: 'Unresolved multi-floor activity', trade_label: 'Electrical', progress_by_level: { L01: { data_status: 'conflict', source_activity_ids: ['a', 'b'], actual_percent: null }, L02: { data_status: 'conflict', source_activity_ids: ['c', 'd'], actual_percent: null } } })
          for (let row = 1; row <= 211; row++) matrix.rows.push({ row_id: `matrix-${row}`, serial_no: row, activity_name: `Activity ${row}: Cable Tray, Trunking and Accessories Installation`, trade_label: 'Electrical', progress_by_level: Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`L${String(i + 1).padStart(2, '0')}`, { actual_percent: 100, planned_percent: 100 }])) })
        }
        data = widgets.map((widget, index) => ({ ...widget, id: index, widget_record_id: `w${week}-${index}`, structure_id: index < 2 ? `s${week}` : `s${week}-previous`, report_id: `r${week}`, project_id: 'P2', page_id: index < 2 ? `overview-${week}` : `previous-layout-${week}`, widget_order: ['WGT-008','WGT-009','WGT-010','WGT-013','WGT-014'].includes(widget.widget_id) ? ['WGT-008','WGT-009','WGT-010','WGT-013','WGT-014'].indexOf(widget.widget_id) - 10 : index, widget_ast: JSON.stringify({ type: widget.widget_type, title: widget.widget_title, content: widget.content }) }))
      }
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) })
  })
  await page.goto(mode === 'denied' ? url.replace('tab=online_weekly_dashboard', 'tab=bolt_weekly_dashboard') : url)
  await page.getByRole('button', { name: 'Show navigation', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Bolt Weekly Dashboard', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Online Weekly Dashboard', exact: true })).toHaveCount(1)
  await page.getByRole('button', { name: 'Hide navigation', exact: true }).click()
  if (mode === 'empty') {
    await expect(page.getByRole('heading', { name: 'No weekly dashboards available' })).toBeVisible()
  } else {
    if (mode === 'denied') {
      await expect(page.getByRole('heading', { name: 'Dashboard unavailable' })).toBeVisible()
      await expect(page.getByText(/permission denied for table/)).toBeVisible()
      deny = false
      await page.getByRole('button', { name: 'Try again' }).click()
    }
    await expect(page.getByRole('heading', { name: 'Construction Intelligence Dashboard' })).toBeVisible()
    await expect(page.getByText('Overall actual progress', { exact: true })).toBeVisible()
    releaseActivityDetails()
    const qualityChart = page.getByRole('region', { name: 'QA/QC Discipline Breakdown' })
    await expect(qualityChart).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'QA/QC Overdue Exceptions' })).toHaveClass(/md:col-span-12/)
    const qualityExceptions = page.getByRole('region', { name: 'QA/QC exception list' })
    await expect(qualityExceptions).toHaveCSS('overflow-y', 'auto')
    expect(await qualityExceptions.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
    await expect(page.getByLabel('Select reporting week').locator('option')).toHaveCount(2)
    await expect(page.getByLabel('Select reporting week')).toHaveValue('s56')
    await expect(page.getByText('Widgets without a matching section:', { exact: false })).toHaveCount(0)
    const approvalSummary = page.getByRole('region', { name: 'Authority Approval Overall Status' })
    const approvalRegister = page.getByRole('region', { name: 'Authority Approval Register and Exceptions' })
    const checkApprovalLayout = async () => {
      await expect(approvalSummary).toContainText('Total Approvals Required')
      await expect(approvalSummary).not.toContainText('Reported Approved (Unverified)')
      await expect(approvalSummary).not.toContainText('Approved with Conditions')
      await expect(approvalSummary).toHaveClass(/col-span-12/)
      await expect(approvalRegister).toHaveClass(/col-span-12/)
      const { adjacent, summary, register } = await approvalSummary.evaluate(element => {
        const next = element.closest('.bolt-print-item')?.nextElementSibling
          ?.querySelector('[aria-label="Authority Approval Register and Exceptions"]')
        return { adjacent: !!next, summary: element.getBoundingClientRect().toJSON(), register: next?.getBoundingClientRect().toJSON() }
      })
      expect(adjacent).toBe(true)
      expect(register.y).toBeGreaterThanOrEqual(summary.bottom - 1)
      expect(Math.abs(register.x - summary.x)).toBeLessThan(2)
      expect(Math.abs(register.width - summary.width)).toBeLessThan(2)
    }
    await checkApprovalLayout()
    await expect(page.getByRole('region', { name: 'Weekly narrative' })).toContainText(`Concrete pour week 56`)
    await expect(page.getByRole('region', { name: 'Key risks' })).toContainText('Cladding procurement')
    const exceptions = page.getByRole('region', { name: 'QA/QC Open Exceptions' })
    await expect(exceptions.getByRole('row').filter({ hasText: 'DOC-01' }).getByRole('cell').nth(1)).toHaveText('')
    await expect(exceptions.getByRole('row').filter({ hasText: 'DOC-02' }).getByRole('cell').nth(1)).toHaveText('Open')
    const lookahead = page.getByRole('region', { name: 'Lookahead width check' })
    await expect(lookahead.getByRole('columnheader')).toHaveText(['Activity ID', 'Activity Name', 'Level', 'Area Type'])
    await expect(lookahead.getByRole('row').filter({ hasText: 'Upcoming work' }).getByRole('cell')).toHaveText(['A1', 'Upcoming work', 'L03', 'Podium'])
    const tradeMatrix = page.getByRole('region', { name: 'Trade progress by level' })
    await expect(tradeMatrix.getByRole('columnheader', { name: 'Area Type', exact: true })).toHaveCount(1)
    await expect(tradeMatrix.locator('tbody tr td[colspan]')).toHaveText(['Structural Works', 'Blockwork'])
    const blockworkRows = tradeMatrix.getByRole('row').filter({ hasText: /Install blockwork|Unmapped location activity/ })
    await expect(blockworkRows.nth(0)).toContainText('Install blockwork')
    await expect(blockworkRows.nth(1)).toContainText('Unmapped location activity')
    const blockwork = tradeMatrix.getByRole('row').filter({ hasText: 'Install blockwork' })
    await expect(blockwork.getByRole('cell', { name: 'TW', exact: true })).toHaveCount(0)
    await expect(tradeMatrix.getByRole('columnheader', { name: 'Area Type Name', exact: true })).toHaveCount(0)
    await expect(tradeMatrix.getByRole('columnheader', { name: 'Location Name', exact: true })).toHaveCount(0)
    await expect(tradeMatrix.getByRole('row', { name: /Unmapped location activity/ }).getByRole('cell', { name: 'Location unavailable' })).toBeVisible()
    await expect(blockwork).toContainText('45.0%')
    await expect(blockwork.getByRole('cell', { name: 'Tower, Annex', exact: true })).toBeVisible()
    await tradeMatrix.getByRole('button', { name: 'Planned %', exact: true }).click()
    await expect(blockwork).toContainText('60.0%')
    await expect(blockwork.getByRole('cell', { name: 'Tower, Annex', exact: true })).toBeVisible()
    await tradeMatrix.getByRole('button', { name: 'Actual %', exact: true }).click()
    await expect(blockwork).toContainText('45.0%')

    await expect(page.getByRole('img', { name: 'Steel fixers: planned 25, actual 20' })).toBeVisible()
    const manpowerTrend = page.getByRole('region', { name: 'Manpower Trend', exact: true })
    await expect(manpowerTrend.locator('svg[viewBox]').first()).toBeVisible()
    const { comparisonBox, trendBox } = await manpowerTrend.evaluate(trend => {
      const comparison = trend.closest('.bolt-widget-grid')!
        .querySelector('[aria-label="Planned vs Actual Manpower by Resource - Current Week"]')!
      return { comparisonBox: comparison.getBoundingClientRect().toJSON(), trendBox: trend.getBoundingClientRect().toJSON() }
    })
    expect(trendBox.top).toBeGreaterThanOrEqual(comparisonBox.bottom)
    expect(Math.abs(trendBox.width - comparisonBox.width)).toBeLessThan(2)
    expect(trendBox.height).toBeLessThan(300)
    for (const id of ['WGT-006', 'WGT-034', 'WGT-035', 'WGT-045', 'WGT-047']) await expect(page.getByRole('region', { name: `Hidden ${id}` })).toHaveCount(0)
    const rectangles = await Promise.all(['Weekly planned actual', 'Weekly variance', 'Phase width check', 'Trade schedule width check'].map(title =>
      page.getByRole('region', { name: title, exact: true }).evaluate(card => {
        const r = card.getBoundingClientRect(), grid = card.closest('.bolt-widget-grid')!.getBoundingClientRect()
        return { width: r.width, top: r.top, gridWidth: grid.width, titleSize: getComputedStyle(card.querySelector('h3')!).fontSize }
      })))
    expect(rectangles[0].top).toBe(rectangles[1].top)
    expect(rectangles[2].top).toBe(rectangles[3].top)
    expect(rectangles[2].top).toBeGreaterThan(rectangles[0].top)
    for (const r of rectangles) {
      expect(r.width / r.gridWidth).toBeGreaterThan(0.47)
      expect(r.width / r.gridWidth).toBeLessThan(0.51)
      expect(r.titleSize).toBe('14px')
    }
    await expect(page.locator('.bolt-report-workspace')).toHaveCSS('padding-left', '0px')
    await expect(page.locator('.bolt-dashboard')).toHaveCSS('font-family', /Inter/)
    await page.setViewportSize({ width: 1920, height: 1080 })
    const frameWidth = await page.locator('.bolt-dashboard').evaluate(el => el.getBoundingClientRect().width)
    expect(frameWidth).toBeGreaterThan(1800)
    const phaseBox = await page.getByRole('region', { name: 'Phase width check', exact: true }).boundingBox()
    const gantt = page.getByRole('region', { name: 'Trade schedule width check', exact: true })
    await expect(gantt.getByRole('button', { name: 'Structural Works', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(gantt.getByText('Structural Works', { exact: true })).toHaveCount(2)
    await expect(gantt.getByText('Unassigned', { exact: false })).toHaveCount(0)
    const health = page.getByRole('region', { name: 'Schedule Health Summary' })
    await expect(health.getByText('Critical Activities', { exact: true })).toBeVisible()
    await expect(health.getByText('Longest-Path Activities', { exact: true })).toHaveCount(0)
    const ganttBox = await gantt.boundingBox()
    expect(phaseBox!.y).toBe(ganttBox!.y)
    expect(phaseBox!.width).toBeGreaterThan(750)
    expect(Math.abs(phaseBox!.width - ganttBox!.width)).toBeLessThan(2)
    await page.setViewportSize({ width: 1280, height: 720 })

    const levelProgress = page.getByRole('region', { name: 'Trade progress by level' })
    await expect(levelProgress).toContainText('45.0%')
    await levelProgress.getByRole('button', { name: 'Planned %', exact: true }).click()
    await expect(levelProgress).toContainText('60.0%')
    await expect(levelProgress).not.toContainText('Single-floor lift installation')
    await expect(levelProgress).not.toContainText('Project-wide activity')
    await expect(levelProgress).not.toContainText('Conveying')
    await expect(levelProgress.locator('.bolt-matrix-band')).toHaveCount(0)
    const trend = page.getByRole('img', { name: 'Materials weekly submission trend', exact: true })
    await expect(trend).toContainText('2026-09-08')
    await expect(trend).toContainText('2026-09-22')
    await expect(trend).not.toContainText('2026-09-15')
    await expect(page.locator('.bolt-dashboard')).toHaveCSS('--dt-primary', '#5741DF')
    const cumulative = page.getByRole('region', { name: 'Progress trend', exact: true })
    await expect(cumulative.getByText('43.03%', { exact: true })).toBeVisible()
    await expect(cumulative.locator('svg').getByText('43.0', { exact: true })).toBeVisible()
    await expect(cumulative.locator('svg text[font-weight="600"]').filter({ hasText: /^38$/ })).toHaveCount(0)
    await expect(page.getByText('Widget type "future_widget" is not yet supported')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Hierarchy WGT-027', exact: true })).toHaveCount(0)
    const hierarchy = page.getByRole('region', { name: 'Hierarchy WGT-025', exact: true })
    await expect(hierarchy.getByText('Civil', { exact: true })).toBeVisible()
    await expect(hierarchy.getByText('Drawings 56', { exact: true })).toBeHidden()
    await hierarchy.getByRole('button', { name: 'Expand Civil', exact: true }).click()
    await expect(hierarchy.getByText('Drawings 56', { exact: true })).toBeVisible()
    await hierarchy.getByRole('button', { name: 'Collapse Engineering', exact: true }).click()
    await expect(hierarchy.getByText('Civil', { exact: true })).toBeHidden()
    await hierarchy.getByRole('button', { name: 'Expand Engineering', exact: true }).click()
    await expect(hierarchy.getByText('Drawings 56', { exact: true })).toBeVisible()
    const selection = page.getByRole('region', { name: 'KPI selection', exact: true })
    await selection.getByRole('button', { name: 'Clear all', exact: true }).click()
    await expect(selection.getByRole('button', { name: 'Concrete', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await selection.getByRole('button', { name: 'Concrete', exact: true }).click()
    await selection.getByRole('button', { name: 'Plumbing', exact: true }).click()
    await expect(page.getByRole('navigation', { name: 'Dashboard sections' }).getByRole('button').last()).toHaveText('Appendix')
    await expect(page.getByRole('heading', { name: 'Appendix', exact: true })).toBeVisible()
    await page.getByLabel('Attach drawing file').setInputFiles({ name: 'Foundation.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6k9sAAAAASUVORK5CYII=', 'base64') })
    await expect(page.getByRole('img', { name: 'Foundation.png' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('img', { name: 'Foundation.png' })).toBeVisible()
    expect([...attachments.keys()][0]).toContain('other_project/P2/week-56/2026-10-12/')
    await page.getByRole('button', { name: 'Remove attachment', exact: true }).click()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    expect(removals).toBe(0)
    await expect(page.getByRole('img', { name: 'Foundation.png' })).toBeVisible()
    await page.getByRole('button', { name: 'Remove attachment', exact: true }).click()
    await page.getByRole('button', { name: 'Remove permanently', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Deletion denied')
    await expect(page.getByRole('img', { name: 'Foundation.png' })).toBeVisible()
    await page.getByRole('button', { name: 'Remove attachment', exact: true }).click()
    await page.getByRole('button', { name: 'Remove permanently', exact: true }).click()
    await expect(page.getByText('No drawings attached for this reporting week yet.')).toBeVisible()
    expect(attachments.size).toBe(0)
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6k9sAAAAASUVORK5CYII=', 'base64')
    await page.getByLabel('Attach drawing file').setInputFiles([
      { name: 'SectionA.png', mimeType: 'image/png', buffer: png },
      { name: 'Unsupported.dwg', mimeType: 'application/octet-stream', buffer: png },
      { name: 'Rejected.png', mimeType: 'image/png', buffer: png },
      { name: 'SectionB.png', mimeType: 'image/png', buffer: png },
    ])
    await expect(page.getByText('2 attached · 2 failed', { exact: true })).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('Unsupported.dwg')
    await expect(page.getByRole('alert')).toContainText('Rejected.png: Upload rejected')
    expect(attachments.size).toBe(2)
    await page.reload()
    await expect(page.getByRole('button', { name: 'SectionA.png', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'SectionB.png', exact: true })).toBeVisible()
    await page.getByLabel('Select reporting week').selectOption('s55')
    await expect(page.getByText('No drawings attached for this reporting week yet.')).toBeVisible()
    await expect(page.getByRole('img', { name: 'Foundation.png' })).toHaveCount(0)
    await expect(selection.getByRole('button', { name: 'Concrete', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(selection.getByRole('button', { name: 'Drainage', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await expect(selection.getByRole('button', { name: 'Plumbing', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('heading', { name: 'Construction Intelligence Dashboard' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Executive overview 55' })).toBeVisible()
    await checkApprovalLayout()
    const submissions = page.getByRole('region', { name: 'Engineering Submission Summary' })
    const engineering = submissions.getByRole('region', { name: 'Engineering', exact: true })
    const construction = submissions.getByRole('region', { name: 'Construction', exact: true })
    await expect(engineering.getByText('12', { exact: true })).toBeVisible()
    await expect(engineering.getByText('8', { exact: true })).toBeVisible()
    await expect(construction.getByText('4', { exact: true })).toBeVisible()
    const cardColor = async (group: typeof engineering, label: string) =>
      group.getByText(label, { exact: true }).evaluate(el => getComputedStyle(el.parentElement!).backgroundColor)
    const engineeringColor = await cardColor(engineering, 'Submitted')
    expect(await cardColor(engineering, 'Total Transmittals')).toBe(engineeringColor)
    expect(await cardColor(construction, 'Submitted')).not.toBe(engineeringColor)

    await expect(page.getByRole('heading', { name: 'Executive overview 56' })).toHaveCount(0)
    await expect(page.locator('.bolt-dashboard')).toHaveCSS('--dt-primary', '#087F5B')
    for (const id of ['WGT-011', 'WGT-012', 'WGT-036', 'WGT-037']) await expect(page.getByRole('region', { name: `Hidden ${id}` })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Hierarchy WGT-025' }).getByText('Drawings 55', { exact: true })).toBeHidden()
    await page.emulateMedia({ media: 'print' })
    await expect(page.getByRole('region', { name: 'Hierarchy WGT-025' }).getByText('Drawings 55', { exact: true })).toBeVisible()
    await expect(page.locator('.bolt-print-context').first()).toContainText('Executive overview 55')
    await expect(page.getByRole('navigation', { name: 'Dashboard sections' })).toBeHidden()
    const wide = page.getByRole('region', { name: 'Wide print table', exact: true })
    await expect(wide.locator('xpath=..')).toHaveCSS('page', 'online-landscape')
    await expect(page.getByRole('region', { name: 'Hierarchy WGT-025' }).locator('xpath=..')).toHaveCSS('page', 'online-portrait')
    await expect(page.locator('.bolt-dashboard > header')).toBeHidden()
    const clipped = await wide.locator('table').evaluate(table => table.scrollWidth > table.clientWidth + 2)
    expect(clipped).toBe(false)
    if (mode === 'ready' || mode === 'matrix') {
      const path = testInfo.outputPath('bolt-report.pdf')
      await page.pdf({ path, preferCSSPageSize: true, printBackground: true })
      const orientations: boolean[] = []
      const parsePdf = createRequire(import.meta.url)('pdf-parse')
      const pdf = await parsePdf(readFileSync(path), { pagerender: async (pdfPage: any) => {
        const content = await pdfPage.getTextContent()
        orientations.push(pdfPage.view[2] > pdfPage.view[3])
        for (const item of content.items) expect(item.transform[4] + item.width).toBeLessThan(pdfPage.view[2] - 10)
        return content.items.map((item: any) => item.str).join(' ')
      } })
      expect(orientations).toContain(true)
      expect(orientations).toContain(false)
      expect(pdf.text).toContain('Column 9')
      expect(pdf.text).toContain('R34-C9')
      expect(pdf.text).not.toContain('Single-floor lift installation')
      expect(pdf.text).not.toContain('Project-wide activity')
      if (mode === 'matrix') {
        expect(pdf.numpages).toBeLessThan(70)
        expect(pdf.text).toContain('L45')
        expect(pdf.text).toContain('Activity 211: Cable Tray')
        expect(pdf.text).toContain('Unresolved multi-floor activity')
        expect((pdf.text.match(/100\.0%/g) ?? []).length).toBeGreaterThanOrEqual(211 * 45)
        const matrixPrint = page.getByRole('region', { name: 'Trade progress by level', exact: true })
        await expect(matrixPrint.locator('.bolt-matrix-screen')).toBeHidden()
        await expect(matrixPrint.locator('.bolt-matrix-band')).toHaveCount(5)
        const firstBand = matrixPrint.locator('.bolt-matrix-band').first()
        const metrics = await firstBand.locator('tbody tr:not(:has(td[colspan]))').first().evaluate(row => ({ height: row.getBoundingClientRect().height, nameWidth: row.querySelector('td:nth-child(2)')!.getBoundingClientRect().width }))
        expect(metrics.height).toBeLessThan(70)
        expect(metrics.nameWidth).toBeGreaterThan(250)
        console.log(`211 activities × 45 floors: complete test report prints ${pdf.numpages} A4 pages`)
      }

    }
    await page.emulateMedia({ media: 'screen' })
    await expect(page.locator('.bolt-matrix-band')).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByRole('heading', { name: 'Executive overview 55' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Show navigation', exact: true })).toBeVisible()
    const mobilePhase = await page.getByRole('region', { name: 'Phase width check', exact: true }).boundingBox()
    const mobileGantt = await page.getByRole('region', { name: 'Trade schedule width check', exact: true }).boundingBox()
    expect(mobileGantt!.y).toBeGreaterThan(mobilePhase!.y)
    expect(Math.abs(mobileGantt!.width - mobilePhase!.width)).toBeLessThan(2)
    if (mode === 'ready') await page.screenshot({ path: testInfo.outputPath('bolt-mobile.png'), fullPage: true })
    expect(reads.some(read => read.table.endsWith('_widgets') && read.report === 'eq.r55')).toBe(true)
  }
  await page.getByRole('button', { name: 'Show navigation', exact: true }).click()
  await page.getByRole('button', { name: 'Weekly Report', exact: true }).click()
  await expect(page).toHaveURL(/tab=weekly_report/)
  await expect(page.locator('html')).not.toHaveClass(/bolt-dashboard-printing/)
  expect(errors).toEqual([])
})

test('Progress variance expands from phase names to trade names across reporting weeks', async ({ page }) => {
  const tradeLookups: string[] = []
  const varianceTitle = 'Progress Variance Contributors & Recovery'
  await page.route('https://sample.supabase.co/**', async route => {
    const request = route.request()
    const uri = new URL(request.url())
    const table = uri.pathname.split('/').pop()
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = request.headers().accept?.includes('object') ? project : [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'other_project' }
    if (table === 'dbp6_0008_dashboard_structures') {
      data = structures.filter(row => !uri.searchParams.has('structure_id') || `eq.${row.structure_id}` === uri.searchParams.get('structure_id'))
        .map(row => ({ ...row, structure_plan: { pages: [{ page_id: 'progress', title: 'Progress', widgets: [{ widget_id: 'WGT-018' }] }] } }))
    }
    if (table === 'dbp6_0008_dashboard_designs') data = [{ design_id: 'design', design_specification: {} }]
    if (table === 'dbp6_0015_trades') {
      const profile = request.headers()['accept-profile'] ?? 'public'
      tradeLookups.push(profile)
      if (profile === 'other_project') {
        expect(uri.searchParams.get('trade_code')).toBe('in.(EL,PL)')
        data = [{ trade_code: 'PL', trade_name: 'Plumbing Works' }]
      } else {
        expect(uri.searchParams.get('dgt_tradecode')).toBe('in.(EL)')
        data = [{ dgt_tradecode: 'EL', dgt_tradename: 'Electrical Works' }]
      }
    }
    if (table === 'dbp6_0008_dashboard_widgets') {
      const current = uri.searchParams.get('report_id') === 'eq.r56'
      const ast = current ? {
        type: 'data_table', title: varianceTitle, semantic_role: 'progress_variance_contribution',
        content: {
          summary: { net_variance_pp: -1.23456 },
          columns: [
            { key: 'phase_code', label: 'Phase' }, { key: 'trade_code', label: 'Trade' },
            { key: 'net_contribution_pp', label: 'Net Contribution (pp)', data_type: 'number' },
            { key: 'recovery_feasibility', label: 'Recovery Feasibility' },
          ],
          rows: [
            { row_type: 'trade_contributor', phase_code: 'CN', trade_code: 'PL', net_contribution_pp: -1.23456, recovery_feasibility: null },
            { row_type: 'phase_subtotal', phase_code: 'CN', net_contribution_pp: -1.23456 },
            { row_type: 'phase_subtotal', phase_code: 'AUH', behind_plan_contribution_pp: 0.0081, ahead_of_plan_offset_pp: 0, net_contribution_pp: -0.0081 },
            { row_type: 'phase_subtotal', phase_code: 'HO', behind_plan_contribution_pp: 0, ahead_of_plan_offset_pp: 0, net_contribution_pp: 0, activity_count: 47 },
            { row_type: 'trade_contributor', phase_code: 'HO', trade_code: 'ZZ', behind_plan_contribution_pp: 0, ahead_of_plan_offset_pp: 0, net_contribution_pp: 0 },
            { row_type: 'phase_subtotal', phase_code: 'EN', behind_plan_contribution_pp: 2, ahead_of_plan_offset_pp: 1, net_contribution_pp: -1 },
            { row_type: 'trade_contributor', phase_code: 'EN', trade_code: 'EL', net_contribution_pp: -1, recovery_feasibility: null },
            { row_type: 'trade_contributor', phase_code: 'EN', trade_code: 'FP', trade_name: 'Fire Protection Works', behind_plan_contribution_pp: 1, ahead_of_plan_offset_pp: 0.5, net_contribution_pp: -0.5 },
            { row_type: 'trade_contributor', phase_code: 'EN', trade_code: 'ZZ', trade_name: 'Zero variance trade', behind_plan_contribution_pp: 1, ahead_of_plan_offset_pp: 0.00001, net_contribution_pp: -0.99999 },
          ],
        },
      } : {
        type: 'lookahead_table', title: 'Two-Week Lookahead', semantic_role: 'two_week_lookahead',
        content: { columns: [{ key: 'activity_name', label: 'Activity' }], rows: [{ activity_name: 'Lookahead activity' }] },
      }
      data = [{ widget_id: 'WGT-018', page_id: 'progress', widget_order: 1, widget_record_id: ast.semantic_role,
        widget_type: ast.type, widget_title: ast.title, widget_ast: ast, data_status: 'available' }]
    }
    await route.fulfill({ json: data })
  })

  await page.goto(url)
  const variance = page.getByRole('region', { name: varianceTitle, exact: true })
  await expect(variance.getByText('Project total', { exact: true })).toBeVisible()
  await expect(variance.getByText('Handover', { exact: true })).toHaveCount(0)
  await expect(variance.getByText('Authorities', { exact: true })).toHaveCount(0)
  await expect(variance.getByRole('cell', { name: 'CN', exact: true })).toHaveCount(0)
  await expect(variance.getByText('Plumbing Works', { exact: true })).toBeHidden()
  await variance.getByRole('button', { name: 'Expand Construction', exact: true }).click()
  const plumbing = variance.getByRole('row').filter({ hasText: 'Plumbing Works' })
  await expect(plumbing.getByRole('cell', { name: '-1.2346', exact: true })).toHaveCSS('text-align', 'center')
  await expect(plumbing.getByRole('cell', { name: 'Not Assessed', exact: true })).toHaveCSS('text-align', 'center')
  await expect(variance.getByRole('columnheader', { name: 'Net Contribution (pp)', exact: true })).toHaveCSS('text-align', 'center')
  await expect(plumbing.getByRole('cell', { name: 'Plumbing Works', exact: true })).toHaveCSS('text-align', 'left')
  await expect(plumbing.getByRole('cell', { name: 'Not Assessed', exact: true })).toBeVisible()
  await expect(variance.getByRole('cell', { name: 'PL', exact: true })).toHaveCount(0)
  await variance.getByRole('button', { name: 'Collapse Construction', exact: true }).click()
  await expect(plumbing).toBeHidden()
  await variance.getByRole('button', { name: 'Expand Engineering', exact: true }).click()
  await expect(variance.getByText('Electrical Works', { exact: true })).toBeVisible()
  await expect(variance.getByText('Fire Protection Works', { exact: true })).toBeVisible()
  await expect(variance.getByText('Zero variance trade', { exact: true })).toHaveCount(0)
  expect(tradeLookups).toEqual(['other_project', 'public'])

  await page.getByLabel('Select reporting week').selectOption('s55')
  const lookahead = page.getByRole('region', { name: 'Two-Week Lookahead', exact: true })
  await expect(lookahead.getByText('Lookahead activity', { exact: true })).toBeVisible()
  await expect(lookahead.getByRole('columnheader', { name: 'Phase / Trade', exact: true })).toHaveCount(0)
  expect(tradeLookups).toHaveLength(2)
})

test('Dashboard renders supplied phase, type and safety data and distinguishes missing weekly plans from zero', async ({ page }) => {
  const placements = ['WGT-013', 'WGT-005', 'WGT-046', 'WGT-041'].map(widget_id => ({ widget_id }))
  await page.route('https://sample.supabase.co/**', async route => {
    const request = route.request()
    const uri = new URL(request.url())
    const table = uri.pathname.split('/').pop()
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = request.headers().accept?.includes('object') ? project : [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'other_project' }
    if (table === 'dbp6_0008_dashboard_structures') {
      data = structures.filter(row => !uri.searchParams.has('structure_id') || `eq.${row.structure_id}` === uri.searchParams.get('structure_id'))
        .map(row => ({ ...row, structure_plan: { pages: [{ page_id: 'report', title: 'Progress', widgets: placements }] } }))
    }
    if (table === 'dbp6_0008_dashboard_designs') data = [{ design_id: 'design', design_specification: {} }]
    if (table === 'dbp6_0008_dashboard_widgets') {
      const latest = uri.searchParams.get('report_id') === 'eq.r56'
      const widgets = [
        {
          id: 'WGT-013', type: 'data_table', title: 'Progress by Phase', content: {
            columns: [{ field: 'phase_name', label: 'Phase' }, { field: 'planned_percent_complete', label: 'Planned Progress %' }],
            rows: [{ phase_code: 'CN', phase_name: null, planned_percent_complete: 24.5 },
              { phase_code: 'GN', phase_name: 'Project-wide progress', planned_percent_complete: 27.5 }],
          },
        },
        {
          id: 'WGT-005', type: 'composite', title: 'Overall Engineering Status', content: { components: [{
            component_type: 'data_table', title: 'Engineering Status by Type',
            columns: [{ key: 'type_code', label: 'Type Code' }, { key: 'type_name', label: 'Type Name' }, { key: 'total', label: 'Total' }],
            rows: [{ type_code: 'DWG', type_name: null, total: 25 }, { type_code: 'MAT', type_name: 'Materials for review', total: 3 }],
            totals_row: { type_code: 'TOTAL', type_name: null, total: 28 },
          }] },
        },
        {
          id: 'WGT-046', type: 'kpi_group', title: 'Safety Performance Indicators', content: latest ? {
            cards: [{ label: 'Lost Time Injuries', row_label: 'Outcome Indicators',
              primary_metric: { value: 0, basis: 'Year to date', unit: 'cases' }, comparison_metric: { value: 0, basis: 'Since inception' } },
            { label: 'Total Man-hours Worked', row_label: 'Workforce Exposure',
              primary_metric: { value: 1682208, basis: 'Year to date' }, comparison_metric: { display_value: '2,386,868', basis: 'Since inception' } }],
          } : { sections: [{ title: 'Outcome Indicators', cards: [{ label: 'Lost Time Injuries', value: 0, supporting_metrics: [{ value: 4 }] }] }] },
        },
        {
          id: 'WGT-041', type: 'data_table', title: 'KPI Performance Detail', content: {
            columns: [{ key: 'kpi_name', label: 'KPI' }, { key: 'weekly_planned_quantity', label: 'Weekly Planned Qty' }, { key: 'weekly_actual_quantity', label: 'Weekly Actual Qty' }],
            rows: [{ kpi_name: 'Block Works', weekly_planned_quantity: latest ? null : 0, weekly_actual_quantity: 24 }],
          },
        },
      ]
      data = widgets.map((widget, widget_order) => ({ page_id: 'report', widget_order, widget_id: widget.id, widget_type: widget.type,
        widget_title: widget.title, widget_ast: widget, widget_record_id: `${latest}-${widget.id}`, data_status: 'available' }))
    }
    await route.fulfill({ json: data })
  })

  await page.goto(url)
  const phases = page.getByRole('region', { name: 'Progress by Phase', exact: true })
  await expect(phases.getByRole('row').nth(1)).toContainText('Project-wide progress')
  await expect(phases.getByRole('row').filter({ hasText: 'Construction' })).toContainText('24.5')
  const engineering = page.getByRole('region', { name: 'Overall Engineering Status', exact: true })
  await expect(engineering.getByRole('row').filter({ hasText: 'DWG' })).toContainText('Shop Drawings')
  await expect(engineering.getByRole('row').filter({ hasText: 'MAT' })).toContainText('Materials for review')
  const safety = page.getByRole('region', { name: 'Safety Performance Indicators', exact: true })
  await expect(safety.getByText('Outcome Indicators', { exact: true })).toBeVisible()
  await expect(safety.getByText('Year to date · Since inception 0', { exact: true })).toBeVisible()
  await expect(safety.getByText('1,682,208', { exact: true })).toBeVisible()
  await expect(safety.getByText('Year to date · Since inception 2,386,868', { exact: true })).toBeVisible()
  const kpis = page.getByRole('region', { name: 'KPI Performance Detail', exact: true })
  const missingPlan = kpis.getByText('Weekly planned quantities are unavailable for this update.', { exact: true })
  await expect(missingPlan).toBeVisible()
  await expect(kpis.getByRole('row').filter({ hasText: 'Block Works' }).getByRole('cell').nth(1)).toHaveText('—')
  await page.getByLabel('Select reporting week').selectOption('s55')
  await expect(kpis.getByRole('row').filter({ hasText: 'Block Works' }).getByRole('cell').nth(1)).toHaveText('0')
  await expect(missingPlan).toHaveCount(0)
  await expect(safety.getByText('ITD 4', { exact: true })).toBeVisible()
})
