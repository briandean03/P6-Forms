import { formatReportValue } from "@/lib/reportPrecision";
import { formatReportDate } from "@/lib/overallProgress";
import { radius, semanticColor, type ThemeTokens } from "@/boltDashboard/theme/designTheme";
import { StatusBadge, formatCellValue } from "@/boltDashboard/components/widgetPrimitives";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;

const signed = (value: number, unit: unknown) => `${value > 0 ? "+" : ""}${value.toFixed(2)} ${String(unit ?? "pp")}`;
const percent = (value: unknown) => Math.max(0, Math.min(100, Number(value) || 0));

function ProgressCard({ theme, kpi }: { theme: ThemeTokens; kpi: Rec }) {
  const muted = theme.colors.muted_text;
  const change = kpi.change_display_value ?? (typeof kpi.change_since_previous_week_pp === "number" ? signed(kpi.change_since_previous_week_pp, "pp") : null);
  const previous = kpi.comparison_display_value ?? (kpi.comparison_value != null ? formatCellValue(kpi.comparison_value, kpi.data_type) : null);
  const variance = kpi.variance_display_value ?? (typeof kpi.variance === "number" ? signed(kpi.variance, kpi.variance_unit) : null);
  return (
    <div
      className="flex min-w-0 flex-col gap-1.5 p-4"
      style={{ background: theme.colors.surface_secondary ?? "#F4F3F8", borderRadius: radius(theme, "kpi_card"), border: `1px solid ${theme.colors.subtle_border ?? "#D9D6E8"}` }}
    >
      <span className="text-[10px] font-semibold uppercase tracking-wide leading-4" style={{ color: theme.colors.text_secondary }}>
        {String(kpi.label ?? "")}
      </span>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[26px] leading-8 font-semibold tabular-nums" style={{ color: kpi.semantic_series ? semanticColor(theme, kpi.semantic_series) : theme.colors.text_primary, letterSpacing: "-0.02em" }}>
          {formatReportValue(kpi.display_value ?? formatCellValue(kpi.value, kpi.data_type))}
        </span>
        {change != null && (
          <span className="text-[12px] font-semibold tabular-nums" style={{ color: theme.colors.text_secondary }}>{String(change)}</span>
        )}
      </div>
      {(variance != null || kpi.status) && (
        <div className="flex flex-wrap items-center gap-2">
          {kpi.status && <StatusBadge theme={theme} status={String(kpi.status)} label={kpi.status_label ? String(kpi.status_label) : undefined} />}
          {variance != null && (
            <span className="text-[12px] font-semibold tabular-nums" style={{ color: Number(kpi.variance) < 0 ? theme.colors.critical ?? "#DB694F" : theme.colors.success ?? "#359D78" }}>
              {String(variance)} <span className="font-medium" style={{ color: theme.colors.text_secondary }}>vs plan</span>
            </span>
          )}
        </div>
      )}
      {previous != null && (
        <span className="text-[11px] leading-4 tabular-nums" style={{ color: theme.colors.text_secondary }}>
          {String(kpi.comparison_label ?? "Previous reporting week")}: <strong className="font-semibold">{String(previous)}</strong>
        </span>
      )}
      {kpi.supporting_text && <span className="text-[11px] leading-4" style={{ color: muted }}>{formatReportValue(kpi.supporting_text)}</span>}
    </div>
  );
}

function DurationCard({ theme, kpi }: { theme: ThemeTokens; kpi: Rec }) {
  const bar = (kpi.duration_bar ?? {}) as Rec;
  const elapsed = percent(kpi.elapsed_duration_percent ?? bar.elapsed_percent);
  const remaining = percent(kpi.remaining_duration_percent ?? bar.remaining_percent ?? 100 - elapsed);
  // Colours arrive either as a hex value or as a design token name.
  const colour = (value: unknown, fallback: string) =>
    typeof value === "string" ? theme.colors[value] ?? (value.startsWith("#") ? value : fallback) : fallback;
  const track = colour(bar.remaining_segment?.color ?? bar.track?.background_color, theme.colors.subtle_border ?? "#D9D6E8");
  const template = typeof bar.heading?.format === "string" ? bar.heading.format as string : null;
  const fields = template ? [...template.matchAll(/\{(\w+)\}/g)].map(match => match[1]) : [];
  const heading = template && fields.every(field => kpi[field] != null)
    ? template.replace(/\{(\w+)\}/g, (_, field: string) => formatReportValue(kpi[field])) : kpi.display_value;
  const dates = (bar.date_labels ?? {}) as Rec;
  const date = (key: string, field: string, prefix: string) => {
    const label = (dates[key] ?? {}) as Rec;
    const value = kpi[String(label.value_field ?? field)] ?? kpi[field];
    return value ? `${label.prefix ?? prefix}${formatReportDate(value, label.format)}` : "";
  };
  const legend = (key: "elapsed" | "remaining") =>
    `${bar[`${key}_label`] ?? key}: ${kpi[`${key}_duration_days`] ?? "—"} ${kpi.unit ?? "days"} (${kpi[`${key}_duration_display_value`] ?? `${(key === "elapsed" ? elapsed : remaining).toFixed(1)}%`})`;
  const summary = `${legend("elapsed")} · ${legend("remaining")}`;
  const overdue = Number(kpi.overdue_duration_days) || 0;
  return (
    <div className="min-w-0 p-4" style={{ borderRadius: radius(theme, "kpi_card"), border: `1px solid ${theme.colors.subtle_border ?? "#D9D6E8"}` }}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[11px] font-semibold uppercase tracking-wide">
        <span style={{ color: theme.colors.text_secondary }}>{String(bar.heading?.label ?? kpi.label ?? "Project duration")}</span>
        <span className="tabular-nums" style={{ color: theme.colors.text_primary }}>{String(heading ?? "")}</span>
      </div>
      <div
        className="mt-2 overflow-hidden rounded-full"
        style={{ height: Number(bar.track?.height_px) || 12, background: track }}
        role="img"
        aria-label={summary}
        title={summary}
      >
        <div className="h-full rounded-full" style={{ width: `${elapsed}%`, background: colour(bar.elapsed_segment?.color, theme.colors.planned ?? "#5741DF") }} />
      </div>
      {dates.enabled !== false && (
        <div className="mt-1 text-[10px] font-medium tabular-nums" style={{ color: theme.colors.text_secondary }}>
          {/* Own row, so the boundary label never collides with the start or finish date. */}
          <div className="flex">
            <span className="whitespace-nowrap" style={{ marginLeft: `${elapsed}%`, transform: `translateX(-${elapsed}%)` }}>
              {date("current", "data_date", "As of ")}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span>{date("start", "project_start_date", "")}</span>
            <span>{date("finish", "project_end_date", "Finish ")}</span>
          </div>
        </div>
      )}
      {overdue > 0 && <p className="mt-1.5 text-[11px] font-semibold" style={{ color: theme.colors.critical ?? "#DB694F" }}>{overdue} days overdue</p>}
      {kpi.supporting_text && <p className="mt-1.5 text-[11px] leading-4" style={{ color: theme.colors.muted_text }}>{formatReportValue(kpi.supporting_text)}</p>}
    </div>
  );
}

/** WGT-002: cards follow the report's own layout rows; cards it does not place come last. */
export function OverallProgressPanel({ theme, content }: { theme: ThemeTokens; content: Rec }) {
  const kpis = (Array.isArray(content.kpis) ? content.kpis : []) as Rec[];
  const layout = (Array.isArray(content.layout?.rows) ? content.layout.rows : []) as Rec[];
  const placed = [...layout].sort((a, b) => Number(a.row ?? 0) - Number(b.row ?? 0)).map(row =>
    (Array.isArray(row.cards) ? row.cards : []).flatMap((key: unknown) => kpis.filter(kpi => kpi.key === key)) as Rec[]);
  const unplaced = kpis.filter(kpi => !placed.some(row => row.includes(kpi)));
  const isDuration = (kpi: Rec) => kpi.key === "project_duration";
  const rows = [...placed, unplaced.filter(kpi => !isDuration(kpi)), unplaced.filter(isDuration)].filter(row => row.length);
  return (
    <div className="flex flex-col gap-3">
      {rows.map(row => (
        <div key={row.map(kpi => kpi.key).join()} className={`grid grid-cols-1 gap-3 ${row.length > 1 ? "sm:grid-cols-2" : ""}`}>
          {row.map(kpi => isDuration(kpi) ? <DurationCard key={kpi.key} theme={theme} kpi={kpi} /> : <ProgressCard key={kpi.key} theme={theme} kpi={kpi} />)}
        </div>
      ))}
    </div>
  );
}
