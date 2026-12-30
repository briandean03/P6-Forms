import { useState } from "react";
import type { WidgetAst } from "../api/dashboardApi";
import type { ThemeTokens } from "../theme/designTheme";
import { radius } from "../theme/designTheme";

type Issue = {
  row_id?: string;
  document_reference?: string;
  description?: string;
  document_type?: string;
  discipline?: string;
  status_code?: string;
  status_label?: string;
  revision?: number | string | null;
  open_date?: string | null;
  response_date?: string | null;
  date_issued_to_contractor?: string | null;
  age_days?: number | null;
  overdue_days?: number | null;
};
type CountTotals = {
  exception_count?: number;
  total_open_count?: number;
  within_threshold_count?: number;
  oldest_age_days?: number;
};
type AgingBand = { key: string; label: string; minimum_inclusive: number; maximum_inclusive?: number | null };
type SortOption = { field: "overdue_days" | "discipline" | "document_reference"; label: string; direction: "desc" | "asc" };
type RegisterOptions = {
  aging_policy?: { threshold_days?: number };
  filters?: { aging?: { bands?: AgingBand[] }; search?: { placeholder?: string } };
  sorting?: { default_field?: string; default_direction?: string; options?: SortOption[] };
  pagination?: { enabled?: boolean; page_size?: number; page_size_options?: number[] };
  issue_card?: { missing_value_display?: string };
  summary?: { metrics?: { key: string; label: string; unit?: string }[] };
};

const emptyFilters = { type: "", discipline: "", status: "", aging: "", search: "" };
const disciplineLabel = (code: string) => code === "CIV" ? "Civil" : code;
const numeric = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
function reportDate(value: string | null | undefined) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : dateFormat.format(date);
}
function matchesBand(issue: Issue, band: AgingBand) {
  return numeric(issue.age_days) && issue.age_days >= band.minimum_inclusive
    && (band.maximum_inclusive == null || issue.age_days <= band.maximum_inclusive);
}
function compareIssues(a: Issue, b: Issue, { field, direction }: SortOption) {
  const left = a[field], right = b[field];
  if (left == null) return right == null ? 0 : 1;
  if (right == null) return -1;
  const order = typeof left === "number" && typeof right === "number"
    ? left - right : String(left).localeCompare(String(right), undefined, { numeric: true });
  return direction === "desc" ? -order : order;
}

export function QAQCExceptionRegister({ theme, ast, reportWeek, dataDate }: {
  theme: ThemeTokens;
  ast: WidgetAst;
  reportWeek?: number | null;
  dataDate?: string;
}) {
  const content = ast.content;
  const rows: Issue[] = Array.isArray(content.rows) ? content.rows : [];
  const totals = content.totals as CountTotals | undefined;
  const options = (ast.render_options as { qaqc_exception_register?: RegisterOptions } | undefined)?.qaqc_exception_register;
  const bands = options?.filters?.aging?.bands ?? [];
  const sortOptions = options?.sorting?.options ?? [{ field: "overdue_days", label: "Most overdue", direction: "desc" }] satisfies SortOption[];
  const firstSort = Math.max(0, sortOptions.findIndex(option => option.field === options?.sorting?.default_field
    && option.direction === options.sorting.default_direction));
  const [filters, setFilters] = useState(emptyFilters);
  const [sort, setSort] = useState(firstSort);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(options?.pagination?.page_size || 10);

  const overdue = totals?.exception_count ?? rows.length;
  const totalOpen = totals?.total_open_count;
  const withinThreshold = totals?.within_threshold_count ?? (numeric(totalOpen) && totalOpen >= overdue ? totalOpen - overdue : undefined);
  const types = Array.from(new Set(rows.flatMap(row => row.document_type ? [row.document_type] : [])));
  const disciplines = Array.from(new Set(rows.flatMap(row => row.discipline ? [row.discipline] : [])));
  const statuses = Array.from(new Map(rows.flatMap(row => row.status_code ? [[row.status_code, row.status_label ?? row.status_code] as const] : [])));
  const activeBand = bands.find(band => band.key === filters.aging);
  const query = filters.search.trim().toLowerCase();
  const matching = rows.filter(row => (!filters.type || row.document_type === filters.type)
    && (!filters.discipline || row.discipline === filters.discipline) && (!filters.status || row.status_code === filters.status)
    && (!activeBand || matchesBand(row, activeBand)) && (!query || [row.document_reference, row.description, row.document_type, row.discipline, disciplineLabel(row.discipline ?? "")]
      .some(value => value?.toLowerCase().includes(query))));
  if (sortOptions[sort]) matching.sort((a, b) => compareIssues(a, b, sortOptions[sort]));
  const paginate = options?.pagination?.enabled === true;
  const start = paginate ? page * pageSize : 0;
  const end = paginate ? Math.min(start + pageSize, matching.length) : matching.length;
  const formattedDate = reportDate(typeof content.as_of_date === "string" ? content.as_of_date : dataDate);
  const threshold = options?.aging_policy?.threshold_days;
  const metadata = [
    reportWeek != null ? `Week ${reportWeek}` : undefined,
    formattedDate ? `Data date: ${formattedDate}` : undefined,
    numeric(threshold) ? `${threshold}-day aging threshold` : undefined,
  ].filter(Boolean);
  const border = theme.colors.subtle_border ?? "#DFDFE4";
  const muted = theme.colors.text_secondary ?? "#666873";
  const primary = theme.colors.surface_primary ?? "#FFFFFF";
  const accent = theme.colors.planned ?? "#5741DF";
  const critical = theme.colors.critical ?? "#C36450";
  const positive = theme.colors.success ?? "#359D78";
  const badge = "rounded-full px-2.5 py-1 text-xs font-medium";
  const control = "rounded-md border px-2.5 py-1.5 text-sm disabled:opacity-50";
  const missing = options?.issue_card?.missing_value_display ?? "Not recorded";
  const change = (key: keyof typeof emptyFilters, value: string) => {
    setFilters(previous => ({ ...previous, [key]: value }));
    setPage(0);
  };
  const pillFilter = (key: keyof typeof emptyFilters, name: string, all: string, choices: { value: string; label: string; count: number }[]) => (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={name}>
      {[{ value: "", label: all, count: rows.length }, ...choices].map(choice => (
        <button type="button" key={choice.value} className={`${badge} border`} aria-pressed={filters[key] === choice.value}
          style={{ borderColor: border, background: filters[key] === choice.value ? accent : primary, color: filters[key] === choice.value ? "#FFF" : muted }}
          onClick={() => change(key, choice.value)}>{choice.label} <span className="tabular-nums">{choice.count}</span></button>
      ))}
    </div>
  );
  const oldestMetric = options?.summary?.metrics?.find(metric => metric.key === "oldest_age_days");
  const oldestAge = totals?.oldest_age_days ?? rows.reduce<number | undefined>((oldest, row) =>
    numeric(row.age_days) ? Math.max(oldest ?? row.age_days, row.age_days) : oldest, undefined);
  const summary = [
    { label: "Total open", value: totalOpen },
    { label: "Overdue exceptions", value: overdue, color: critical, highlight: true },
    { label: "Within threshold", value: withinThreshold, color: positive },
    ...(oldestMetric ? [{ label: oldestMetric.label, value: oldestAge, unit: oldestMetric.unit }] : []),
  ].filter(metric => numeric(metric.value));

  return (
    <div className="space-y-3" role="region" aria-label="QA/QC exception register">
      {metadata.length > 0 && <p className="text-sm" style={{ color: muted }}>{metadata.join(" · ")}</p>}
      <dl className="grid gap-2 sm:grid-flow-col sm:auto-cols-fr">
        {summary.map(metric => (
          <div key={metric.label} className="rounded-xl border px-3 py-2" style={{ borderColor: metric.highlight ? critical : border, background: metric.highlight ? theme.colors.negative_bg ?? "#FBF4F1" : primary }}>
            <dt className="text-sm" style={{ color: muted }}>{metric.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: metric.color }}>{metric.value}{"unit" in metric && metric.unit ? ` ${metric.unit}` : ""}</dd>
          </div>
        ))}
      </dl>
      {types.length > 0 && <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="Overdue counts by document type">
        {types.map(type => (
          <button type="button" key={type} className="rounded-lg border px-3 py-2 text-left" aria-pressed={filters.type === type}
            style={{ borderColor: filters.type === type ? accent : border }}
            onClick={() => change("type", filters.type === type ? "" : type)}>
            <span className="block text-sm" style={{ color: muted }}>{type === "NCR" ? "Non-Conformance Reports" : type === "SOR" ? "Site Observation Reports" : type}</span>
            <strong>{rows.filter(row => row.document_type === type).length} {type}</strong>
          </button>
        ))}
      </div>}
      {rows.length > 0 && <div className="space-y-2.5 border-t pt-3 print:hidden" style={{ borderColor: border }}>
        {types.length > 0 && pillFilter("type", "Document type", "All types", types.map(type =>
          ({ value: type, label: type, count: rows.filter(row => row.document_type === type).length })))}
        {disciplines.length > 0 && pillFilter("discipline", "Discipline", "All disciplines", disciplines.map(code =>
          ({ value: code, label: disciplineLabel(code), count: rows.filter(row => row.discipline === code).length })))}
        {bands.length > 0 && pillFilter("aging", "Age in days", "All ages", bands.map(band =>
          ({ value: band.key, label: band.label, count: rows.filter(row => matchesBand(row, band)).length })))}
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs" style={{ color: muted }}>Search QA/QC records
            <input type="search" className={control} style={{ borderColor: border }} value={filters.search}
              placeholder={options?.filters?.search?.placeholder} onChange={event => change("search", event.target.value)} />
          </label>
          {statuses.length > 1 && <label className="flex flex-col gap-1 text-xs" style={{ color: muted }}>Status
            <select className={control} style={{ borderColor: border }} value={filters.status} onChange={event => change("status", event.target.value)}>
              <option value="">All statuses</option>{statuses.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>}
          <label className="flex flex-col gap-1 text-xs" style={{ color: muted }}>Sort exceptions
            <select className={control} style={{ borderColor: border }} value={sort} onChange={event => { setSort(Number(event.target.value)); setPage(0); }}>
              {sortOptions.map((option, index) => <option key={`${option.field}-${option.direction}`} value={index}>{option.label}</option>)}
            </select>
          </label>
          <button type="button" className={control} style={{ borderColor: border }} onClick={() => { setFilters(emptyFilters); setSort(firstSort); setPage(0); }}>Clear filters</button>
        </div>
      </div>}
      <p role="status" className="text-sm" style={{ color: muted }}>{matching.length} of {rows.length} exception records</p>
      {matching.map((issue, index) => {
        const fields = [
          ["Open date", reportDate(issue.open_date)], ["Response date", reportDate(issue.response_date)],
          ["Issued to contractor", reportDate(issue.date_issued_to_contractor)],
          ["Total age", numeric(issue.age_days) ? `${issue.age_days} days` : undefined],
        ];
        return <article key={issue.row_id ?? `${issue.document_reference}-${index}`} className={`space-y-2.5 border p-3 [break-inside:avoid]${index < start || index >= end ? " hidden print:block" : ""}`}
          style={{ background: primary, borderColor: border, borderRadius: radius(theme, "radius_md") }}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="flex flex-wrap items-center gap-x-2">
              {issue.document_reference && <strong className="break-all" style={{ color: accent }}>{issue.document_reference}</strong>}
              {issue.revision != null && issue.revision !== "" && <span style={{ color: muted }}>Rev. {String(issue.revision).padStart(2, "0")}</span>}
            </div>
            {issue.status_label && <span className={badge} style={{ background: theme.colors.warning_bg ?? "#FBF1DF", color: theme.colors.warning ?? "#89531C" }}>{issue.status_label}</span>}
          </div>
          {issue.description && <h3 className="break-words text-sm font-semibold">{issue.description}</h3>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {[issue.document_type, issue.discipline].filter(Boolean).map((value, i) => <span key={i} className={badge}
                style={{ background: theme.colors.surface_secondary ?? "#F3F3F5", color: muted }}>{value}</span>)}
            </div>
            {numeric(issue.overdue_days) && <span className={badge} style={{ background: theme.colors.negative_bg ?? "#FBE9E5", color: critical }}>{issue.overdue_days} days overdue</span>}
          </div>
          <dl className="grid grid-cols-2 gap-2 border-t pt-2.5 text-sm md:grid-cols-4" style={{ borderColor: border }}>
            {fields.map(([label, value]) => <div key={label}><dt style={{ color: muted }}>{label}</dt><dd className="font-medium" style={{ color: !value ? muted : undefined }}>{value ?? missing}</dd></div>)}
          </dl>
        </article>;
      })}
      {!matching.length && <p className="py-3 text-sm" style={{ color: muted }}>{rows.length ? "No exceptions match these filters." :
        (content.empty_state as { message?: string } | undefined)?.message ?? "No open QA/QC exceptions."}</p>}
      {paginate && matching.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm print:hidden">
        <button type="button" className={control} style={{ borderColor: border }} disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
        <span>{start + 1}–{end} of {matching.length}</span>
        <button type="button" className={control} style={{ borderColor: border }} disabled={(page + 1) * pageSize >= matching.length} onClick={() => setPage(page + 1)}>Next</button>
        <label className="flex items-center gap-2">Records per page
          <select className={control} style={{ borderColor: border }} value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(0); }}>
            {(options?.pagination?.page_size_options ?? [pageSize]).map(size => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>}
    </div>
  );
}
