import { useMemo, useState } from "react";
import type { WidgetRow } from "@/boltDashboard/api/dashboardApi";
import type { ThemeTokens } from "@/boltDashboard/theme/designTheme";
import { LineChart, type ChartSeries } from "@/boltDashboard/components/charts";
import { SegmentedControl } from "@/boltDashboard/components/widgetPrimitives";
import { cumulativeProgress, type ProgressMode } from "@/boltDashboard/utils/cumulativeProgress";

/** WGT-008 chart. The Weekly / Monthly switch never depends on the widget JSON. */
export function CumulativeProgressTrend({ theme, content, series, widgets, dataDate, reportWeek }: {
  theme: ThemeTokens;
  content: Record<string, unknown>;
  series: ChartSeries[];
  widgets: WidgetRow[];
  dataDate?: string;
  reportWeek?: number | null;
}) {
  const [mode, setMode] = useState<ProgressMode>("monthly");
  const trend = useMemo(
    () => cumulativeProgress({ content, series, widgets, dataDate, reportWeek }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- series is derived from content
    [content, widgets, dataDate, reportWeek],
  );
  const weekly = mode === "weekly";
  return (
    <div className="mt-5 min-w-0">
      <SegmentedControl
        theme={theme}
        label="Cumulative progress period"
        value={mode}
        onChange={setMode}
        options={[{ value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }]}
      />
      <p className="text-[12px] font-semibold mb-2" style={{ color: theme.colors.text_secondary }}>
        Cumulative progress by {weekly ? "week" : "month"}
      </p>
      {trend.series.length > 0 && trend[mode].length > 0 ? (
        <LineChart
          // Remounting resets the visible range around the data date, so slider
          // indices never carry over between modes or reports.
          key={`${mode}:${trend.cutoff}`}
          theme={theme}
          data={trend[mode]}
          series={trend.series}
          categoryField="period_end"
          categoryLabelField="period_label"
          showPointLabels
          showDots={false}
          pointLabelSize={10}
          defaultBefore={weekly ? 8 : 3}
          defaultAfter={weekly ? 4 : 1}
          dataDate={trend.cutoff ?? undefined}
          valueCap={100}
          snapshots
        />
      ) : (
        <p className="text-[12px]" style={{ color: theme.colors.muted_text }}>
          No cumulative progress history was supplied for this update.
        </p>
      )}
    </div>
  );
}
