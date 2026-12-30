import { expect, test } from '@playwright/test'

const project = { dgt_dbp6bd00projectdataid: '00000000-0000-0000-0000-000000000001', dgt_projectid: 'P2', dgt_projectname: 'Test Project' }
const widgets = [
  { widget_id: 'WGT-013', title: 'Progress by Phase', type: 'data_table', content: {
    columns: [
      { field: 'phase_label', column_id: 'phase', label: 'Phase' },
      { field: 'planned_percent_complete', label: 'Planned Progress %', data_type: 'number', align: 'right' },
      { field: 'actual_percent_complete', label: 'Actual Progress %', data_type: 'number', align: 'right' },
    ],
    rows: [
      { phase_label: 'AUH', planned_percent_complete: 25.1234, actual_percent_complete: null },
      { phase_label: 'ML' },
      { phase_label: 'CN' },
      { phase_code: 'EN', phase_label: 'EN' },
      { phase_label: 'FTC' },
      { phase_code: 'GN', phase_label: 'GN' },
      { phase_label: 'HO' },
    ],
  } },
  { widget_id: 'WGT-029', title: 'QA/QC Discipline Breakdown', type: 'bar_chart', content: {
    data: [
      { discipline_code: 'CIV', discipline_name: 'Civil', open_items_count: 11, overdue_items_count: null },
      { discipline_code: 'MEP', discipline_name: 'MEP', open_items_count: 0, overdue_items_count: null },
    ],
    totals: { open_items_count: 11, overdue_items_count: 1 },
    category_field: 'discipline_code',
    category_label_field: 'discipline_name',
    series: [
      { key: 'open_items_count', label: 'Open Items', semantic_color: 'warning' },
      { key: 'overdue_items_count', label: 'Open Over 14 Days', semantic_color: 'critical' },
    ],
  } },
  { widget_id: 'WGT-050', title: 'Authority Document and Inspection Performance', type: 'data_table', content: {
    summary: { documents_listed: 1, inspections_recorded: 0 },
    sections: [
      { title: 'Authority Document Performance', section_id: 'documents', columns: [
        { key: 'document_type', label: 'Document Type' }, { key: 'submitted', label: 'Submitted' },
      ], rows: [{ document_type: 'Building permit', submitted: null }] },
      { title: 'Authority Inspection Performance', section_id: 'inspection', columns: [
        { key: 'inspection_type', label: 'Inspection Type' },
      ], rows: [], empty_state: { message: 'No inspections are available.' } },
    ],
  } },
  { widget_id: 'WGT-005', title: 'Overall Engineering Status', type: 'composite', content: {
    components: [
      { component_type: 'donut_chart', data: [{ status_code: 'A', count: 2 }],
        center_total: 10, percentage_base: 'total_transmittals', percentage_precision: 1,
        separate_non_status_metrics: [
          { key: 'planned_submissions_to_datadate', label: 'Planned Submissions to Data Date', value: 8 },
          { key: 'submitted_to_datadate', label: 'Actual Submissions to Data Date', value: 3 },
          { key: 'overdue_not_submitted', label: 'Overdue Submissions (Not Submitted)', value: 0 },
          { key: 'awaiting_verification', label: 'Awaiting verification', value: null },
        ],
      },
      { component_type: 'data_table', title: 'Engineering Status Counts by Discipline',
        columns: [{ key: 'discipline', label: 'Discipline' }, { key: 'total', label: 'Total' }],
        rows: [{ discipline: 'CIV', total: 10 }], totals_row: { discipline: 'All Disciplines', total: 10 },
      },
    ],
  } },
]
const olderWidgets = [
  { ...widgets[0], content: { columns: [{ key: 'phase', label: 'Phase' }], rows: [{ phase: 'Construction' }] } },
  { ...widgets[1], type: 'grouped_bar_chart', content: {
    rows: [{ discipline_code: 'STR', open_items_count: 7, overdue_items_count: 1 }],
    totals: { closed_items_count: 18 },
  } },
  { ...widgets[2], content: { columns: [{ key: 'requirement', label: 'Requirement' }], rows: [{ requirement: 'Design review' }] } },
  { ...widgets[3], content: { components: [{ component_type: 'donut_chart',
    submission_annotation: { planned_submissions_to_datadate: 12, under_review_over_14_days: 4 },
    content: { data: [{ status_code: 'B', count: 7 }] },
  }] } },
]
const exceptionRegister = {
  widget_id: 'WGT-028', title: 'QA/QC Open Items and Overdue Exceptions', type: 'exception_table',
  render_options: { qaqc_exception_register: { enabled: true, aging_policy: { threshold_days: 14 } } },
  content: {
    rows: [{
      row_id: 'ncr-1', document_reference: 'NCR-001', document_type: 'NCR', description: 'Coordination issue',
      discipline: 'CIV', status_label: 'Open', revision: 0, age_days: 18, overdue_days: 4, open_date: '2026-09-30',
      response_date: null, date_issued_to_contractor: null,
    }],
    totals: { exception_count: 1, total_open_count: 8 },
  },
}
const paymentRegister = {
  widget_id: 'WGT-042', title: 'Payment Status', type: 'data_table',
  data_qualification: { reporting_data_date: '2026-10-18' },
  render_options: { payment_status_register: {
    enabled: true, expand_widget: { enabled: true }, pagination: { enabled: true, page_size: 10 },
    summary: { enabled: true, metrics: [
      { key: 'listed', label: 'Listed IPC Amount', calculation: 'sum', value_field: 'ipc_amount', format: 'compact_number' },
      { key: 'latest', label: 'Latest Recorded IPC', calculation: 'latest_record_value', value_field: 'ipc_amount', format: 'compact_number' },
    ] },
  } },
  content: {
    columns: [{ key: 'payment_reference', label: 'Payment Reference' }, { key: 'payment_date', label: 'Payment Date', data_type: 'date' }],
    rows: [
      { payment_reference: 'IPC-UNDATED', payment_date: null, status: 'Received', ipa_amount: 0, ipc_amount: 0 },
      { payment_reference: 'IPC-OLD', payment_date: '2026-08-01', status: 'Under Review', ipc_amount: 1_000_000 },
      { payment_reference: 'IPC-NEW', payment_date: '2026-10-01', status: 'Certified', ipc_amount: 2_000_000 },
    ],
  },
}
const structures = [57, 56].map(week => ({
  structure_id: `s${week}`, report_id: `r${week}`, project_id: 'P2', week_num: week,
  data_date: week === 57 ? '2026-10-18' : '2026-10-11', dashboard_title: 'Weekly dashboard',
  is_approved: true, design_id: 'test-design', structure_version: '1',
  structure_plan: { pages: [{ page_id: 'summary', title: 'Summary', widgets: (week === 57 ? [...widgets, exceptionRegister, paymentRegister] : olderWidgets).map((widget, index) => ({
    widget_id: widget.widget_id, display_order: index, grid: { column_span: 12 },
  })) }] },
}))

test('weekly dashboard renders populated and missing values across widget payload formats', async ({ page }) => {
  await page.route('https://sample.supabase.co/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const table = url.pathname.split('/').pop()
    let data: unknown = []
    if (table === 'dbp6_0000_projectdata') data = request.headers().accept?.includes('object') ? project : [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'other_project' }
    if (table === 'dbp6_0008_dashboard_structures') {
      const id = url.searchParams.get('structure_id')
      data = id ? structures.find(row => `eq.${row.structure_id}` === id) : structures
    }
    if (table === 'dbp6_0008_dashboard_designs') {
      data = { design_id: 'test-design', design_name: 'Test design', design_version: '1', design_specification: {} }
    }
    if (table === 'dbp6_0008_dashboard_widgets') {
      const week = url.searchParams.get('report_id') === 'eq.r57' ? 57 : 56
      data = (week === 57 ? [...widgets, exceptionRegister, paymentRegister] : olderWidgets).map((ast, index) => ({
        widget_id: ast.widget_id, report_id: `r${week}`, structure_id: `s${week}`, project_id: 'P2',
        widget_type: ast.type, widget_title: ast.title, widget_ast: JSON.stringify(ast),
        widget_record_id: `w${week}-${index}`, widget_order: index, page_id: 'summary', data_status: 'partial',
      }))
    }
    await route.fulfill({ json: data })
  })

  await page.goto(`/?view=app&project=${project.dgt_dbp6bd00projectdataid}&schema=other_project&tab=online_weekly_dashboard`)
  const phase = page.getByRole('region', { name: 'Progress by Phase' })
  await expect(phase.locator('tbody tr > td:first-child')).toHaveText(['General', 'Engineering', 'CN', 'HO', 'AUH', 'FTC', 'ML'], { timeout: 30_000 })
  await expect(phase.getByRole('row', { name: /AUH/ }).getByRole('cell')).toHaveText(['AUH', '25.12', '—'])
  const quality = page.getByRole('region', { name: 'QA/QC Discipline Breakdown' })
  await expect(quality).toHaveCount(0)
  const exceptions = page.getByRole('region', { name: 'QA/QC Open Items and Overdue Exceptions' })
  await expect(exceptions).toHaveClass(/md:col-span-12/)
  await expect(exceptions.getByText('Total open', { exact: true }).locator('..')).toContainText('8')
  await expect(exceptions.getByText('Within threshold', { exact: true }).locator('..')).toContainText('7')
  await expect(exceptions.getByRole('article')).toContainText('NCR-001')
  await expect(exceptions.getByRole('article')).toContainText('4 days overdue')
  await expect(exceptions.getByRole('article').getByText('Not recorded', { exact: true })).toHaveCount(2)
  const authority = page.getByRole('region', { name: 'Authority Document and Inspection Performance' })
  await expect(authority.getByRole('cell', { name: 'Building permit' })).toBeVisible()
  await expect(authority.getByRole('cell', { name: '—', exact: true })).toHaveCount(1)
  await expect(authority.getByRole('columnheader', { name: 'Inspection Type' })).toBeVisible()
  await expect(authority.getByRole('cell', { name: 'No inspections are available.' })).toBeVisible()
  const engineering = page.getByRole('region', { name: 'Overall Engineering Status' })
  await expect(engineering.getByText('20.0%', { exact: true })).toBeVisible()
  await expect(engineering.getByText('Planned Submissions to Data Date', { exact: true }).locator('..')).toContainText('8')
  await expect(engineering.getByText('Actual Submissions to Data Date', { exact: true }).locator('..')).toContainText('3')
  await expect(engineering.getByText('Overdue Submissions (Not Submitted)', { exact: true }).locator('..')).toContainText('0')
  await expect(engineering.getByText('Awaiting verification', { exact: true }).locator('..')).toContainText('—')
  await expect(engineering.getByText('Under review over 14 days')).toHaveCount(0)
  await expect(engineering.getByText('Status C not resubmitted over 14 days', { exact: true })).toHaveCount(0)
  await expect(engineering.getByRole('cell', { name: 'All Disciplines' })).toBeVisible()

  const payments = page.getByRole('region', { name: 'Payment Status', exact: true })
  const sortPayments = payments.getByLabel('Sort payments by date')
  const paymentReferences = payments.locator('tbody tr > td:first-child > span:first-child')
  await expect(payments.getByText('Reporting data date: 18 Oct 2026')).toBeVisible()
  const listed = payments.getByText('Listed IPC Amount', { exact: true }).locator('..')
  await expect(listed).toContainText('3M')
  await expect(payments.getByText('Latest Recorded IPC', { exact: true }).locator('..')).toContainText('2M')
  await expect(payments.getByRole('row', { name: /IPC-UNDATED/ }).getByRole('cell', { name: '0.00', exact: true })).toHaveCount(2)
  await expect(sortPayments).toHaveValue('desc')
  await expect(paymentReferences).toHaveText(['IPC-NEW', 'IPC-OLD', 'IPC-UNDATED'])
  await sortPayments.selectOption({ label: 'Oldest first' })
  await expect(paymentReferences).toHaveText(['IPC-OLD', 'IPC-NEW', 'IPC-UNDATED'])
  await sortPayments.selectOption({ label: 'Newest first' })
  await expect(paymentReferences).toHaveText(['IPC-NEW', 'IPC-OLD', 'IPC-UNDATED'])

  await payments.getByRole('button', { name: 'Under Review · 1', exact: true }).click()
  await expect(paymentReferences).toHaveText(['IPC-OLD'])
  await expect(listed).toContainText('3M')
  await sortPayments.selectOption({ label: 'Oldest first' })
  await payments.getByRole('button', { name: 'Expand payment register' }).click()
  const expandedPayments = page.getByRole('dialog', { name: 'Payment Status' })
  await expect(expandedPayments.getByLabel('Sort payments by date')).toHaveValue('asc')
  await expect(expandedPayments.getByRole('row', { name: /IPC-OLD/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(expandedPayments).toBeHidden()
  await expect(paymentReferences).toHaveText(['IPC-OLD'])

  await page.getByLabel('Select reporting week').selectOption('s56')
  await expect(phase.getByRole('cell', { name: 'Construction' })).toBeVisible()
  await expect(quality).toHaveCount(0)
  await expect(authority.getByRole('cell', { name: 'Design review' })).toBeVisible()
  await expect(engineering.getByText('Planned submissions to data date').locator('..')).toContainText('12')
  await expect(engineering.getByText('Under review over 14 days', { exact: true }).locator('..')).toContainText('4')
})
