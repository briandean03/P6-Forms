// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;
export type PerformanceKey = "ahead" | "on_time" | "delayed" | "unavailable";

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const percent = (value: unknown) => (finite(value) && value >= 0 && value <= 100 ? value : null);

/** Actual minus planned, in percentage points, before any rounding. Null when either is missing or invalid. */
export function tradeVariance(row: Rec, calculation: Rec = {}): number | null {
  const planned = percent(row[calculation.planned_value_field ?? "trade_cumulative_planned_percent_complete"]);
  const actual = percent(row[calculation.actual_value_field ?? "trade_cumulative_actual_percent_complete"]);
  return planned == null || actual == null ? null : actual - planned;
}

export function classifyVariance(variance: number | null, tolerance: number): PerformanceKey {
  if (variance == null) return "unavailable";
  // Absorbs floating-point noise so a variance equal to the tolerance stays on time.
  const limit = tolerance + 1e-9;
  return variance > limit ? "ahead" : variance < -limit ? "delayed" : "on_time";
}

export function formatVariance(variance: number | null, display: Rec = {}): string {
  if (variance == null) return display.null_display ?? "—";
  const digits = finite(display.decimal_places) ? display.decimal_places : 2;
  const fixed = Math.abs(variance).toFixed(digits);
  // A value that rounds to zero carries no sign.
  const sign = Number(fixed) === 0 ? "" : variance < 0 ? "−" : display.show_positive_sign === false ? "" : "+";
  return `${sign}${fixed} ${display.unit_label ?? "pp"}`;
}

export function toleranceSettings(performance: Rec) {
  const calculation: Rec = performance.calculation ?? {};
  const slider: Rec = performance.tolerance_slider ?? {};
  const first = (...values: unknown[]) => values.find(finite);
  const min = first(slider.minimum, calculation.minimum_tolerance_percentage_points) ?? 0;
  const max = Math.max(min, first(slider.maximum, calculation.maximum_tolerance_percentage_points) ?? min);
  const initial = first(calculation.tolerance_percentage_points, calculation.default_tolerance_percentage_points) ?? min;
  const step = first(slider.step);
  return { min, max, step: step && step > 0 ? step : 0.1, initial: Math.min(max, Math.max(min, initial)), digits: first(slider.decimal_places) ?? 2 };
}
