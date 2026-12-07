import { formatReportValue } from '@/lib/reportPrecision';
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

function ScheduleKpiCard({ theme, kpi }: { theme: ThemeTokens; kpi: Rec }) {
  const dateComparison = kpi.data_type === "date" && kpi.comparison_value ? `${String(kpi.comparison_label ?? "Planned completion")}: ${String(kpi.comparison_value)}` : null;
  const variance = typeof kpi.variance === "number" && kpi.variance_unit ? `${Math.round(kpi.variance)} ${String(kpi.variance_unit)}` : null;
  const status = kpi.status === "behind" || kpi.status === "critical" ? "delayed" : kpi.status;
  const rawSupport = kpi.supporting_text ? formatReportValue(kpi.supporting_text) : "";
  // The data feed labels the forecast method as "Completion forecast basis:
  // MAX_EARLY_FINISH(...)". That is internal jargon — show a plain-language
  // note instead of the raw basis string.
  const supportingText = /^(completion\s+)?forecast basis:/i.test(rawSupport)
    ? "Forecast reflects the latest expected finish across remaining schedule activities"
    : rawSupport;
  return (
    <div
      className="flex min-w-0 flex-col gap-3 overflow-hidden p-5"
      style={{
        background: theme.colors.surface_secondary ?? "#E7E3FA",
        border: `1px solid ${theme.colors.subtle_border ?? "#D9D6E8"}`,
        borderRadius: radius(theme, "kpi_card"),
        minHeight: 190,
      }}
    >
      <span className="break-words text-[12px] font-semibold uppercase leading-4" style={{ color: theme.colors.text_secondary, letterSpacing: "0.04em" }}>
        {String(kpi.label ?? kpi.key ?? "")}
      </span>
      <span className="break-words text-[32px] font-semibold leading-9 tabular-nums" style={{ color: theme.colors.text_primary, overflowWrap: "anywhere" }}>
        {valueText(kpi)}
        {kpi.unit && kpi.data_type !== "date" && kpi.data_type !== "text" ? (
          <span className="ml-1 text-[18px] font-medium" style={{ color: theme.colors.text_secondary }}>
            {String(kpi.unit)}
          </span>
        ) : null}
      </span>
      {status && <StatusBadge theme={theme} status={status} label={status === "delayed" ? "delayed" : undefined} />}
      <div className="mt-auto flex flex-col gap-1.5 border-t pt-3" style={{ borderColor: theme.colors.subtle_border ?? "#D9D6E8" }}>
        {variance && <DetailLine theme={theme}>{variance} beyond plan</DetailLine>}
        {dateComparison && <DetailLine theme={theme}>{dateComparison}</DetailLine>}
        {supportingText && <DetailLine theme={theme}>{supportingText}</DetailLine>}
      </div>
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
  const items = Array.isArray(content.items) ? (content.items as Rec[]) : [];
  const indicators = Array.isArray(content.status_indicators) ? (content.status_indicators as Rec[]) : [];
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        {items.map((item) => <ScheduleKpiCard key={String(item.key)} theme={theme} kpi={item} />)}
      </div>
      {indicators.map((indicator) => (
        <div key={String(indicator.key)} className="break-words rounded-xl p-4 text-[12px] leading-5" style={{ background: theme.colors.warning_bg ?? "#FBF1DF", color: theme.colors.warning ?? "#D99A39" }}>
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
