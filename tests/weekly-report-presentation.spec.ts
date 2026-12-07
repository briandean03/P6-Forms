import { formatReportNarrative, formatReportText, formatReportValue } from '../src/lib/reportPrecision'
import { test, expect } from '@playwright/test'
import { visibleWeeklyColumns, prepareWeeklyTable, prepareWeeklyChart, weeklyScheduleDelayHeadline } from '../src/lib/weeklyReportPresentation'
import { weeklySeriesColor } from '../src/lib/weeklyReportDesign'

test('promotes the supplied schedule delay without using unrelated comparison values', () => {
  const card = { label: 'Overall Schedule Status', value: 'Delayed', comparison_label: 'calendar days beyond reference completion', comparison_value: 143 }
  expect(weeklyScheduleDelayHeadline(card)).toBe('143 days Delayed')
  expect(weeklyScheduleDelayHeadline({ ...card, comparison_value: 25 })).toBe('25 days Delayed')
  expect(weeklyScheduleDelayHeadline({ ...card, comparison_value: 1 })).toBe('1 day Delayed')
  expect(weeklyScheduleDelayHeadline({ ...card, comparison_value: null })).toBeNull()
  expect(weeklyScheduleDelayHeadline({ ...card, comparison_label: 'Previous reporting week' })).toBeNull()
  expect(weeklyScheduleDelayHeadline({ ...card, value: 'On Track' })).toBeNull()
  expect(weeklyScheduleDelayHeadline({ ...card, label: 'Another KPI' })).toBeNull()
})

test('hides metadata by key or label without hiding unrelated floats and data', () => {
  const keys = ['activity_id', 'wbs_code', 'WBS Name', 'is_critical', 'is_longest_path', 'float_path_order', 'float_order', 'status', 'total_float', 'planned_percent']
  expect(visibleWeeklyColumns(keys.map(key => ({ key }))).map(column => column.key)).toEqual(['activity_id', 'total_float', 'planned_percent'])
  expect(visibleWeeklyColumns([{key:'opaque',label:'WBS'}, {key:'other',label:'Critical Path'}])).toEqual([])
})

test('orders and names phase comparison rows without mutating source records', () => {
  const rows = ['GN','CO','AUH','UNASSIGNED','TC','HO','MI','EN'].map(phase => ({ phase, planned: 0, actual: 12 }))
  const result = prepareWeeklyTable([{key:'phase'}, {key:'planned'}, {key:'actual'}], rows, 'Phase Progress Comparison')
  expect(result.rows.map(row => row.phase)).toEqual(['Milestone','Engineering','Construction','Close-Out / Handing Over','Authority Approvals','Final Testing and Commissioning'])
  expect(result.rows[0].planned).toBe(0)
  expect(rows[0].phase).toBe('GN')
})

test('keeps unrelated tables unchanged', () => {
  const rows = [{ phase:'GN', amount:5 }]
  expect(prepareWeeklyTable([{key:'phase'},{key:'amount'}],rows,'Payments').rows).toBe(rows)
})

test('preserves each curve timeline and explicit null gaps', () => {
  const result = prepareWeeklyChart([], [{name:'Planned',data:[{x:'2026-01-04',y:1},{x:'2026-01-11',y:null},{x:'2026-01-18',y:3}]},{name:'Actual',data:[{x:'2026-01-01',y:0},{x:'2026-01-08',y:2}]}])
  expect(result.series[0].points).toEqual([{name:'2026-01-04',Planned:1},{name:'2026-01-11',Planned:null},{name:'2026-01-18',Planned:3}])
  expect(result.chartData[0].name).toBe('2026-01-01')
  expect(result.series[1].points?.[0].Actual).toBe(0)
})

test('token strings never become invalid SVG colours', () => {
  expect(weeklySeriesColor({},'Actual','actual','#123456')).toBe('#123456')
  expect(weeklySeriesColor({colors:{primary:'#112233'}},'Planned','planned','#123456')).toBe('#112233')
})

test('preserves status distribution categories and count metrics', () => {
  expect(visibleWeeklyColumns([{ key: 'status_code', label: 'Status Code' }, { key: 'count', label: 'Count' }])).toHaveLength(2)
  expect(visibleWeeklyColumns([{ key: 'status_count' }, { key: 'status_a_count' }, { key: 'status_b' }, { key: 'status', label: 'Activity Status' }]).map(column => column.key)).toEqual(['status_count', 'status_a_count', 'status_b'])
})

test('caps report decimals while preserving identifiers and short values', () => {
  expect(formatReportText('Planned 1,073.0412, variance +12.2045%, and -51,505.9762 hours.'))
    .toBe('Planned 1,073.04, variance +12.20%, and -51,505.98 hours.')
  expect(formatReportText('A-123.456, v1.2.345, 10.200.3.4, 2026-10-11, 8.2%, and 7.25.'))
    .toBe('A-123.456, v1.2.345, 10.200.3.4, 2026-10-11, 8.2%, and 7.25.')
  expect(formatReportValue(52.9996)).toBe('53')
  expect(formatReportValue(7.5)).toBe('7.5')
})

test('rounds narrative quantities while keeping percentage and currency precision', () => {
  expect(formatReportNarrative('Planned 1,073.04, variance 12.20%, planned manhours 51,505.98 and AED 125.40.'))
    .toBe('Planned 1,073, variance 12.20%, planned manhours 51,506 and AED 125.40.')
})
