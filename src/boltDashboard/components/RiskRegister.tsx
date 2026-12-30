import { useState } from 'react';
import type { WidgetAst } from '../api/dashboardApi';
import type { ThemeTokens } from '../theme/designTheme';
import { StatusBadge } from './widgetPrimitives';
import { formatReportNarrative } from '@/lib/reportPrecision';

type Finding = Record<string, unknown>;
type CategoryCard = { key: string; label: string; semantic_color_token?: string };
type SortKey = keyof typeof SORTS;
const riskDateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const CATEGORY_KEYS: Record<string, string> = {
  confirmed_existing_issue: 'existing_issues',
  emerging_future_risk: 'emerging_risks',
  area_of_concern: 'areas_of_concern',
};
const DETAIL_LABELS: Record<string, string> = {
  full_description: 'Full description', observed_fact: 'Observed fact',
  analytical_interpretation: 'Assessment', potential_consequence: 'Potential consequence',
  risk_cause: 'Risk cause', affected_areas: 'Affected areas', impact: 'Impact',
  likelihood: 'Likelihood', risk_score: 'Risk score', evidence_confidence: 'Evidence confidence',
  verification_required: 'Verification required', evidence_refs: 'Evidence references',
  related_finding_ids: 'Related findings (shared evidence, relationship unverified)',
};
const SORTS = { source_order: 'Report order', priority: 'Priority', criticality: 'Criticality', risk_score: 'Risk score', category: 'Category', domain: 'Domain' };
const PRIORITIES = ['critical', 'high', 'medium', 'low', 'monitor', 'unrated'];
const EMPTY_FILTERS = { category: 'all', domain: 'all', priority: 'all', search: '', sort: 'source_order' };

const text = (value: unknown) => typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
const values = (value: unknown) => (Array.isArray(value) ? value : [value]).map(text).filter(Boolean);
const label = (value: string) => value.replace(/_/g, ' ').replace(/^\w/, first => first.toUpperCase());
const domainKey = (row: Finding) => text(row.domain_code) || text(row.domain);
const priorityKey = (row: Finding) => text(row.priority || row.severity).toLowerCase() || 'unrated';
const categoryKey = (row: Finding) => CATEGORY_KEYS[text(row.finding_type)] ?? text(row.category).toLowerCase().replace(/ /g, '_');

function compareFindings(a: Finding, b: Finding, sort: string) {
  if (sort === 'priority') {
    const rank = (row: Finding) => PRIORITIES.indexOf(priorityKey(row));
    return (rank(a) < 0 ? PRIORITIES.length : rank(a)) - (rank(b) < 0 ? PRIORITIES.length : rank(b));
  }
  if (sort === 'risk_score' || sort === 'criticality') {
    const score = (row: Finding) => typeof row[sort] === 'number' ? row[sort] as number : -1;
    return score(b) - score(a);
  }
  return sort === 'category' || sort === 'domain' ? text(a[sort]).localeCompare(text(b[sort])) : 0;
}

export function RiskRegister({ theme, ast }: { theme: ThemeTokens; ast: WidgetAst }) {
  const content = ast.content ?? {};
  const rows: Finding[] = Array.isArray(content.rows) ? content.rows : [];
  const summary = content.summary as Finding | undefined;
  const renderOptions = ast.render_options as { risk_register?: unknown } | undefined;
  const layout = renderOptions?.risk_register as {
    summary?: { category_cards?: CategoryCard[] };
    expanded_details?: { fields?: string[] };
    sorting?: { options?: string[]; default?: string };
  } | undefined;
  const configuredSorts = layout?.sorting?.options?.filter((option): option is SortKey => Object.prototype.hasOwnProperty.call(SORTS, option));
  const sortOptions = configuredSorts?.length ? configuredSorts : Object.keys(SORTS) as SortKey[];
  const defaultFilters = { ...EMPTY_FILTERS, sort: sortOptions.find(option => option === layout?.sorting?.default) ?? sortOptions[0] };
  const [filters, setFilters] = useState(defaultFilters);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const qualification = ast.data_qualification as Finding | undefined;
  const rawDate = text(qualification?.datadate);
  const date = rawDate ? new Date(rawDate) : undefined;
  const reportContext = [text(qualification?.reporting_week) && `Week ${text(qualification?.reporting_week)}`,
    date && !Number.isNaN(date.getTime()) ? riskDateFormat.format(date) : ""].filter(Boolean).join(" · ");
  const categories: CategoryCard[] = layout?.summary?.category_cards ?? [{ key: 'all', label: 'All findings' }];
  const detailFields = (layout?.expanded_details?.fields ?? Object.keys(DETAIL_LABELS)).filter(key => key in DETAIL_LABELS);
  const counts = summary?.category_counts as Record<string, number> | undefined;
  const domains = [...new Map(rows.map(row => [domainKey(row), text(row.domain)])).entries()].filter(([key]) => key);
  const query = filters.search.trim().toLowerCase();
  const findings = rows.map((row, index) => ({ row, id: text(row.item_id || row.activity_id) || String(index) }))
    .filter(({ row }) => (filters.category === 'all' || categoryKey(row) === filters.category)
      && (filters.domain === 'all' || domainKey(row) === filters.domain)
      && (filters.priority === 'all' || priorityKey(row) === filters.priority)
      && (!query || [row.activity_name, row.source_finding_id, row.description, row.full_description, row.domain, row.category, ...values(row.evidence_refs)]
        .some(value => text(value).toLowerCase().includes(query))))
    .sort((a, b) => compareFindings(a.row, b.row, filters.sort));
  const allOpen = findings.length > 0 && findings.every(({ id }) => expanded.has(id));
  const change = (key: keyof typeof EMPTY_FILTERS, value: string) => setFilters(previous => ({ ...previous, [key]: value }));
  const border = theme.colors.subtle_border ?? '#D9D6E8';
  const muted = theme.colors.text_secondary ?? '#666873';
  const categoryColors: Record<string, string> = {
    planned: theme.colors.planned ?? '#5741DF',
    critical: theme.colors.critical ?? '#DB694F',
    warning: theme.colors.warning ?? '#D99A39',
  };
  const controlClass = 'rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm';

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" style={{ color: muted }}>
        {reportContext && <span>{reportContext}</span>}
        {typeof summary?.total_assessed === 'number' && <span>{rows.length} selected of {summary.total_assessed} assessed</span>}
        {text(summary?.assessment_status) && <span>Assessment: {label(text(summary?.assessment_status))}</span>}
        {text(summary?.overall_risk_status) && <span>Overall risk: {label(text(summary?.overall_risk_status))}</span>}
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" role="group" aria-label="Finding category">
        {categories.map(({ key, label: caption, semantic_color_token: token }) => {
          const color = (token && (theme.colors[`semantic_${token}`] ?? theme.colors[token] ?? categoryColors[token])) || categoryColors.planned;
          const selected = filters.category === key;
          const count = key === 'all' ? rows.length : counts?.[key] ?? rows.filter(row => categoryKey(row) === key).length;
          return (
            <button key={key} type="button" aria-pressed={selected}
              className="flex min-w-0 flex-col gap-2 rounded-xl border bg-white px-3 py-2.5 text-left transition-shadow hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{ borderColor: selected ? color : border, outlineColor: color }}
              onClick={() => change('category', key)}>
              <span className="break-words text-sm" style={{ color: muted }}>{caption}</span>
              <strong className="text-2xl font-semibold leading-none tabular-nums" style={{ color }}>{count}</strong>
              <span aria-hidden="true" className="mt-auto h-1 w-full rounded-full" style={{ backgroundColor: color }} />
            </button>
          );
        })}
      </div>
      {domains.length > 0 && <div className="flex flex-wrap items-center gap-2" aria-label="Finding domain">
        <span className="text-xs font-semibold">Domain</span>
        {[['all', 'All domains'], ...domains].map(([key, name]) => (
          <button key={key} type="button" className={controlClass} aria-pressed={filters.domain === key}
            style={{ background: filters.domain === key ? theme.colors.alert_info_bg ?? '#E7E3FA' : undefined }}
            onClick={() => change('domain', key)}>{name || label(key)}</button>
        ))}
      </div>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs">Search findings
          <input type="search" className={controlClass} value={filters.search} onChange={event => change('search', event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs">Priority
          <select className={controlClass} value={filters.priority} onChange={event => change('priority', event.target.value)}>
            <option value="all">All priorities</option>
            {PRIORITIES.map(priority => <option key={priority} value={priority}>{label(priority)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">Sort by
          <select className={controlClass} value={filters.sort} onChange={event => change('sort', event.target.value)}>
            {sortOptions.map(key => <option key={key} value={key}>{SORTS[key]}</option>)}
          </select>
        </label>
        <button type="button" className={controlClass} onClick={() => setFilters(defaultFilters)}>Clear filters</button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs" role="status" style={{ color: muted }}>{findings.length} of {rows.length} findings shown</p>
        <button type="button" className={controlClass} disabled={!findings.length} onClick={() => setExpanded(previous => {
          const next = new Set(previous);
          for (const { id } of findings) {
            if (allOpen) next.delete(id);
            else next.add(id);
          }
          return next;
        })}>{allOpen ? 'Collapse all' : 'Expand all'}</button>
      </div>
      {findings.map(({ row, id }) => {
        const priority = priorityKey(row);
        const criticality = typeof row.criticality === 'number' ? row.criticality : null;
        const stripe = criticality == null ? border : criticality >= 4 ? theme.colors.critical ?? '#DB694F'
          : criticality >= 2 ? theme.colors.warning ?? '#D99A39' : theme.colors.on_track ?? '#359D78';
        const description = text(row.full_description) || text(row.description);
        const details = detailFields.map(key => ({ key, items: values(key === "full_description" ? description : row[key]) })).filter(detail => detail.items.length);
        const open = expanded.has(id);
        return (
          <article key={id} className="min-w-0 space-y-2.5 rounded-xl border bg-white p-3.5" style={{ borderColor: border, borderLeft: `3px solid ${stripe}` }}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs" style={{ color: muted }}>{[row.domain, row.category ?? row.exception_type].map(text).filter(Boolean).join(' · ')}</p>
                <h3 className="break-words text-sm font-semibold">{text(row.activity_name)}</h3>
                {text(row.source_finding_id) && <p className="break-all text-xs" style={{ color: muted }}>{text(row.source_finding_id)}</p>}
              </div>
              <StatusBadge theme={theme} status={priority === 'high' ? 'warning' : priority} label={text(row.priority_label) || label(priority)} />
            </div>
            {description && <p className="line-clamp-3 whitespace-pre-line break-words text-sm" style={{ color: muted }}>{formatReportNarrative(description)}</p>}
            <dl className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-neutral-50 px-3 py-2 text-xs">
              <div><dt className="inline font-semibold">Criticality </dt><dd className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="inline-flex gap-0.5">
                  {[1, 2, 3, 4, 5].map(level => <span key={level} className="h-2 w-2 rounded-sm" style={{ background: level <= (criticality ?? 0) ? stripe : border }} />)}
                </span>
                {criticality == null ? 'Unassessed' : `${criticality}/5${row.criticality_label ? ` · ${text(row.criticality_label)}` : ''}`}
              </dd></div>
              <div><dt className="inline font-semibold">Urgency </dt><dd className="inline">{text(row.urgency_label) || label(text(row.urgency)) || 'Not assessed'}</dd></div>
              <div><dt className="inline font-semibold">Risk score </dt><dd className="inline">{row.risk_scoring_applicable === false ? 'N/A' : typeof row.risk_score === 'number' ? `${row.risk_score}/25` : 'Unassessed'}</dd></div>
            </dl>
            {details.length > 0 && <>
              <button type="button" className="text-sm font-semibold underline" aria-expanded={open}
                onClick={() => setExpanded(previous => {
                  const next = new Set(previous);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })}>{open ? 'Hide details' : 'View details'}</button>
              {open && <dl className="grid gap-3 border-t pt-3 text-sm sm:grid-cols-2" style={{ borderColor: border }}>
                {details.map(({ key, items }) => <div key={key} className="min-w-0 [overflow-wrap:anywhere]">
                  <dt className="font-semibold">{DETAIL_LABELS[key]}</dt>
                  <dd className="whitespace-pre-line" style={{ color: muted }}>{items.length === 1 ? formatReportNarrative(items[0]) :
                    <ul className="list-disc pl-4">{items.map((item, index) => <li key={index}>{formatReportNarrative(item)}</li>)}</ul>}</dd>
                </div>)}
              </dl>}
            </>}
          </article>
        );
      })}
      {!findings.length && <p className="py-3 text-sm" style={{ color: muted }}>{rows.length ? 'No findings match these filters.' : 'No findings recorded for this reporting update.'}</p>}
    </div>
  );
}
