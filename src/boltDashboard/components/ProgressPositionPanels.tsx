import { formatReportValue } from '@/lib/reportPrecision';
import { formatReportDate } from '@/lib/overallProgress';
import { WidgetAst } from "@/boltDashboard/api/dashboardApi";
import { ThemeTokens, radius } from "@/boltDashboard/theme/designTheme";
import { formatCellValue, StatusBadge, WidgetCard } from "@/boltDashboard/components/widgetPrimitives";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;

function valueText(kpi: Rec): string {
  if (kpi.display_value != null) return formatReportValue(kpi.display_value);
  if (kpi.data_type === "date") return String(kpi.value ?? "—");
  return formatCellValue(kpi.value, kpi.data_type);
}

function cardFill(theme: ThemeTokens, key: string, status?: string, semantic?: string): string {
  if (key === "cumulative_planned_progress") return theme.colors.surface_secondary ?? "#E7E3FA";
  if (key === "cumulative_actual_progress") return theme.colors.positive_bg ?? "#E6F5EF";
  if (status === "ahead" || semantic === "positive_variance") return theme.colors.positive_bg ?? "#E6F5EF";
  if (status === "behind" || status === "critical" || semantic === "negative_variance" || semantic === "critical") {
    return theme.colors.negative_bg ?? "#FBE9E5";
  }
  return theme.colors.surface_secondary ?? "#E7E3FA";
}

function DetailLine({ children, theme }: { children: React.ReactNode; theme: ThemeTokens }) {
  return (
    <p className="break-words text-[12px] leading-5" style={{ color: theme.colors.text_secondary, overflowWrap: "anywhere" }}>
      {typeof children === "string" ? formatReportValue(children) : children}
    </p>
  );
}

function ProgressKpiCard({ theme, kpi, compact = false }: { theme: ThemeTokens; kpi: Rec; compact?: boolean }) {
  const previous = typeof kpi.comparison_value === "number" ? kpi.comparison_display_value ?? formatCellValue(kpi.comparison_value, kpi.data_type) : null;
  const variance = kpi.variance_display_value ?? (typeof kpi.variance === "number" ? `${kpi.variance.toFixed(2)} ${kpi.variance_unit ?? ""}`.trim() : null);
  return (
    <div
      className="flex min-w-0 flex-col gap-3 overflow-hidden p-5"
      style={{
        background: cardFill(theme, String(kpi.key), kpi.status, kpi.semantic_series),
        border: `1px solid ${theme.colors.subtle_border ?? "#D9D6E8"}`,
        borderRadius: radius(theme, "kpi_card"),
        minHeight: compact ? 190 : 248,
      }}
    >
      <span className="break-words text-[12px] font-semibold uppercase leading-4" style={{ color: theme.colors.text_secondary, letterSpacing: "0.04em" }}>
        {String(kpi.label ?? kpi.key ?? "")}
      </span>
      <span className={`break-words font-semibold tabular-nums ${compact ? "text-[26px] leading-8" : "text-[32px] leading-9"}`} style={{ color: theme.colors.text_primary, overflowWrap: "anywhere" }}>
        {valueText(kpi)}
        {kpi.unit && kpi.data_type !== "date" && kpi.data_type !== "text" && !String(kpi.display_value ?? "").includes(String(kpi.unit)) ? (
          <span className="ml-1 text-[18px] font-medium" style={{ color: theme.colors.text_secondary }}>
            {String(kpi.unit)}
          </span>
        ) : null}
      </span>
      <div className="mt-auto flex flex-col gap-1.5 border-t pt-3" style={{ borderColor: theme.colors.subtle_border ?? "#D9D6E8" }}>
        {previous && (
          <DetailLine theme={theme}>
            {String(kpi.comparison_label ?? "Previous reporting week")}: <strong>{formatReportValue(previous)}</strong>
          </DetailLine>
        )}
        {variance && (
          <DetailLine theme={theme}>
            <strong style={{ color: kpi.status === "ahead" ? theme.colors.success : kpi.status === "behind" ? theme.colors.critical : theme.colors.text_primary }}>
              {variance}
            </strong>
          </DetailLine>
        )}
        {kpi.status && (
          <StatusBadge theme={theme} status={String(kpi.status)} label={kpi.status_label ? String(kpi.status_label) : undefined} />
        )}
        {!previous && !variance && kpi.comparison_label && <DetailLine theme={theme}>{String(kpi.comparison_label)}</DetailLine>}
      </div>
    </div>
  );
}

const STATUS_COLORS: Record<string, string> = { critical: "#DB694F", warning: "#D99A39", on_track: "#359D78" };

const isMissing = (value: unknown) => value == null || value === "";
const quantity = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });

function scheduleValue(kpi: Rec): string {
  const value = isMissing(kpi.display_value) ? kpi.value : kpi.display_value;
  if (isMissing(value)) return "Not reported";
  if (/^\d{4}-\d{2}-\d{2}/.test(String(value))) return formatReportDate(value);
  return isMissing(kpi.display_value) ? formatCellValue(value, kpi.data_type) : formatReportValue(value);
}

/** Supplied variance text first; otherwise a signed amount, worded only for day counts against plan. */
function scheduleVariance(kpi: Rec): string | null {
  const reference = isMissing(kpi.variance_reference) ? "" : ` vs ${String(kpi.variance_reference)}`;
  if (!isMissing(kpi.variance_display_value)) return `${formatReportValue(kpi.variance_display_value)}${reference}`;
  if (typeof kpi.variance !== "number") return null;
  const unit = String(kpi.variance_unit ?? kpi.unit ?? "");
  if (/^days?$/i.test(unit) && !reference) {
    if (kpi.variance === 0) return "No variance from plan";
    return `${quantity(Math.abs(kpi.variance))} ${unit} ${kpi.variance > 0 ? "beyond" : "ahead of"} plan`;
  }
  return `${kpi.variance > 0 ? "+" : ""}${quantity(kpi.variance)} ${unit}`.trim() + reference;
}

function ScheduleKpiCard({ theme, kpi, colorPolicy }: { theme: ThemeTokens; kpi: Rec; colorPolicy?: Rec }) {
  const value = scheduleValue(kpi);
  const missing = isMissing(kpi.display_value) && isMissing(kpi.value);
  const isDate = kpi.data_type === "date";
  const unit = !missing && !isDate && kpi.data_type !== "text" && !isMissing(kpi.unit)
    && !value.toLowerCase().includes(String(kpi.unit).toLowerCase()) ? String(kpi.unit) : null;
  const comparison = isMissing(kpi.comparison_display_value) && isMissing(kpi.comparison_value) ? null
    : `${String(kpi.comparison_label ?? (isDate ? "Planned completion" : "Previous reporting week"))}: ${
      scheduleValue({ value: kpi.comparison_value, display_value: kpi.comparison_display_value, data_type: kpi.data_type })}`;
  const status = kpi.status === "behind" || kpi.status === "critical" ? "delayed" : kpi.status;
  const statusLabel = kpi.status_label ? String(kpi.status_label) : undefined;
  // "Schedule Status: Delayed" needs no second "Delayed" badge beneath it.
  const words = (text: unknown) => String(text ?? "").toLowerCase().replace(/[_\s]+/g, " ").trim();
  const showBadge = !!status && words(value) !== words(statusLabel ?? status);
  // The report names a design colour for each status; without one the value stays neutral.
  const token = kpi.status ? colorPolicy?.[`${words(kpi.status).replace(/ /g, "_")}_token`] : undefined;
  const valueColor = typeof token === "string" ? theme.colors[`semantic_${token}`] ?? theme.colors[token] ?? STATUS_COLORS[token] : undefined;
  const rawSupport = kpi.supporting_text ? formatReportValue(kpi.supporting_text) : "";
  // The data feed labels the forecast method as "Completion forecast basis:
  // MAX_EARLY_FINISH(...)". That is internal jargon — show a plain-language
  // note instead of the raw basis string.
  const supportingText = /^(completion\s+)?forecast basis:/i.test(rawSupport)
    ? "Forecast reflects the latest expected finish across remaining schedule activities"
    : rawSupport;
  const details = [scheduleVariance(kpi), comparison, isMissing(kpi.change_display_value) ? null : `Change: ${kpi.change_display_value}`, supportingText]
    .filter((line): line is string => !!line);
  return (
    <div
      className="flex min-w-0 flex-col gap-2 overflow-hidden p-4"
      style={{
        background: theme.colors.surface_secondary ?? "#E7E3FA",
        border: `1px solid ${theme.colors.subtle_border ?? "#D9D6E8"}`,
        borderRadius: radius(theme, "kpi_card"),
      }}
    >
      <span className="break-words text-[11px] font-semibold uppercase leading-4" style={{ color: theme.colors.text_secondary, letterSpacing: "0.04em" }}>
        {String(kpi.label ?? kpi.key ?? "")}
      </span>
      <span className={`break-words font-semibold tabular-nums ${missing ? "text-[16px] leading-8" : "text-[26px] leading-8"}`} style={{ color: missing ? theme.colors.muted_text : valueColor ?? theme.colors.text_primary, overflowWrap: "anywhere" }}>
        {value}
        {unit && (
          <span className="ml-1 text-[14px] font-medium" style={{ color: theme.colors.text_secondary }}>
            {unit}
          </span>
        )}
      </span>
      {showBadge && <span><StatusBadge theme={theme} status={String(status)} label={statusLabel} /></span>}
      {details.length > 0 && (
        <div className="mt-auto flex flex-col gap-1 border-t pt-2" style={{ borderColor: theme.colors.subtle_border ?? "#D9D6E8" }}>
          {details.map((line) => <DetailLine key={line} theme={theme}>{line}</DetailLine>)}
        </div>
      )}
    </div>
  );
}

export function ProgressPositionPanel({ theme, ast }: { theme: ThemeTokens; ast: WidgetAst }) {
  const content = (ast.content ?? {}) as Rec;
  const kpis = Array.isArray(content.kpis) ? (content.kpis as Rec[]) : [];
  const observations = Array.isArray(content.observations) ? (content.observations as string[]) : [];
  // Cumulative pair emphasized on top; variance and weekly increments below.
  const emphasizedKeys = ["cumulative_planned_progress", "cumulative_actual_progress"];
  const emphasized = kpis.filter((k) => emphasizedKeys.includes(String(k.key)));
  const secondary = kpis.filter((k) => !emphasizedKeys.includes(String(k.key)));
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        {emphasized.map((kpi) => <ProgressKpiCard key={String(kpi.key)} theme={theme} kpi={kpi} />)}
      </div>
      {secondary.length > 0 && (
        <div className="grid min-w-0 grid-cols-2 gap-4 md:grid-cols-3">
          {secondary.map((kpi) => <ProgressKpiCard key={String(kpi.key)} theme={theme} kpi={kpi} compact />)}
        </div>
      )}
      {observations.map((note, i) => (
        <p key={i} className="break-words text-[12px] leading-5" style={{ color: theme.colors.text_secondary, overflowWrap: "anywhere" }}>
          {note}
        </p>
      ))}
    </div>
  );
}

export function SchedulePositionPanel({ theme, ast }: { theme: ThemeTokens; ast: WidgetAst }) {
  const content = (ast.content ?? {}) as Rec;
  // Current reports use items[]; earlier ones used kpis[], metrics[] or components[].
  const items = ([content.items, content.kpis, content.metrics, content.components]
    .find((list) => Array.isArray(list) && list.length > 0) ?? []) as Rec[];
  // Follow the report's own card rows; metrics it does not place come last.
  const rows = (Array.isArray(content.internal_layout) ? [...(content.internal_layout as Rec[])] : [])
    .sort((a, b) => Number(a.row ?? 0) - Number(b.row ?? 0))
    .map((row) => (Array.isArray(row.cards) ? (row.cards as Rec[]) : [])
      .flatMap((card) => (Array.isArray(card.fields) ? card.fields : []).flatMap((field: unknown) => items.filter((item) => item.key === field))) as Rec[]);
  const unplaced = items.filter((item) => !rows.some((row) => row.includes(item)));
  const colorPolicy = (ast.render_options as Rec | undefined)?.text_color_policy as Rec | undefined;
  const observations = Array.isArray(content.observations) ? (content.observations as string[]) : [];
  const indicators = Array.isArray(content.status_indicators) ? (content.status_indicators as Rec[]) : [];
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {[...rows, unplaced].filter((row) => row.length > 0).map((row, r) => (
        <div key={r} className={`grid min-w-0 grid-cols-1 gap-3 ${row.length > 1 ? "sm:grid-cols-2" : ""}`}>
          {row.map((item, i) => (
            <ScheduleKpiCard key={`${String(item.key ?? item.component_id)}-${i}`} theme={theme} kpi={item} colorPolicy={colorPolicy?.[String(item.key)] as Rec | undefined} />
          ))}
        </div>
      ))}
      {!items.length && (
        <p className="py-4 text-center text-[13px]" style={{ color: theme.colors.muted_text }}>
          No schedule metrics were supplied for this update.
        </p>
      )}
      {observations.map((note) => <DetailLine key={note} theme={theme}>{note}</DetailLine>)}
      {indicators.map((indicator, i) => (
        <div key={`${String(indicator.key)}-${i}`} className="break-words rounded-xl p-4 text-[12px] leading-5" style={{ background: theme.colors.warning_bg ?? "#FBF1DF", color: theme.colors.warning ?? "#D99A39" }}>
          {String(indicator.message ?? indicator.label ?? "")}
        </div>
      ))}
    </div>
  );
}

export function PositionWidget({ theme, ast, widgetId, title, widgetType, dataStatus, className }: { theme: ThemeTokens; ast: WidgetAst; widgetId: string; title: string; widgetType: string; dataStatus?: string; className?: string }) {
  const isSchedule = widgetId === "WGT-003";
  return (
    <WidgetCard
      theme={theme}
      title={title}
      widgetId={widgetId}
      dataStatus={dataStatus}
      className={className}
      eyebrow={`${widgetId} · ${widgetType}`}
      headerStatus={dataStatus === "partial" ? "partial" : undefined}
    >
      {isSchedule ? <SchedulePositionPanel theme={theme} ast={ast} /> : <ProgressPositionPanel theme={theme} ast={ast} />}
    </WidgetCard>
  );
}


// WGT-021 — submission KPIs in the WGT-002 card style. The total-transmittal
// card spans wider; the per-status cards (A/B/C/D/UR) sit in a narrower row.
function SubmissionsKpiCard({ theme, kpi, phaseFill, emphasized = false }: { theme: ThemeTokens; kpi: Rec; phaseFill?: string; emphasized?: boolean }) {
  const previous = typeof kpi.comparison_value === "number" ? kpi.comparison_display_value ?? formatCellValue(kpi.comparison_value, kpi.data_type) : null;
  const variance = kpi.variance_display_value ?? (typeof kpi.variance === "number" ? `${kpi.variance.toFixed(2)} ${kpi.variance_unit ?? ""}`.trim() : null);
  return (
    <div
      className="flex min-w-0 flex-col gap-3 overflow-hidden p-5"
      style={{
        background: phaseFill ?? cardFill(theme, String(kpi.key), kpi.status, kpi.semantic_series),
        border: `1px solid ${theme.colors.subtle_border ?? "#D9D6E8"}`,
        borderRadius: radius(theme, "kpi_card"),
        minHeight: emphasized ? 248 : 190,
      }}
    >
      <span className="break-words text-[12px] font-semibold uppercase leading-4" style={{ color: theme.colors.text_secondary, letterSpacing: "0.04em" }}>
        {String(kpi.label ?? kpi.key ?? "")}
      </span>
      <span
        className={`break-words font-semibold tabular-nums ${emphasized ? "text-[32px] leading-9" : "text-[26px] leading-8"}`}
        style={{ color: theme.colors.text_primary, overflowWrap: "anywhere" }}
      >
        {valueText(kpi)}
        {kpi.unit && kpi.data_type !== "date" && kpi.data_type !== "text" && !String(kpi.display_value ?? "").includes(String(kpi.unit)) ? (
          <span className="ml-1 text-[18px] font-medium" style={{ color: theme.colors.text_secondary }}>
            {String(kpi.unit)}
          </span>
        ) : null}
      </span>
      <div className="mt-auto flex flex-col gap-1.5 border-t pt-3" style={{ borderColor: theme.colors.subtle_border ?? "#D9D6E8" }}>
        {previous && (
          <DetailLine theme={theme}>
            {String(kpi.comparison_label ?? "Previous reporting week")}: <strong>{formatReportValue(previous)}</strong>
          </DetailLine>
        )}
        {variance && <DetailLine theme={theme}><strong>{variance}</strong></DetailLine>}
        {kpi.supporting_text && <DetailLine theme={theme}>{formatReportValue(kpi.supporting_text)}</DetailLine>}
        {kpi.status && (
          <StatusBadge theme={theme} status={String(kpi.status)} label={kpi.status_label ? String(kpi.status_label) : undefined} />
        )}
      </div>
    </div>
  );
}

export function SubmissionsKpiPanel({ theme, ast }: { theme: ThemeTokens; ast: WidgetAst }) {
  const content = (ast.content ?? {}) as Rec;
  const items = (content.items ?? content.kpis ?? content.metrics) as unknown;
  const groups = new Map<string, { label: string; cards: Rec[] }>();
  for (const kpi of Array.isArray(items) ? items as Rec[] : []) {
    const phase = kpi.phase;
    const label = String(kpi.phase_name ?? kpi.phase_label ?? phase?.name ?? phase?.label
      ?? (typeof phase === "string" ? phase : kpi.phase_code ?? phase?.code ?? "")).trim();
    const key = String(kpi.phase_code ?? phase?.code ?? label).trim().toUpperCase() || label.toUpperCase();
    const group = groups.get(key) ?? { label, cards: [] };
    group.cards.push(kpi);
    groups.set(key, group);
  }
  const hasPhases = groups.size > 1 || !groups.has("");
  const isTransmittal = (k: Rec) => /transmittal/i.test(String(k.key ?? "")) || /total/i.test(String(k.label ?? ""));

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {[...groups].map(([phase, { label, cards }]) => {
        const hue = [...phase].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0) % 360;
        const phaseFill = phase ? `hsl(${hue} 65% 93%)` : undefined;
        const emphasized = cards.filter(isTransmittal);
        const statusCards = cards.filter(kpi => !isTransmittal(kpi));
        return (
          <section key={phase} aria-label={hasPhases ? label || "Phase not specified" : undefined} className="flex min-w-0 flex-col gap-4">
            {hasPhases && <h3 className="text-[14px] font-semibold" style={{ color: theme.colors.text_primary }}>{label || "Phase not specified"}</h3>}
            {emphasized.length > 0 && (
              <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
                {emphasized.map((kpi, i) => <SubmissionsKpiCard key={`${String(kpi.key)}-${i}`} theme={theme} kpi={kpi} phaseFill={phaseFill} emphasized />)}
              </div>
            )}
            {statusCards.length > 0 && (
              <div
                className="grid min-w-0 grid-cols-2 gap-4 sm:grid-cols-3"
                style={{ gridTemplateColumns: `repeat(auto-fit, minmax(0, ${statusCards.length <= 5 ? "1fr" : "160px"}))` }}
              >
                {statusCards.map((kpi, i) => <SubmissionsKpiCard key={`${String(kpi.key)}-${i}`} theme={theme} kpi={kpi} phaseFill={phaseFill} />)}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
