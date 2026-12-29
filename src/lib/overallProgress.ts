type Rec = Record<string, unknown>

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const list = (value: unknown): Rec[] => Array.isArray(value) ? value.filter(item => item && typeof item === 'object') as Rec[] : []
const idOf = (item: Rec) => String(item.key ?? item.component_id ?? '')

export const progressDuration = (content: Rec): Rec | undefined =>
  list(content.kpis).find(item => idOf(item) === 'project_duration' && (item.project_end_date != null || item.elapsed_duration_days != null))

/** WGT-002 shape where each progress KPI carries its own variance and previous-week comparison. */
export const isSelfContainedProgress = (content: Rec): boolean =>
  !!progressDuration(content) || list(content.kpis).some(item => item.change_since_previous_week_pp != null)

/** Formats an ISO date with the report's own pattern, e.g. "DD MMM YYYY". */
export function formatReportDate(value: unknown, pattern: unknown = 'DD MMM YYYY'): string {
  const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return String(value ?? '')
  const parts: Record<string, string> = { YYYY: match[1], MMM: MONTHS[Number(match[2]) - 1] ?? match[2], MM: match[2], DD: match[3] }
  return String(pattern).replace(/YYYY|MMM|MM|DD/g, token => parts[token])
}

/**
 * The A3 layouts read a separate variance card and duration segments with
 * marker labels. Derive those from the self-contained shape; other shapes are
 * returned untouched.
 */
export function withSeparateProgressCards(content: Rec): Rec {
  if (!isSelfContainedProgress(content)) return content
  const kpis = list(content.kpis)
  const actual = kpis.find(item => idOf(item) === 'cumulative_actual_progress')
  const duration = progressDuration(content)
  const hasVariance = kpis.some(item => /planned_vs_actual_variance|progress_variance/.test(idOf(item)))
  const variance = !hasVariance && actual?.variance != null ? [{
    key: 'planned_vs_actual_variance', label: 'Variance', value: actual.variance, unit: actual.variance_unit,
    display_value: actual.variance_display_value, status: actual.status, status_label: actual.status_label,
  }] : []
  const bar = (duration?.duration_bar ?? {}) as Rec
  const segment = (key: string) => ({
    key, label: bar[`${key}_label`] ?? key, days: duration?.[`${key}_duration_days`],
    value: duration?.[`${key}_duration_days`], percent: duration?.[`${key}_duration_percent`] ?? bar[`${key}_percent`],
  })
  const adapted = duration && !Array.isArray(bar.segments) ? { ...duration, duration_bar: {
    ...bar,
    segments: [segment('elapsed'), segment('remaining')],
    start_marker_label: formatReportDate(duration.project_start_date),
    data_date_marker_label: formatReportDate(duration.data_date),
    end_marker_label: duration.project_end_date ? `Finish ${formatReportDate(duration.project_end_date)}` : '',
  } } : duration
  const progress = kpis.filter(item => /cumulative_(planned|actual)_progress/.test(idOf(item)))
  const rest = kpis.filter(item => !progress.includes(item)).map(item => item === duration ? adapted as Rec : item)
  return { ...content, kpis: [...progress, ...variance, ...rest] }
}
