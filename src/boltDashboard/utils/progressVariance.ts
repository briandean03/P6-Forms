import type { WidgetAst, WidgetRow } from '../api/dashboardApi'
import { REPORT_PHASE_NAMES, orderReportPhases } from '../../lib/reportPhases'

type Row = Record<string, unknown>

const VARIANCE_ROLE = 'progress_variance_contribution'
const LABEL_COLUMNS = new Set(['hierarchy_label', 'phase_code', 'phase_name', 'trade_code', 'trade_name', 'contributor', 'contributor_code'])
const VARIANCE_FIELDS = ['behind_plan_contribution_pp', 'ahead_of_plan_offset_pp', 'net_contribution_pp']

function varianceDecimals(ast: WidgetAst) {
  const value = (ast.render_options as Row | undefined)?.percentage_point_decimals
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 20 ? value : 4
}

function hasDisplayedZero(row: Row, format: Intl.NumberFormat) {
  return VARIANCE_FIELDS.some(field => {
    const value = row[field]
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return false
    const number = Number(value)
    return Number.isFinite(number) && format.format(Math.abs(number)) === '0'
  })
}

function asRows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(row => row && typeof row === 'object' && !Array.isArray(row)) : []
}

function label(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function nameFor(code: string, ...candidates: unknown[]) {
  return candidates.map(label).find(name => name && name.toUpperCase() !== code)
}

function phaseCode(row: Row) {
  return label(row.phase_code).toUpperCase() || 'UNASSIGNED'
}

function tradeCode(row: Row) {
  return label(row.trade_code ?? row.contributor_code).toUpperCase()
}

function sourceRows(content: Row) {
  const rows = asRows(content.rows).filter(row => row.row_type === 'phase_subtotal' || row.row_type === 'trade_contributor')
  return rows.length ? rows : [
    ...asRows(content.phase_summaries).map(row => ({ ...row, row_type: 'phase_subtotal' })),
    ...asRows(content.contributors).map(row => ({ ...row, row_type: 'trade_contributor' })),
  ]
}

export function isProgressVariance(widget: WidgetRow) {
  return widget.widget_id === 'WGT-018' && (widget.widget_ast.semantic_role ?? widget.semantic_role) === VARIANCE_ROLE
}

function visibleVarianceRows(ast: WidgetAst, format: Intl.NumberFormat) {
  const rows = sourceRows(ast.content)
  const hiddenPhases = new Set(rows.filter(row => row.row_type === 'phase_subtotal' && hasDisplayedZero(row, format)).map(phaseCode))
  return rows.filter(row => !hiddenPhases.has(phaseCode(row)) && !hasDisplayedZero(row, format))
}

function varianceFormatter(ast: WidgetAst) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: varianceDecimals(ast) })
}

export function varianceTradeCodes(widgets: WidgetRow[]) {
  return [...new Set(widgets.filter(isProgressVariance).flatMap(widget => visibleVarianceRows(widget.widget_ast, varianceFormatter(widget.widget_ast))
    .filter(row => row.row_type === 'trade_contributor' && !nameFor(tradeCode(row), row.trade_name, row.trade_label))
    .map(tradeCode).filter(Boolean)))].sort()
}

export function progressVarianceHierarchy(ast: WidgetAst, tradeNames: ReadonlyMap<string, string>): WidgetAst {
  const content = ast.content
  if (!sourceRows(content).length) return ast
  const format = varianceFormatter(ast)
  const rows = visibleVarianceRows(ast, format)

  const options = (ast.render_options ?? {}) as Row
  const summary = (content.summary ?? {}) as Row
  const groups = new Map<string, { phase?: Row; trades: Row[] }>()
  for (const row of rows) {
    const code = phaseCode(row)
    const group = groups.get(code) ?? { trades: [] }
    if (row.row_type === 'phase_subtotal') group.phase = row
    else group.trades.push(row)
    groups.set(code, group)
  }

  const totalId = 'progress-variance:total'
  const totals = {
    behind_plan_contribution_pp: summary.gross_behind_plan_pp,
    ahead_of_plan_offset_pp: summary.gross_ahead_of_plan_pp,
    net_contribution_pp: summary.net_variance_pp,
  }
  const hasVisibleRows = rows.length > 0
  const showTotal = options.show_net_project_total !== false && Object.values(totals).some(value => value != null)
    && !hasDisplayedZero(totals, format)
  const hierarchy: Row[] = showTotal ? [{
    ...totals, row_type: 'project_total', row_id: totalId, parent_id: null,
    hierarchy_label: 'Project total', hierarchy_level: 0, is_expandable: hasVisibleRows,
  }] : []
  const phaseLevel = showTotal ? 1 : 0
  for (const { phase_code: code } of orderReportPhases([...groups.keys()].map(phase_code => ({ phase_code })))) {
    const { phase, trades } = groups.get(code)!
    const id = `phase:${code}`
    const phaseName = nameFor(code, phase?.phase_name, phase?.phase_label, trades[0]?.phase_name, trades[0]?.phase_label)
      ?? REPORT_PHASE_NAMES[code] ?? ({ ML: 'Milestones', UNASSIGNED: 'Unassigned' } as Record<string, string>)[code]
      ?? 'Phase name unavailable'
    hierarchy.push({
      ...phase, row_type: 'phase_subtotal', phase_code: code,
      phase_name: phaseName, hierarchy_label: phaseName, row_id: id,
      parent_id: showTotal ? totalId : null, hierarchy_level: phaseLevel, is_expandable: trades.length > 0,
    })
    const tradeOccurrences = new Map<string, number>()
    for (const trade of trades) {
      const code = tradeCode(trade)
      const occurrence = (tradeOccurrences.get(code) ?? 0) + 1
      tradeOccurrences.set(code, occurrence)
      const tradeName = nameFor(code, trade.trade_name, trade.trade_label, tradeNames.get(code))
        ?? (code === 'GN' ? 'General' : code ? 'Trade name unavailable' : 'Unassigned trade')
      hierarchy.push({
        ...trade, trade_name: tradeName, hierarchy_label: tradeName,
        row_id: `${id}:trade:${encodeURIComponent(code)}:${occurrence}`, parent_id: id,
        hierarchy_level: phaseLevel + 1, is_expandable: false,
      })
    }
  }

  const columns = asRows(content.columns).filter(column => !LABEL_COLUMNS.has(String(column.key)))
    .map(source => {
      const column = { ...source, alignment: 'center' }
      const key = String(source.key)
      if (key.endsWith('_pp')) return { ...column, decimal_places: varianceDecimals(ast) }
      if (key === 'recovery_feasibility') return { ...column, null_label: options.null_recovery_label ?? 'Not Assessed' }
      if (key === 'programme_impact') return { ...column, null_label: options.null_programme_impact_label ?? 'Unverified' }
      return column
    })
  return {
    ...ast,
    type: 'hierarchical_table',
    interaction: { type: 'hierarchical_expand', controls: ['expand_collapse'], drilldown_levels: ['phase', 'trade'] },
    content: {
      ...content,
      grouping_hierarchy: ['phase_code', 'trade_code'],
      rows: hierarchy,
      columns: [{ key: 'hierarchy_label', label: 'Phase / Trade', data_type: 'text' }, ...columns],
      hierarchy: {
        row_id_field: 'row_id', parent_id_field: 'parent_id', level_field: 'hierarchy_level',
        expandable_field: 'is_expandable', default_expand_level: phaseLevel,
      },
      footnote: content.footnote ?? options.footnote,
    },
  }
}

export function applyProgressVarianceHierarchy(widget: WidgetRow, tradeNames: ReadonlyMap<string, string>): WidgetRow {
  if (!isProgressVariance(widget)) return widget
  const ast = progressVarianceHierarchy(widget.widget_ast, tradeNames)
  return ast === widget.widget_ast ? widget : { ...widget, widget_type: ast.type, widget_ast: ast }
}
