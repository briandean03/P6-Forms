// Widgets the landscape A3 mockup (A3_size_WR_new_design.docx) draws from.
// Used to decide whether a report has enough data for the mockup layout.
export const a3MockupWidgetIds = [
  'WGT-002', 'WGT-003', 'WGT-005', 'WGT-006', 'WGT-009', 'WGT-013', 'WGT-014', 'WGT-017', 'WGT-021',
  'WGT-025', 'WGT-031', 'WGT-032', 'WGT-033', 'WGT-039', 'WGT-040', 'WGT-042', 'WGT-043', 'WGT-044',
  'WGT-046', 'WGT-051',
] as const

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
  return [content.kpis, content.items, content.metrics, content.cards, content.primary_metrics,
    content.context_metrics, content.summary_metrics].flatMap(asRecords).concat(sections, components)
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

// Weekly reports cover the seven days ending on the data date.
export function reportingWeek(dataDate: string | null | undefined): { start: Date; end: Date } | null {
  if (!dataDate) return null
  const end = new Date(`${dataDate.slice(0, 10)}T12:00:00`)
  if (Number.isNaN(end.getTime())) return null
  const start = new Date(end)
  start.setDate(end.getDate() - 6)
  return { start, end }
}
