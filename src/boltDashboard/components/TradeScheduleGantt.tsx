import { useId, useState, type CSSProperties } from "react";
import { StatusBadge } from "@/boltDashboard/components/widgetPrimitives";
import { radius, type ThemeTokens } from "@/boltDashboard/theme/designTheme";
import { defaultTradeCodes, readStoredStrings, tradeCodeOf, useDashboardStorage, writeStoredStrings } from "@/boltDashboard/utils/storedSelection";
import { classifyVariance, formatVariance, toleranceSettings, tradeVariance } from "@/boltDashboard/utils/tradePerformance";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const records = (value: unknown): Rec[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : []);
const tradeLabel = (row: Rec) => text(row.trade_name) ?? text(row.trade_label) ?? tradeCodeOf(row);
const timeOf = (value: unknown) => {
  const time = value ? new Date(String(value)).getTime() : NaN;
  return Number.isFinite(time) ? time : null;
};
// Report dates carry no time, so they are read and shown in UTC to avoid slipping a day.
const formatDate = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const token = (theme: ThemeTokens, name: unknown) =>
  text(name) ? theme.colors[`semantic_${name}`] ?? theme.colors[String(name)] : undefined;

function formatPercent(value: unknown, format: Rec): string {
  const valid = typeof value === "number" && Number.isFinite(value);
  if (!valid || (value === 0 && format.show_zero_values === false)) return format.null_display ?? "—";
  return `${value.toFixed(typeof format.decimal_places === "number" ? format.decimal_places : 2)}${format.suffix ?? "%"}`;
}

function ToleranceSlider({ theme, slider, settings, value, onChange }: {
  theme: ThemeTokens;
  slider: Rec;
  settings: ReturnType<typeof toleranceSettings>;
  value: number;
  onChange: (value: number) => void;
}) {
  const listId = useId();
  const styling: Rec = slider.styling ?? {};
  const color = token(theme, styling.semantic_color_token) ?? styling.approved_reference_hex ?? theme.colors.primary;
  const { min, max, step, digits } = settings;
  const position = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const shown = String(slider.display_value_format ?? "±{value} pp").replace("{value}", value.toFixed(digits));
  const ticks = slider.show_tick_marks === false ? [] : records(slider.tick_marks).filter((tick) => tick.value >= min && tick.value <= max);
  return (
    <div style={{ marginTop: styling.margin_top_px, marginBottom: styling.margin_bottom_px }}>
      <div className="flex items-baseline justify-between gap-3 text-[12px]">
        <span className="font-medium" style={{ color: theme.colors.text_secondary }}>{String(slider.label ?? "On-time tolerance")}</span>
        {slider.show_current_value !== false && (
          <output className="font-semibold tabular-nums" style={{ color }}>{shown}</output>
        )}
      </div>
      <div className="no-print">
        <input
          type="range"
          className="bolt-tolerance-slider mt-1.5 block w-full"
          min={min}
          max={max}
          step={step}
          value={value}
          list={ticks.length ? listId : undefined}
          onChange={(event) => onChange(Number(event.target.value))}
          aria-label={slider.accessibility?.accessible_label ?? slider.label ?? "On-time tolerance"}
          aria-valuetext={shown}
          style={{
            "--slider-color": color,
            "--slider-track": theme.colors.subtle_border ?? "#D9D6E8",
            "--slider-position": `${position}%`,
            "--slider-height": `${styling.track_height_px ?? 4}px`,
            "--slider-thumb": `${styling.thumb_diameter_px ?? 16}px`,
          } as CSSProperties}
        />
        {ticks.length > 0 && (
          <>
            <datalist id={listId}>{ticks.map((tick) => <option key={tick.value} value={tick.value} />)}</datalist>
            <div className="mt-0.5 flex justify-between text-[11px] tabular-nums" style={{ color: theme.colors.muted_text }} aria-hidden="true">
              {ticks.map((tick) => <span key={tick.value}>{String(tick.label ?? tick.value)}</span>)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PerformanceStatus({ theme, row, performance, tolerance, percentFormat }: {
  theme: ThemeTokens;
  row: Rec;
  performance: Rec;
  tolerance: number;
  percentFormat: Rec;
}) {
  const calculation: Rec = performance.calculation ?? {};
  const display: Rec = performance.variance_display ?? {};
  const variance = tradeVariance(row, calculation);
  const key = classifyVariance(variance, tolerance);
  const rule: Rec = performance.classification?.[key] ?? {};
  const label = String(rule.label ?? key.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()));
  const color = token(theme, rule.semantic_color_token) ?? rule.approved_reference_hex ?? theme.colors.text_secondary;
  const plannedValue = row[calculation.planned_value_field ?? "trade_cumulative_planned_percent_complete"];
  const actualValue = row[calculation.actual_value_field ?? "trade_cumulative_actual_percent_complete"];
  const referenceDate = timeOf(row[calculation.reference_date_field ?? "data_date_reference"]);
  const tip: Rec = performance.tooltip ?? {};
  const title = tip.enabled === false ? undefined : [
    tip.show_performance_status !== false && `Performance: ${label}`,
    tip.show_planned_percent !== false && `Planned: ${formatPercent(plannedValue, percentFormat)}`,
    tip.show_actual_percent !== false && `Actual: ${formatPercent(actualValue, percentFormat)}`,
    tip.show_variance_percentage_points !== false && `Variance: ${formatVariance(variance, display)}`,
    tip.show_tolerance !== false && `Tolerance: ±${tolerance.toFixed(2)} pp`,
    tip.show_reference_date !== false && referenceDate != null && `Data date: ${formatDate(referenceDate)}`,
  ].filter(Boolean).join("\n");
  return (
    <div className="flex w-full flex-col items-center gap-0.5" title={title} data-performance={key}>
      <span className="relative inline-flex w-full justify-center overflow-hidden whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color }}>
        <span className="absolute inset-0" style={{ background: color, opacity: performance.styling?.background_opacity ?? 0.12 }} aria-hidden="true" />
        <span className="relative">{label}</span>
      </span>
      {display.enabled !== false && (
        <span className="whitespace-nowrap text-[12px] font-semibold tabular-nums" style={{ color: display.use_performance_status_color === false ? theme.colors.text_primary : color }}>
          {formatVariance(variance, display)}
        </span>
      )}
    </div>
  );
}

// Trades selected until the reader picks their own.
const DEFAULT_TRADE_COUNT = 4;

export function TradeScheduleGantt({ theme, c, renderOptions, hideUnassigned }: { theme: ThemeTokens; c: Rec; renderOptions?: Rec; hideUnassigned: boolean }) {
  const storageKey = `${useDashboardStorage()}:trades`;
  const [selectedTrades, setSelectedTrades] = useState<string[] | null>(() => readStoredStrings(storageKey));
  const performance: Rec | null = renderOptions?.trade_performance_status?.enabled ? renderOptions.trade_performance_status : null;
  const progress: Rec | null = renderOptions?.trade_progress_display?.enabled ? renderOptions.trade_progress_display : null;
  const settings = toleranceSettings(performance ?? {});
  // Held only while the widget is on screen; the report and the database are never changed.
  const [tolerance, setTolerance] = useState(settings.initial);

  const sourceRows = records(c.data);
  const data = hideUnassigned ? sourceRows.filter((row) =>
    ![tradeCodeOf(row), row.trade_name, row.trade_label].some((value) => /^unassigned$/i.test(String(value ?? "").trim()))) : sourceRows;
  const start = timeOf(c.time_axis?.start);
  const end = timeOf(c.time_axis?.end);
  const dataDate = timeOf(c.time_axis?.data_date_reference);
  if (start == null || end == null || end <= start || !data.length) return null;

  const allTrades = Array.from(new Set(data.map((row) => tradeCodeOf(row)))).filter(Boolean);
  const storedTrades = selectedTrades?.filter((code) => allTrades.includes(code)) ?? [];
  const preferred = defaultTradeCodes.filter((code) => allTrades.includes(code));
  const defaultTrades = [...preferred, ...allTrades.filter((code) => !preferred.includes(code))].slice(0, DEFAULT_TRADE_COUNT);
  const active = storedTrades.length ? storedTrades : defaultTrades;
  const toggle = (code: string) => {
    const next = new Set(active);
    if (next.has(code)) {
      if (next.size > 1) next.delete(code);
    } else {
      next.add(code);
    }
    const values = Array.from(next);
    setSelectedTrades(values);
    writeStoredStrings(storageKey, values);
  };

  const position = (time: number) => Math.max(0, Math.min(100, ((time - start) / (end - start)) * 100));
  const bar = (from: number, to: number): CSSProperties => ({ left: `${position(from)}%`, width: `${Math.max(0.5, position(to) - position(from))}%` });

  // Colours and names come from the report's series, reference lines and legend.
  const seriesFor = (kind: string) => records(c.series).find((series) => series.semantic_series === kind);
  const plannedSeries = seriesFor("planned");
  const actualSeries = seriesFor("actual");
  const plannedColor = token(theme, plannedSeries?.color_token) ?? theme.colors.semantic_planned ?? theme.colors.primary;
  const actualColor = token(theme, actualSeries?.color_token) ?? theme.colors.semantic_actual ?? theme.colors.mint;
  const completeColor = actualSeries?.color_token ? actualColor : theme.colors.semantic_on_track ?? theme.colors.success;
  const plannedOpacity = plannedSeries?.bar_style === "solid" ? 1 : 0.35;
  const reference = records(c.reference_lines).find((line) => line.key === "data_date");
  const referenceColor = token(theme, reference?.color_token) ?? theme.colors.charcoal ?? "#24252D";
  const suppliedLegend = records(c.legend);
  const legend = suppliedLegend.length
    ? suppliedLegend.map((item) => {
        const kind = item.semantic_series;
        const color = kind === "planned" ? plannedColor : kind === "actual" ? actualColor : kind === "reference" ? referenceColor : token(theme, item.color_token) ?? theme.colors.chart_neutral;
        return { name: String(item.label ?? item.name ?? ""), color, opacity: kind === "planned" ? plannedOpacity : 1, line: item.style === "vertical_line" };
      })
    : [
        { name: "Planned window", color: plannedColor, opacity: plannedOpacity, line: false },
        { name: "Actual to data date", color: actualColor, opacity: 1, line: false },
        { name: "Complete", color: completeColor, opacity: 1, line: false },
      ];

  const percentFormat: Rec = progress?.format ?? {};
  const percentLine = (kind: "planned" | "actual", row: Rec) => {
    const option: Rec | undefined = progress?.[kind];
    if (!option?.enabled) return null;
    return (
      <span
        className="block whitespace-nowrap leading-4 tabular-nums"
        style={{
          color: token(theme, option.semantic_color_token) ?? theme.colors.text_primary,
          fontSize: progress?.typography?.font_size_px ?? 13,
          fontWeight: progress?.typography?.font_weight ?? 600,
          marginTop: progress?.typography?.margin_top_px ?? 4,
        }}
      >
        {String(option.label ?? kind)}: {formatPercent(row[option.value_field ?? `trade_cumulative_${kind}_percent_complete`], percentFormat)}
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide mr-1" style={{ color: theme.colors.text_secondary }}>
          Trades:
        </span>
        {allTrades.map((code) => {
          const on = active.includes(code);
          const label = tradeLabel(data.find((row) => tradeCodeOf(row) === code) ?? { trade_code: code });
          return (
            <button
              key={code}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(code)}
              className="px-2.5 py-1 text-[11px] font-medium rounded-full border transition-colors"
              style={{
                background: on ? theme.colors.primary : theme.colors.surface_primary ?? "#FFFFFF",
                color: on ? "#FFFFFF" : theme.colors.text_secondary,
                borderColor: on ? theme.colors.primary : theme.colors.subtle_border ?? "#D9D6E8",
              }}
              title={label !== code ? `${code} — ${label}` : code}
            >
              {label}
            </button>
          );
        })}
      </div>
      {performance?.tolerance_slider?.enabled && (
        <ToleranceSlider theme={theme} slider={performance.tolerance_slider} settings={settings} value={tolerance} onChange={setTolerance} />
      )}
      <div className="print-collapse overflow-x-auto">
        <div className="flex min-w-[560px] flex-col gap-2">
          {data.filter((row) => active.includes(tradeCodeOf(row))).map((row) => {
            const ps = timeOf(row.planned_start);
            const pf = timeOf(row.planned_finish);
            const as = row.has_verified_actual_start === false ? null : timeOf(row.actual_start);
            const af = timeOf(row.actual_finish);
            const label = tradeLabel(row);
            const status = String(row.trade_status ?? "");
            const complete = /^completed?$/i.test(status);
            const actualEnd = af ?? Math.min(dataDate ?? end, end);
            const plannedText = `${ps == null ? "—" : formatDate(ps)} – ${pf == null ? "—" : formatDate(pf)}`;
            const actualText = as != null
              ? `${formatDate(as)} – ${af != null ? formatDate(af) : `${formatDate(actualEnd)} (dd)`}`
              : af != null ? `— – ${formatDate(af)}` : "not started";
            return (
              <div key={String(row.row_id ?? tradeCodeOf(row))} className="flex items-center gap-2" data-trade={tradeCodeOf(row)}>
                <span className="w-28 shrink-0 break-words text-[11px] font-medium" style={{ color: theme.colors.text_secondary }} title={label}>
                  {label}
                </span>
                <div className="relative flex-1 self-stretch" style={{ background: theme.colors.empty_data_bg ?? "#F4F3F8", borderRadius: radius(theme, "radius_sm") }}>
                  <div className="relative flex h-full flex-col justify-center gap-0.5 py-1.5">
                    <div className="relative h-3">
                      {ps != null && pf != null && (
                        <div
                          className="absolute top-0 h-3"
                          data-bar="planned"
                          style={{ ...bar(ps, pf), background: plannedColor, opacity: plannedOpacity, borderRadius: radius(theme, "radius_xs") }}
                          title={`Planned: ${plannedText}`}
                        />
                      )}
                    </div>
                    <div className="relative h-3">
                      {as != null && (
                        <div
                          className="absolute top-0 h-3"
                          data-bar="actual"
                          style={{ ...bar(as, actualEnd), background: complete ? completeColor : actualColor, borderRadius: radius(theme, "radius_xs") }}
                          title={`Actual: ${actualText}`}
                        />
                      )}
                    </div>
                  </div>
                  {dataDate != null && (
                    <div
                      className="absolute top-0 bottom-0 w-0.5"
                      style={{ left: `${position(dataDate)}%`, background: referenceColor }}
                      title={`${text(reference?.label) ?? "Data date"}: ${formatDate(dataDate)}`}
                    />
                  )}
                </div>
                <div className="w-40 shrink-0 text-[10px] leading-3 tabular-nums" style={{ color: theme.colors.muted_text }}>
                  <span className="block" title={`Planned: ${plannedText}`}>P: {plannedText}</span>
                  {percentLine("planned", row)}
                  <span className={`block ${progress ? "mt-1.5" : ""}`} title={`Actual: ${actualText}`}>A: {actualText}</span>
                  {percentLine("actual", row)}
                </div>
                {performance ? (
                  <div className="flex w-24 shrink-0 flex-col items-stretch gap-1 [&>span]:justify-center">
                    <StatusBadge theme={theme} status={complete ? "complete" : status} label={complete ? "Completed" : undefined} />
                    <PerformanceStatus theme={theme} row={row} performance={performance} tolerance={tolerance} percentFormat={percentFormat} />
                  </div>
                ) : (
                  <StatusBadge theme={theme} status={complete ? "complete" : status} />
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {legend.map((item) => (
          <span key={item.name} className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: theme.colors.text_secondary }}>
            <span className={item.line ? "h-3 w-0.5" : "h-2.5 w-2.5 rounded-sm"} style={{ background: item.color, opacity: item.opacity }} />
            {item.name}
          </span>
        ))}
      </div>
    </div>
  );
}
