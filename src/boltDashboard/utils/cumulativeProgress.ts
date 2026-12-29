import type { WidgetRow } from "@/boltDashboard/api/dashboardApi";
import type { ChartDatum, ChartSeries } from "@/boltDashboard/components/charts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;
type Snapshot = { date: string; week: number | null; values: Record<string, number | null> };

export type ProgressMode = "weekly" | "monthly";

const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const addDays = (iso: string, days: number) => new Date(time(iso) + days * DAY).toISOString().slice(0, 10);
const isoDate = (value: unknown): string | null => {
  const iso = String(value ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(time(iso)) ? iso : null;
};

/** Reads a date out of an ISO value or a marker such as "Finish 31 Dec 2027". */
function dateInLabel(value: unknown): string | null {
  const text = String(value ?? "");
  const iso = isoDate(text.match(/\d{4}-\d{2}-\d{2}/)?.[0]);
  if (iso) return iso;
  const named = text.match(/(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*[\s,-]+(\d{4})/);
  const month = named ? MONTHS.findIndex(name => name.toLowerCase() === named[2].toLowerCase()) + 1 : 0;
  return named && month ? isoDate(`${named[3]}-${String(month).padStart(2, "0")}-${named[1].padStart(2, "0")}`) : null;
}

/** Project finish supplied elsewhere in the report: planned finish first, then forecast. */
function scheduleEnd(widgets: WidgetRow[]): string | null {
  const items = (id: string): Rec[] => {
    const content = (widgets.find(widget => widget.widget_id === id)?.widget_ast.content ?? {}) as Rec;
    return [content.source, content.components, content.kpis, content.items, content.cards].flatMap(list => Array.isArray(list) ? list as Rec[] : []);
  };
  const finish = items("WGT-002").map(item => isoDate(item?.project_end_date) ?? dateInLabel(item?.duration_bar?.end_marker_label)).find(Boolean);
  const forecast = items("WGT-003").find(item => [item?.key, item?.component_id, item?.card_id].includes("forecast_completion_date"));
  return finish ?? dateInLabel(forecast?.value ?? forecast?.display_value);
}

function suppliedWeek(row: Rec): number | null {
  const value = row.week_num ?? row.week_number ?? row.reporting_week;
  const week = value != null && value !== "" ? Number(value)
    : Number([row.week_label, row.period_label].map(label => String(label ?? "").match(/\bW(?:eek)?\s*0*(\d+)\b/i)?.[1]).find(Boolean) ?? NaN);
  return Number.isInteger(week) ? week : null;
}

const isActual = (series: ChartSeries) => /actual/i.test(`${series.semantic_series ?? ""} ${series.value_field} ${series.name}`);
const hasValue = (snapshot: Snapshot) => Object.values(snapshot.values).some(value => value != null);

/**
 * WGT-008 timeline. Values are always the cumulative snapshots the report
 * supplies: nothing is summed, interpolated or carried forward. Periods after
 * the data date keep supplied planned values only.
 */
export function cumulativeProgress({ content, series: ownSeries, widgets, dataDate, reportWeek }: {
  content: Rec; series: ChartSeries[]; widgets: WidgetRow[]; dataDate?: string; reportWeek?: number | null;
}): { cutoff: string | null; series: ChartSeries[]; weekly: ChartDatum[]; monthly: ChartDatum[] } {
  // Card payloads carry no history, so their snapshots come from WGT-009.
  const weeklyContent = (widgets.find(widget => widget.widget_id === "WGT-009")?.widget_ast.content ?? {}) as Rec;
  const own = Array.isArray(content.data) && content.data.length > 0;
  const rows = (own ? content.data : Array.isArray(weeklyContent.data) ? weeklyContent.data : []) as Rec[];
  const category = String((own ? content : weeklyContent).category_field ?? "period_end");
  const cutoff = isoDate(content.data_date) ?? isoDate(dataDate);

  const cumulative: ChartSeries[] = [
    { name: "Cumulative Planned Progress", value_field: "planned_cumulative_pp", semantic_series: "planned" },
    { name: "Cumulative Actual Progress", value_field: "actual_cumulative_pp", semantic_series: "actual" },
  ];
  const supplied = (item: ChartSeries) => rows.some(row => Number.isFinite(row[item.value_field]));
  const series = (own && !cumulative.some(supplied) ? ownSeries : cumulative).filter(supplied);

  const snapshots = rows.flatMap((row): Snapshot[] => {
    const givenWeek = suppliedWeek(row);
    const date = [row.period_end, row.week_end_date, row.date, row[category]].map(isoDate).find(Boolean)
      ?? (cutoff && givenWeek != null && reportWeek != null ? addDays(cutoff, (givenWeek - reportWeek) * 7) : null);
    if (!date) return [];
    const derived = cutoff && reportWeek != null ? reportWeek + Math.ceil((time(date) - time(cutoff)) / (7 * DAY)) : null;
    const future = cutoff != null && date > cutoff;
    return [{
      date,
      week: givenWeek ?? (derived != null && derived > 0 ? derived : null),
      values: Object.fromEntries(series.map(item => {
        const value = row[item.value_field];
        return [item.value_field, Number.isFinite(value) && !(future && isActual(item)) ? value as number : null];
      })),
    }];
  }).sort((a, b) => a.date.localeCompare(b.date));

  // Without future planned values, extend only the time axis to the schedule
  // end the report supplies. These periods stay blank.
  const end = scheduleEnd(widgets);
  if (cutoff && end && series.length && snapshots.length && !snapshots.some(item => item.date > cutoff && hasValue(item))) {
    let last = snapshots[snapshots.length - 1];
    for (let guard = 0; last.date < end && guard < 1500; guard++) {
      const next = addDays(last.date, 7);
      last = { date: next < end ? next : end, week: last.week == null ? null : last.week + 1, values: {} };
      snapshots.push(last);
    }
  }

  const latestPer = (keyOf: (item: Snapshot) => string, labelOf: (item: Snapshot) => string): ChartDatum[] => {
    const periods = new Map<string, Snapshot>();
    // A supplied snapshot beats a blank one, and a period containing the data
    // date uses its latest snapshot up to that date.
    const rank = (item: Snapshot) => hasValue(item) ? (cutoff && item.date > cutoff ? 1 : 2) : 0;
    for (const item of snapshots) {
      const current = periods.get(keyOf(item));
      if (!current || rank(item) >= rank(current)) periods.set(keyOf(item), item);
    }
    return [...periods.values()].sort((a, b) => a.date.localeCompare(b.date))
      .map(item => ({ period_end: item.date, period_label: labelOf(item), ...item.values }));
  };

  return {
    cutoff,
    series,
    weekly: latestPer(item => item.week == null ? item.date : `W${item.week}`, item => item.week == null ? item.date : `W${item.week}`),
    monthly: latestPer(item => item.date.slice(0, 7), item => `${MONTHS[Number(item.date.slice(5, 7)) - 1]} ${item.date.slice(0, 4)}`),
  };
}
