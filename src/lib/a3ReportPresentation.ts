// Widgets the landscape A3 mockup (A3_size_WR_new_design.docx) draws from.
// Used to decide whether a report has enough data for the mockup layout.
export const a3MockupWidgetIds = [
  'WGT-002', 'WGT-003', 'WGT-005', 'WGT-006', 'WGT-009', 'WGT-013', 'WGT-014', 'WGT-021',
  'WGT-025', 'WGT-031', 'WGT-032', 'WGT-033', 'WGT-039', 'WGT-040', 'WGT-042', 'WGT-043', 'WGT-044',
  'WGT-046', 'WGT-051',
] as const

export function isUnassignedA3Label(value: unknown): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === 'unassigned'
}

// Clean the A3 copy before any widget sorts, caps or groups its rows.
export function withoutUnassignedA3Entries(content: Record<string, unknown>): Record<string, unknown> {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

  function clean(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.filter(entry => !isUnassignedA3Label(entry) &&
        !(isRecord(entry) && Object.values(entry).some(isUnassignedA3Label))).map(clean)
    }
    if (isRecord(value)) {
      return Object.fromEntries(Object.entries(value)
        .filter(([key, entry]) => !isUnassignedA3Label(key) && !isUnassignedA3Label(entry))
        .map(([key, entry]) => [key, clean(entry)]))
    }
    return value
  }

  return clean(content) as Record<string, unknown>
}

// AI attribution is only shown when the widget itself says so. There is no
// confirmed widget-ID → AI mapping, so nothing is inferred from the widget type.
export function isAiGeneratedWidget(ast: Record<string, unknown>, content: Record<string, unknown>): boolean {
  const sources = [ast, content, ast.metadata, content.metadata]
    .filter((source): source is Record<string, unknown> => typeof source === 'object' && source !== null)
  return sources.some(source => source?.ai_generated === true || source?.generated_by_ai === true
    || source?.generation_source === 'ai')
}

export function reportPhotoCaption(photo: Record<string, unknown>): string {
  return [photo.caption_or_description, photo.caption, photo.description]
    .find((value): value is string => typeof value === 'string' && value.trim().length > 0)?.trim() ?? 'Caption unavailable'
}

export type Metric = Record<string, unknown> & { key?: unknown; label?: unknown; value?: unknown }

const asRecords = (value: unknown): Metric[] =>
  Array.isArray(value) ? value.filter((item): item is Metric => typeof item === 'object' && item !== null) : []

// Widgets ship KPI values in several shapes: kpis[], items[], metrics[],
// primary/context/summary metrics, sections[].cards[] and composite components.
export function widgetMetrics(content: Record<string, unknown>): Metric[] {
  const sections = asRecords(content.sections).flatMap(section => asRecords(section.cards))
  const components = asRecords(content.components).flatMap(component => {
    const inner = component.content
    return typeof inner === 'object' && inner !== null && !Array.isArray(inner)
      ? [{ ...component, ...(inner as Metric) }, ...widgetMetrics(inner as Record<string, unknown>)]
      : [component]
  })
  // Metric lists: kpis/items/metrics/cards and every "*_metrics" group the widget
  // supplies (primary_metrics, headline_metrics, supporting_metrics, ...).
  const lists = Object.entries(content)
    .filter(([key, value]) => Array.isArray(value) && (/^(kpis|items|metrics|cards)$/.test(key) || /_metrics$/.test(key)))
    .flatMap(([, value]) => asRecords(value))
  // Keyed maps: summary { open_count: 13 } and snapshot metrics { ltifr: { ytd, inception } }.
  // A map entry's value is its own value, else its inception (to-date) figure, else YTD.
  const snapshot = content.current_snapshot
  const maps = [content.summary, content.metrics, typeof snapshot === 'object' && snapshot !== null ? (snapshot as Record<string, unknown>).metrics : undefined]
    .filter((map): map is Record<string, unknown> => typeof map === 'object' && map !== null && !Array.isArray(map))
    .flatMap(map => Object.entries(map).flatMap(([key, entry]): Metric[] => {
      if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
        const record = entry as Record<string, unknown>
        const value = record.value ?? record.inception ?? record.ytd
        return value == null ? [] : [{ ...record, key, value }]
      }
      return typeof entry === 'number' || typeof entry === 'string' ? [{ key, value: entry }] : []
    }))
  return lists.concat(sections, components, maps)
}

// First metric whose key/component_id or label matches any pattern.
export function findMetric(metrics: Metric[], ...patterns: RegExp[]): Metric | undefined {
  for (const pattern of patterns) {
    const found = metrics.find(metric => pattern.test(String(metric.key ?? metric.component_id ?? metric.kpi_id ?? ''))
      || pattern.test(String(metric.label ?? '')))
    if (found) return found
  }
  return undefined
}

export const numeric = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}

export function criticalActivityMetric(content: Record<string, unknown>): Metric | undefined {
  const health = asObject(content.schedule_health)
  const candidates: Metric[] = [
    ...widgetMetrics(content),
    ...asRecords(content.status_indicators),
    ...asRecords(content.supporting_indicators),
    { key: 'critical_activity_count', value: health.critical_activity_count ?? content.critical_activity_count },
  ]
  const metrics = candidates.flatMap(metric => {
    const raw = metric.value ?? metric.display_value ?? metric.value_display
    const value = numeric(typeof raw === 'string' && /^\d{1,3}(,\d{3})+$/.test(raw.trim()) ? raw.replace(/,/g, '') : raw)
    return value != null && Number.isInteger(value) && value >= 0 ? [{ ...metric, value }] : []
  })
  return findMetric(metrics,
    /^critical[ _-]+activit(?:y[ _-]+count|ies(?:[ _-]+count)?)$/i,
    /^critical[ _-]+path[ _-]+activit(?:y[ _-]+count|ies)$/i)
}

// Group rows carry the aggregate for each transmittal type. Discipline and
// detail rows repeat parts of those counts and must be excluded from totals.
export function engineeringTransmittalTypes(content: Record<string, unknown>) {
  return asRecords(content.rows).filter(row => row.row_type === 'transmittal_type').map(row => {
    const total = numeric(row.total_transmittals)
    const counts = ['A', 'B', 'C', 'D', 'UR'].map(status => numeric(row[status]))
    const submitted = numeric(row.submitted) ?? (counts.some(count => count != null)
      ? counts.reduce<number>((sum, count) => sum + (count ?? 0), 0) : null)
    return {
      type: String(row.label ?? row.transmittal_type_label ?? row.transmittal_type ?? row.row_id ?? ''),
      total, submitted,
      balance: total != null && submitted != null ? Math.max(0, total - submitted) : null,
    }
  })
}

function sumKnown(values: (number | null)[]): number | null {
  return values.length && values.every(value => value != null)
    ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null
}

export function engineeringTileCounts(summary: Record<string, unknown>, breakdown: Record<string, unknown>) {
  const components = asRecords(summary.components)
  // Summary cards carry their metrics directly on the component.
  const metrics = [...widgetMetrics(summary), ...components.flatMap(component => asRecords(component.metrics))]
    .filter(metric => numeric(metric.value) != null)
  const donut = components.find(component => component.component_type === 'donut_chart')
  const chart = { ...donut, ...asObject(donut?.content) }
  const annotations = { ...asObject(summary.submission_annotation), ...asObject(chart.submission_annotation) }
  const rows = engineeringTransmittalTypes(breakdown)
  return {
    submitted: numeric(findMetric(metrics, /submitted_to_(data_?)?date/i, /^submitted/i)?.value)
      ?? numeric(annotations.submitted_to_datadate ?? annotations.submitted_to_date)
      ?? sumKnown(rows.map(row => row.submitted)),
    total: numeric(findMetric(metrics, /total_transmittals/i)?.value)
      ?? numeric(annotations.total_transmittals) ?? numeric(chart.total_transmittals) ?? sumKnown(rows.map(row => row.total)),
    overdue: numeric(findMetric(metrics, /overdue_not_submitted/i)?.value)
      ?? numeric(annotations.overdue_not_submitted),
  }
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function qualityTileCounts(summary: Record<string, unknown>, breakdown: Record<string, unknown>) {
  const donut = asRecords(summary.components).find(component => component.component_type === 'donut_chart')
  const distribution = asObject(summary.status_distribution ?? summary.distribution)
  const statusRows = [summary, asObject(donut?.content ?? donut), distribution]
    .flatMap(source => ['data', 'segments', 'slices'].flatMap(key => asRecords(source[key])))
  const metrics = widgetMetrics(summary).filter(metric => numeric(metric.value) != null)
  const status = (pattern: RegExp) => statusRows
    .filter(row => [row.status_code, row.status_label, row.status, row.code, row.label].some(value => pattern.test(String(value ?? ''))))
    .map(row => numeric(row.count ?? row.value)).find(value => value != null)
  const total = asObject(breakdown.totals)
  const rows = asRecords(breakdown.rows)
  const isTotal = (row: Metric) => /^(all|total)$/i.test(String(row.discipline_code ?? row.discipline_name ?? ''))
  const totalRow = rows.find(isTotal)
  const disciplines = rows.filter(row => !isTotal(row))
  const breakdownCount = (key: string) => numeric(total[key]) ?? numeric(totalRow?.[key])
    ?? sumKnown(disciplines.map(row => numeric(row[key])))
  return {
    open: status(/^(opn|open)$/i) ?? numeric(findMetric(metrics, /^open(_items)?(_count)?$/i, /^open items$/i)?.value)
      ?? breakdownCount('open_items_count'),
    closed: status(/^(cls|closed)$/i) ?? numeric(findMetric(metrics, /^closed(_items)?(_count)?$/i, /^closed items$/i)?.value)
      ?? numeric(total.closed_items_count) ?? numeric(totalRow?.closed_items_count),
    agedOpen: numeric(findMetric(metrics, /^open_over_14_days$|^overdue_items_count$/i, /open.*14 days/i)?.value)
      ?? breakdownCount('overdue_items_count'),
  }
}

// Weekly reports cover the seven days ending on the data date.
export function reportingWeek(dataDate: string | null | undefined): { start: Date; end: Date } | null {
  if (!dataDate) return null
  const end = new Date(`${dataDate.slice(0, 10)}T12:00:00`)
  if (Number.isNaN(end.getTime())) return null
  const start = new Date(end)
  start.setDate(end.getDate() - 6)
  return { start, end }
}
