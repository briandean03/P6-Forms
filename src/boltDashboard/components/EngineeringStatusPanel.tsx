import type { CSSProperties, ReactNode } from "react";
import { formatReportDate } from "@/lib/overallProgress";
import { TransmittalDonutChart, type ChartDatum } from "@/boltDashboard/components/charts";
import { formatCellValue } from "@/boltDashboard/components/widgetPrimitives";
import { radius, semanticColor, type ThemeTokens } from "@/boltDashboard/theme/designTheme";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;

const PANEL_KEYS: Record<string, string> = {
  donut_chart: "donut",
  summary_card: "submission_totals",
  status_by_type_summary_card: "status_by_type",
};
const records = (value: unknown): Rec[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : []);
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);
const numberOf = (...values: unknown[]) => values.find((value): value is number => typeof value === "number" && Number.isFinite(value)) ?? null;

export const engineeringPanels = (content: Rec): Rec[] =>
  records(content.components)
    .map((component): Rec => ({ ...component, ...component.content }))
    .filter((component) => component.component_type in PANEL_KEYS);

/** WGT-005 with summary cards beside the donut; older payloads keep the donut and table layout. */
export const hasEngineeringSummaryCards = (content: Rec) =>
  engineeringPanels(content).some((panel) => panel.component_type !== "donut_chart");

/** The theme colour for a token named in the payload, or undefined when either is absent. */
const suppliedColor = (theme: ThemeTokens, token: unknown) =>
  text(token) ? theme.colors[`semantic_${token}`] ?? theme.colors[String(token)] : undefined;

/** Status code -> colour, from the payload's status groups and their colour tokens. */
function statusColors(theme: ThemeTokens, panels: Rec[]) {
  const colors: Record<string, string | undefined> = {};
  for (const panel of panels) {
    for (const [group, token] of Object.entries(panel.semantic_color_tokens ?? {})) {
      const codes = panel.grouping_rules?.[`${group}_codes`];
      if (!Array.isArray(codes)) continue;
      for (const code of codes) colors[String(code).trim().toUpperCase()] = semanticColor(theme, text(token));
    }
  }
  return colors;
}

/** The WGT-005 donut colours. WGT-022 to WGT-024 use them too, so the four always match. */
export function engineeringDonutColors(theme: ThemeTokens, content: Rec) {
  const panels = engineeringPanels(content);
  const donut = panels.find((panel) => panel.component_type === "donut_chart");
  return {
    status: statusColors(theme, panels),
    planned: suppliedColor(theme, donut?.inner_ring?.color_token),
    base: suppliedColor(theme, donut?.outer_base_ring?.semantic_color),
  };
}

function StatusDonut({ theme, donut, colors }: { theme: ThemeTokens; donut: Rec; colors: ReturnType<typeof engineeringDonutColors> }) {
  const total = numberOf(donut.total_transmittals, donut.center_total, donut.center_metric?.value, donut.total_count);
  const planned = donut.planned_inner_ring ?? {};
  const data = records(donut.status_ring?.data).length ? records(donut.status_ring.data) : records(donut.data);
  return (
    <TransmittalDonutChart
      theme={theme}
      height={250}
      legendBelow
      data={data as ChartDatum[]}
      categoryField={String(donut.category_field ?? "status")}
      valueField={String(records(donut.series)[0]?.value_field ?? donut.value_field ?? "count")}
      centerMetric={total != null ? { label: text(donut.center_label) ?? text(donut.center_metric?.label) ?? "Total", value: total } : null}
      plannedCount={donut.inner_ring?.enabled === false ? null : numberOf(planned.planned_count, donut.inner_ring?.planned_to_date)}
      plannedLabel={text(planned.label)}
      // The rest of the ring has no recorded status, which is not the same as not submitted.
      remainderLabel="No recorded status"
      percentagePrecision={Math.max(0, Math.min(2, numberOf(donut.percentage_precision) ?? 0))}
      summary={text(donut.chart_summary_text)}
      segmentGap={numberOf(donut.render_options?.segment_gap_px) ?? undefined}
      suppliedColors={colors}
    />
  );
}

function SubmissionTotals({ theme, metrics }: { theme: ThemeTokens; metrics: Rec[] }) {
  return (
    <dl className="grid flex-1 auto-rows-fr gap-2.5">
      {metrics.map((metric, index) => (
        <div
          key={String(metric.key ?? index)}
          className="flex flex-col justify-center px-3.5 py-2.5"
          style={{ background: theme.colors.surface_primary ?? "#FFFFFF", borderRadius: radius(theme, "radius_md") }}
        >
          <dt className="text-[12px] font-medium leading-4" style={{ color: theme.colors.text_secondary }}>
            {String(metric.label ?? metric.key ?? "")}
          </dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
            <span
              className="text-[24px] font-semibold leading-7 tabular-nums"
              style={{ color: metric.semantic_color_token ? semanticColor(theme, metric.semantic_color_token) : theme.colors.text_primary }}
            >
              {formatCellValue(metric.value, "count")}
            </span>
            {metric.value != null && text(metric.unit) && (
              <span className="text-[12px]" style={{ color: theme.colors.text_secondary }}>{metric.unit}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function StatusByType({ theme, panel }: { theme: ThemeTokens; panel: Rec }) {
  const columns = records(panel.columns);
  // Columns are "<group>_count"; colours and source codes are supplied per group.
  const groupOf = (key: unknown) => String(key).replace(/_count$/, "");
  const sourceCodes = (row: Rec, key: unknown) => {
    const codes = panel.grouping_rules?.[`${groupOf(key)}_codes`];
    if (!Array.isArray(codes) || !row.statuses) return undefined;
    return codes.map((code) => `${code}: ${formatCellValue(row.statuses[code], "count")}`).join(", ");
  };
  return (
    <div className="print-collapse overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr style={{ background: theme.colors.surface_secondary ?? "#F4F3F8" }}>
            {columns.map((column, index) => (
              <th
                key={String(column.key)}
                scope="col"
                className={`px-2 py-2 text-[12px] font-semibold ${index ? "text-right" : "text-left"}`}
                style={{ color: theme.colors.text_secondary }}
              >
                {String(column.label ?? column.key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {records(panel.rows).map((row, rowIndex) => (
            <tr key={String(row.type_code ?? row.type_name ?? rowIndex)} style={{ borderTop: `1px solid ${theme.colors.subtle_border ?? "#D9D6E8"}` }}>
              {columns.map((column, index) => {
                const token = panel.semantic_color_tokens?.[groupOf(column.key)];
                return (
                  <td
                    key={String(column.key)}
                    title={index ? sourceCodes(row, column.key) : undefined}
                    className={`px-2 py-2.5 ${index ? "text-right font-semibold tabular-nums" : "font-medium"}`}
                    style={{ color: token ? semanticColor(theme, token) : theme.colors.text_primary }}
                  >
                    {formatCellValue(row[column.key], index ? "count" : undefined)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EngineeringStatusPanel({ theme, content, renderOptions }: { theme: ThemeTokens; content: Rec; renderOptions?: Rec }) {
  const layout: Rec = renderOptions?.panel_layout ?? {};
  const columnOf = (panel: Rec) => numberOf(layout[PANEL_KEYS[panel.component_type]]?.column) ?? Number.MAX_SAFE_INTEGER;
  const panels = engineeringPanels(content).sort((a, b) => columnOf(a) - columnOf(b));
  const supplied = layout.desktop_column_percentages;
  const widths = Array.isArray(supplied) && supplied.length === panels.length && supplied.every((width) => numberOf(width) != null && width > 0)
    ? supplied : panels.map(() => 1);
  const dataDate = renderOptions?.show_reporting_date && text(content.data_date);

  const bodyOf = (panel: Rec): ReactNode => {
    if (panel.component_type === "donut_chart") return <StatusDonut theme={theme} donut={panel} colors={engineeringDonutColors(theme, content)} />;
    const summary = panel.component_type === "summary_card";
    if (!records(summary ? panel.metrics : panel.rows).length) {
      return <p className="text-[12px]" style={{ color: theme.colors.muted_text }}>Not reported</p>;
    }
    return summary ? <SubmissionTotals theme={theme} metrics={records(panel.metrics)} /> : <StatusByType theme={theme} panel={panel} />;
  };

  return (
    <div>
      {dataDate && <p className="mb-2 text-[12px]" style={{ color: theme.colors.text_secondary }}>Data date: {formatReportDate(dataDate)}</p>}
      <div
        className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-[var(--panel-columns)]"
        style={{ "--panel-columns": widths.map((width) => `minmax(0, ${width}fr)`).join(" ") } as CSSProperties}
      >
        {panels.map((panel, index) => {
          const card = panel.component_type !== "donut_chart";
          const lastOdd = index === panels.length - 1 && panels.length % 2 === 1;
          return (
            <section
              key={String(panel.component_id ?? index)}
              className={`flex min-w-0 flex-col ${card ? "p-3.5" : ""} ${lastOdd ? "md:col-span-2 xl:col-span-1" : ""}`}
              style={card ? { background: theme.colors.kpi_card_bg ?? theme.colors.surface_secondary ?? "#F4F3F8", borderRadius: radius(theme, "kpi_card") } : undefined}
            >
              <h3 className="mb-2.5 text-[12px] font-semibold" style={{ color: theme.colors.text_secondary }}>{String(panel.title ?? "")}</h3>
              {bodyOf(panel)}
            </section>
          );
        })}
      </div>
    </div>
  );
}
