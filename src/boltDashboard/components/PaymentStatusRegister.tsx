import { useRef, useState } from "react";
import { AlertTriangle, Maximize2, X } from "lucide-react";
import { formatReportDate } from "@/lib/overallProgress";
import type { WidgetRow } from "../api/dashboardApi";
import type { ThemeTokens } from "../theme/designTheme";
import { WidgetCard } from "./widgetPrimitives";

type Payment = {
  row_id?: string;
  payment_reference?: string | null;
  payment_date?: string | null;
  status?: string | null;
  ipa_amount?: number | null;
  ipc_amount?: number | null;
  currency?: string | null;
};
type Metric = {
  key: string;
  label: string;
  calculation: "sum" | "latest_record_value" | "count_rows" | "count_matching_rows";
  format?: "compact_number" | "integer";
  value_field?: "ipa_amount" | "ipc_amount";
  decimal_places?: number;
  semantic_color?: string;
  subtitle?: string;
  show_qualification?: boolean;
  show_percentage_of_total?: boolean;
  filter_value?: string;
  action?: "clear_status_filter";
  clickable?: boolean;
};
export type PaymentRegisterOptions = {
  enabled?: boolean;
  expand_widget?: { enabled?: boolean };
  sorting?: { default_direction?: "asc" | "desc" };
  filters?: {
    status?: { status_order?: string[] };
    search?: { enabled?: boolean; placeholder?: string };
    year?: { enabled?: boolean };
  };
  pagination?: { enabled?: boolean; page_size?: number; page_size_options?: number[] };
  summary?: { enabled?: boolean; metrics?: Metric[] };
  table?: { missing_value_display?: string; amount_decimal_places?: number };
};

const ALL_STATUSES = "";
const displayNumber = (value: number, digits: number, notation: "standard" | "compact" = "standard") =>
  new Intl.NumberFormat("en-US", { notation, maximumFractionDigits: digits,
    minimumFractionDigits: notation === "standard" ? digits : 0 }).format(value);
const isAmount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const dateOf = (row: Payment) => typeof row.payment_date === "string" ? Date.parse(row.payment_date) : NaN;
const yearOf = (date: number) => Number.isFinite(date) ? String(new Date(date).getUTCFullYear()) : "";

function sumAmounts(rows: Payment[], field: "ipa_amount" | "ipc_amount") {
  const amounts = rows.map(row => row[field]);
  if (!amounts.length || !amounts.every(isAmount) || new Set(rows.flatMap(row => row.currency ? [row.currency] : [])).size > 1) return null;
  return amounts.reduce((sum, amount) => sum + amount, 0);
}

function readMetric(metric: Metric, rows: Payment[], counts: ReadonlyMap<string, number>, latest: Payment[], latestDate: string) {
  switch (metric.calculation) {
    case "sum":
      return { value: metric.value_field ? sumAmounts(rows, metric.value_field) : null,
        detail: metric.subtitle && `${metric.subtitle}${metric.show_qualification ? "*" : ""}` };
    case "latest_record_value": {
      const amounts = latest.map(row => metric.value_field && row[metric.value_field]);
      const value = amounts[0];
      return isAmount(value) && amounts.every(amount => amount === value)
        ? { value, detail: latestDate } : { value: null };
    }
    case "count_rows":
      return { value: rows.length, detail: metric.subtitle ?? "All supplied records" };
    case "count_matching_rows": {
      const value = counts.get(metric.filter_value ?? "") ?? 0;
      return {
        value,
        detail: metric.show_percentage_of_total && rows.length
          ? `${displayNumber(value * 100 / rows.length, 1, "compact")}% of register records`
          : metric.subtitle ?? (metric.filter_value === "Under Review" ? "Records under review" : undefined),
      };
    }
  }
}

export function PaymentStatusRegister({ theme, widget, options, dataDate, className }: {
  theme: ThemeTokens;
  widget: WidgetRow;
  options: PaymentRegisterOptions;
  dataDate?: string;
  className: string;
}) {
  const { widget_ast: ast, widget_id: id, widget_title: title } = widget;
  const [status, setStatus] = useState(ALL_STATUSES);
  const [year, setYear] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"asc" | "desc">(options.sorting?.default_direction ?? "desc");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(options.pagination?.page_size || 10);
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  const rows: Payment[] = Array.isArray(ast.content.rows) ? ast.content.rows : [];
  const qualification = ast.data_qualification as { reporting_data_date?: string } | undefined;
  const reportingDate = formatReportDate(qualification?.reporting_data_date ?? dataDate);
  const missing = options.table?.missing_value_display ?? "Not recorded";
  const counts = new Map<string, number>();
  rows.forEach(row => { if (row.status) counts.set(row.status, (counts.get(row.status) ?? 0) + 1); });
  const statuses = [...new Set([...(options.filters?.status?.status_order ?? ["Certified", "Under Review", "Received"]), ...counts.keys()])];
  const datedRows = rows.map(row => ({ row, date: dateOf(row) }));
  const latest = datedRows.reduce((date, entry) => Number.isFinite(entry.date) ? Math.max(date, entry.date) : date, -Infinity);
  const latestRows = datedRows.filter(entry => entry.date === latest).map(entry => entry.row);
  const years = [...new Set(datedRows.map(entry => yearOf(entry.date)).filter(Boolean))].sort().reverse();
  const query = search.trim().toLowerCase();
  const direction = sort === "asc" ? 1 : -1;
  const matching = datedRows
    .filter(({ row, date }) => (!status || row.status === status) && (!year || yearOf(date) === year)
      && (!query || [row.payment_reference, row.status].some(value => value?.toLowerCase().includes(query))))
    .map(entry => ({ ...entry, order: Number.isFinite(entry.date) ? direction * entry.date : Infinity }))
    .sort((a, b) => a.order === b.order ? 0 : a.order - b.order);
  const first = options.pagination?.enabled ? page * pageSize : 0;
  const end = options.pagination?.enabled ? Math.min(first + pageSize, matching.length) : matching.length;

  const muted = theme.colors.text_secondary ?? "#666";
  const border = theme.colors.subtle_border ?? "#E4E4E7";
  const planned = theme.colors.planned ?? "#5741DF";
  const green = theme.colors.success ?? "#359D78";
  const warning = theme.colors.warning ?? "#A16829";
  const textColor = theme.colors.text_primary ?? "#171717";
  const partial = (widget.data_status ?? ast.data_status) === "partial";
  const metrics = options.summary?.enabled ? options.summary.metrics ?? [] : [];
  const control = "rounded-md border bg-white px-2.5 py-1.5 text-sm disabled:opacity-50";
  const pill = (value: string) => value === "Certified"
    ? { backgroundColor: theme.colors.positive_bg ?? "#E6F5EF", color: green }
    : value === "Under Review" ? { backgroundColor: theme.colors.warning_bg ?? "#FBF1DF", color: warning }
    : { backgroundColor: "#F3F3F4", color: textColor };
  const applyStatus = (value: string) => { setStatus(value); setPage(0); };
  const amount = (value: unknown) => isAmount(value) ? displayNumber(value, options.table?.amount_decimal_places ?? 2) : missing;

  const body = (
    <div className="space-y-4">
      {reportingDate && <p className="text-sm" style={{ color: muted }}>Reporting data date: {reportingDate}</p>}
      {metrics.length > 0 && <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="group" aria-label="Payment summary">
        {metrics.map(metric => {
          const result = readMetric(metric, rows, counts, latestRows, formatReportDate(latestRows[0]?.payment_date));
          if (!result) return null;
          const metricColor = metric.semantic_color === "primary" ? planned : metric.semantic_color === "on_track" ? green
            : metric.semantic_color === "warning" ? warning : textColor;
          const value = result.value == null ? "Unavailable" : metric.format === "compact_number"
            ? displayNumber(result.value, metric.decimal_places ?? 2, "compact") : displayNumber(result.value, 0);
          const content = <>
            <span className="text-sm" style={{ color: muted }}>{metric.label}</span>
            <strong className="break-words text-xl font-semibold tabular-nums sm:text-2xl" style={{ color: metricColor }}>{value}</strong>
            {result.detail && <span className="text-xs" style={{ color: muted }}>{result.detail}</span>}
          </>;
          const card = "flex min-w-0 flex-col gap-2 rounded-xl border bg-white p-3 text-left";
          return metric.clickable ? <button key={metric.key} type="button" className={`${card} hover:shadow-sm`}
            style={{ borderColor: border }} onClick={() => applyStatus(metric.filter_value ?? ALL_STATUSES)}>{content}</button>
            : <div key={metric.key} className={card} style={{ borderColor: border }}>{content}</div>;
        })}
      </div>}

      <div className="space-y-2.5 border-t pt-4 print:hidden" style={{ borderColor: border }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Payment status filter">
            {[ALL_STATUSES, ...statuses].map(value => (
              <button key={value} type="button" aria-pressed={status === value} className="rounded-full px-2.5 py-1 text-xs font-semibold outline-offset-2"
                style={{ ...pill(value), outline: status === value ? `1px solid ${pill(value).color}` : undefined }}
                onClick={() => applyStatus(value)}>{value || "All"} · {value ? counts.get(value) ?? 0 : rows.length}</button>
            ))}
          </div>
          <select aria-label="Sort payments by date" value={sort} className={control} style={{ borderColor: border }}
            onChange={event => { setSort(event.target.value === "asc" ? "asc" : "desc"); setPage(0); }}>
            <option value="desc">Newest first</option>
            <option value="asc">Oldest first</option>
          </select>
        </div>
        {(options.filters?.search?.enabled || options.filters?.year?.enabled) && <details className="text-xs" style={{ color: muted }}>
          <summary className="cursor-pointer">More filters</summary>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            {options.filters.search?.enabled && <label className="flex min-w-0 flex-1 flex-col gap-1">Search payments
              <input value={search} type="search" className={control} style={{ borderColor: border }}
                placeholder={options.filters.search.placeholder} onChange={event => { setSearch(event.target.value); setPage(0); }} />
            </label>}
            {options.filters.year?.enabled && <label className="flex flex-col gap-1">Payment year
              <select className={control} style={{ borderColor: border }} value={year} onChange={event => { setYear(event.target.value); setPage(0); }}>
                <option value="">All years</option>{years.map(option => <option key={option}>{option}</option>)}
              </select>
            </label>}
            <button type="button" className={control} style={{ borderColor: border }} onClick={() => { setSearch(""); setYear(""); applyStatus(ALL_STATUSES); }}>
              Clear filters
            </button>
          </div>
        </details>}
      </div>

      <div className="overflow-x-auto">
        <table aria-label="Payment register" className="w-full min-w-[470px] border-collapse text-sm tabular-nums">
          <thead className="text-xs" style={{ color: muted }}>
            <tr className="border-b" style={{ borderColor: border }}>
              <th scope="col" className="w-2/5 py-2 text-left font-medium">Payment reference / date</th>
              <th scope="col" className="py-2 text-left font-medium">Status</th>
              <th scope="col" className="py-2 pl-3 text-right font-medium">IPA</th>
              <th scope="col" className="py-2 pl-3 text-right font-medium">IPC</th>
            </tr>
          </thead>
          <tbody>
            {matching.map(({ row }, index) => <tr key={row.row_id ?? index}
              className={`border-b last:border-b-0 hover:bg-neutral-50${index < first || index >= end ? " hidden print:table-row" : ""}`} style={{ borderColor: border }}>
              <td className="py-2.5 pr-3">
                <span className="block font-semibold">{row.payment_reference || missing}</span>
                <span className="text-xs" style={{ color: muted }}>{formatReportDate(row.payment_date) || missing}</span>
              </td>
              <td className="py-2.5">{row.status
                ? <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold" style={pill(row.status)}>{row.status}</span>
                : missing}</td>
              <td className="whitespace-nowrap py-2.5 pl-3 text-right">{amount(row.ipa_amount)}</td>
              <td className="whitespace-nowrap py-2.5 pl-3 text-right">{amount(row.ipc_amount)}</td>
            </tr>)}
            {!matching.length && <tr><td colSpan={4} className="py-5 text-center" style={{ color: muted }}>
              {rows.length ? "No payments match these filters." : "No payment records available."}
            </td></tr>}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <p role="status" className="text-xs" style={{ color: muted }}>
          {matching.length ? `Showing ${first + 1}–${end} of ${matching.length} ${matching.length === 1 ? "record" : "records"}` : "Showing 0 records"}
          {matching.length !== rows.length && ` (${rows.length} total)`}
        </p>
        {options.pagination?.enabled && matching.length > 0 && <div className="flex flex-wrap items-center gap-2 text-xs">
          <button type="button" className={control} style={{ borderColor: border }} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <button type="button" className={control} style={{ borderColor: border }} disabled={end >= matching.length} onClick={() => setPage(page + 1)}>Next</button>
          <label className="flex items-center gap-2">Rows per page
            <select className={control} style={{ borderColor: border }} value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(0); }}>
              {(options.pagination.page_size_options ?? [pageSize]).map(size => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        </div>}
      </div>
      {(partial || metrics.some(metric => metric.show_qualification)) && <div className="space-y-3 border-t pt-4 text-xs" style={{ borderColor: border, color: muted }}>
        {partial && <p className="flex items-start gap-2"><AlertTriangle size={15} className="shrink-0" style={{ color: warning }} />
          Partial data. Currency, amount aggregation basis and actual receipt of payments have not been verified.
        </p>}
        {metrics.some(metric => metric.show_qualification) && <p>* Listed amount sums are arithmetic summaries of the supplied register. Verified cumulative contract payments are unavailable.</p>}
      </div>}
    </div>
  );

  return <WidgetCard theme={theme} title={title} widgetId={id} className={className}
    dataStatus={(widget.data_status ?? ast.data_status) === "unavailable" ? "unavailable" : undefined}
    headerAction={options.expand_widget?.enabled && rows.length > 0 && <button type="button" aria-label="Expand payment register"
      className="rounded p-1 hover:bg-neutral-100 print:hidden" onClick={() => { dialog.current?.showModal(); setExpanded(true); }}>
      <Maximize2 size={17} aria-hidden="true" />
    </button>}>
    {!expanded && body}
    <dialog ref={dialog} aria-label={title} onClose={() => setExpanded(false)}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-6xl overflow-auto rounded-xl bg-white p-4 shadow-xl backdrop:bg-black/40 sm:p-6 print:hidden"
      style={{ color: textColor }}>
      <header className="mb-4 flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        <button type="button" aria-label="Close payment register" className="rounded p-1 hover:bg-neutral-100" onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
      </header>
      {expanded && body}
    </dialog>
  </WidgetCard>;
}
