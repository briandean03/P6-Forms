import { isDashboardWidgetVisible } from '@/lib/dashboardVisibility';
export interface DesignTokenColor {
  hex: string;
  usage?: string;
  meaning?: string;
  color_token?: string;
}

export interface DesignSpecification {
  radii: Record<string, number>;
  shadows: Record<string, string>;
  spacing: Record<string, number>;
  navigation: Record<string, unknown>;
  typography: Record<string, Record<string, unknown>>;
  chart_styles: Record<string, unknown>;
  color_tokens: Record<string, DesignTokenColor>;
  semantic_colors: Record<string, DesignTokenColor>;
  table_styles: Record<string, unknown>;
  print_specification: Record<string, unknown>;
  responsive_breakpoints: Record<string, Record<string, unknown>>;
  design_name: string;
  design_version: string;
}

export interface ApprovedDesign {
  id: number;
  design_id: string;
  design_name: string;
  design_version: string;
  design_specification: DesignSpecification;
}

export interface StructureWidgetPlacement {
  widget_id: string;
  widget_type: string;
  title: string;
  display_order: number;
  page_id: string;
  semantic_role: string;
  grid: { row_span: number; column_span: number; preferred_width?: string };
  priority?: string;
  interaction?: { type: string; controls?: string[] };
  planning_notes?: string[];
  visibility_condition?: string;
  expected_data_structure?: string;
}

export interface StructurePage {
  page_order?: number;
  page_id: string;
  title: string;
  layout?: Record<string, unknown>;
  widgets: StructureWidgetPlacement[];
}

export interface StructurePlan {
  pages: StructurePage[];
  [key: string]: unknown;
}

export interface ApprovedStructure {
  is_approved?: boolean;
  created_at?: string;
  id: number;
  structure_id: string;
  report_id: string;
  project_id: string;
  week_num: number;
  data_date: string;
  dashboard_title: string;
  structure_version: string;
  design_id: string;
  structure_plan: StructurePlan;
  a3_layout?: unknown;
}

export interface WidgetRow {
  id: number;
  widget_record_id: string;
  structure_id: string;
  report_id: string;
  project_id: string;
  page_id: string;
  page_key: string;
  widget_id: string;
  widget_order: number;
  widget_title: string;
  widget_type: string;
  semantic_role: string;
  widget_ast: WidgetAst;
  data_status: string;
  widget_metadata?: Record<string, unknown>;
  source_packages?: unknown[];
}

export interface WidgetAst {
  type: string;
  title: string;
  content: Record<string, unknown>;
  page_id?: string;
  widget_id?: string;
  data_status?: string;
  [key: string]: unknown;
}

import { schemaClient } from '@/lib/supabase';
import { isProgressVariance, varianceTradeCodes } from '../utils/progressVariance';

function decode<T>(raw: unknown, fallback: T): T {
  try {
    let value = raw;
    for (let i = 0; i < 2 && typeof value === 'string'; i++) value = JSON.parse(value);
    return value && typeof value === 'object' ? value as T : fallback;
  } catch { return fallback; }
}

export type ActivityDetails = { dgt_activityid: string; dgt_floorlevel: string | null; dgt_area_type: string | null };

function activityRows(widget: WidgetRow): Record<string, unknown>[] {
  const { rows } = widget.widget_ast.content ?? {};
  return (widget.widget_id === 'WGT-018' || widget.widget_id === 'WGT-020') && !isProgressVariance(widget) && Array.isArray(rows) ? rows : [];
}

function activityIds(widgetId: string, row: Record<string, unknown>): string[] {
  const directId = row.activity_id ?? row.dgt_activityid ?? row.milestone_id;
  const levels = row.progress_by_level as Record<string, { source_activity_ids?: unknown }> | undefined;
  const floorIds = widgetId === 'WGT-020' ? Object.values(levels ?? {}).flatMap(cell =>
    Array.isArray(cell?.source_activity_ids) ? cell.source_activity_ids : []) : [];
  const ids = floorIds.length ? floorIds : Array.isArray(row.source_activity_ids) ? row.source_activity_ids : [directId];
  return ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
}

export function applyActivityDetails(widget: WidgetRow, details: ReadonlyMap<string, ActivityDetails>): WidgetRow {
  const rows = activityRows(widget);
  if (!rows.length) return widget;
  return { ...widget, widget_ast: { ...widget.widget_ast, content: {
    ...widget.widget_ast.content,
    rows: rows.map(row => {
      const activities = activityIds(widget.widget_id, row).flatMap(id => {
        const activity = details.get(id);
        return activity ? [activity] : [];
      });
      const areaTypes = [...new Set(activities.map(activity => activity.dgt_area_type?.trim()).filter(Boolean))];
      return {
        ...row,
        ...(widget.widget_id === 'WGT-018' ? { level: activities[0]?.dgt_floorlevel } : {}),
        area_type: areaTypes.join(', '),
      };
    }),
  } } };
}

export function createDashboardSource(schema: string, project: string) {
  // Dashboard tables are not included in the existing generated Database type.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = schemaClient(schema) as any;
  async function checked<T>(table: string, query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
    const { data, error } = await query;
    if (error) throw new Error(`${schema}.${table}: ${error.message}`);
    return data;
  }
  return {
    async listStructures(): Promise<ApprovedStructure[]> {
      if (!project) return [];
      const rows = await checked<ApprovedStructure[]>('dbp6_0008_dashboard_structures', db.from('dbp6_0008_dashboard_structures')
        .select('structure_id,report_id,project_id,week_num,data_date,dashboard_title,structure_version,design_id,is_approved,created_at')
        .eq('project_id', project).order('data_date', { ascending: false }));
      // Regenerating a layout can leave multiple structures for the same report.
      // Prefer the newest approved layout; keep one week-selector entry per report.
      const ordered = [...(rows ?? [])].sort((a, b) =>
        b.data_date.localeCompare(a.data_date) ||
        Number(b.is_approved === true) - Number(a.is_approved === true) ||
        (b.created_at ?? '').localeCompare(a.created_at ?? '') ||
        b.structure_id.localeCompare(a.structure_id));
      const reports = new Set<string>();
      return ordered.filter(row => {
        const key = row.report_id || row.structure_id;
        if (reports.has(key)) return false;
        reports.add(key);
        return true;
      });
    },
    async load(selected: Pick<ApprovedStructure, 'structure_id' | 'report_id'>, signal: AbortSignal) {
      const table = 'dbp6_0008_dashboard_structures';
      const widgetTable = 'dbp6_0008_dashboard_widgets';
      const designTable = 'dbp6_0008_dashboard_designs';
      const structureAndDesign = checked<ApprovedStructure | null>(
        table, db.from(table).select('*').eq('project_id', project)
          .eq('structure_id', selected.structure_id).eq('report_id', selected.report_id).abortSignal(signal).maybeSingle(),
      ).then(async raw => {
        if (!raw) throw new Error('The selected dashboard structure is no longer available.');
        const layout = decode<{ dashboard_context?: { design_id?: string } }>(raw.a3_layout, {});
        const designId = raw.design_id || layout.dashboard_context?.design_id;
        let designQuery = db.from(designTable).select('*');
        designQuery = designId ? designQuery.eq('design_id', designId) : designQuery.eq('is_approved', true).eq('is_default', true);
        const design = await checked<ApprovedDesign | null>(designTable, designQuery.abortSignal(signal).maybeSingle());
        if (!design) throw new Error(designId ? `Linked dashboard design ${designId} was not found.` : 'No approved default dashboard design is available.');
        return { raw, design };
      });
      const [{ raw, design }, rows] = await Promise.all([
        structureAndDesign,
        checked<WidgetRow[]>(widgetTable, db.from(widgetTable).select('*').eq('project_id', project)
          .eq('report_id', selected.report_id).order('widget_order').abortSignal(signal)),
      ]);
      const structure = { ...raw, structure_plan: decode<StructurePlan>(raw.structure_plan, { pages: [] }) };
      if (!Array.isArray(structure.structure_plan.pages)) structure.structure_plan.pages = [];
      structure.structure_plan.pages = structure.structure_plan.pages.map(page => ({ ...page, widgets: (page.widgets ?? []).filter(widget => isDashboardWidgetVisible(widget.widget_id)) })).filter(page => page.widgets.length > 0);
      // Widget records can outlast a regenerated structure. Use the selected layout's placement.
      const placementPages = new Map(structure.structure_plan.pages.flatMap(page =>
        page.widgets.map(widget => [widget.widget_id, page.page_id] as const)));
      const widgets = (rows ?? []).filter(row => isDashboardWidgetVisible(row.widget_id)).map(row => ({
        ...row,
        page_id: placementPages.get(row.widget_id) ?? row.page_id,
        widget_ast: decode<WidgetAst>(row.widget_ast, { type: row.widget_type, title: row.widget_title, content: {} }),
      }));
      const spec = decode<Partial<DesignSpecification>>(design.design_specification, {});
      const normalizedDesign = { ...design, design_specification: {
        radii: {}, shadows: {}, spacing: {}, navigation: {}, typography: {}, chart_styles: {}, color_tokens: {}, semantic_colors: {}, table_styles: {}, print_specification: {}, responsive_breakpoints: {}, design_name: design.design_name, design_version: design.design_version, ...spec,
      } as DesignSpecification };
      structure.structure_plan.pages.sort((a, b) => (a.page_order ?? 0) - (b.page_order ?? 0));
      const orphaned = widgets.filter(widget => !structure.structure_plan.pages.some(page => page.page_id === widget.page_id)).map(widget => widget.widget_id);
      const ids = widgets.map(widget => widget.widget_id);
      const expected = structure.structure_plan.pages.flatMap(page => (page.widgets ?? []).map(widget => widget.widget_id));
      const missing = expected.filter(id => !ids.includes(id));
      const duplicate = ids.filter((id, index) => ids.indexOf(id) !== index);
      const warning = [orphaned.length ? `Widgets without a matching section: ${orphaned.join(', ')}` : '', !structure.structure_plan.pages.length ? 'No dashboard sections are defined.' : '', !widgets.length ? 'No widgets are available for this update.' : '', missing.length ? `Missing widgets: ${missing.join(', ')}` : '', duplicate.length ? `Duplicate widgets: ${[...new Set(duplicate)].join(', ')}` : ''].filter(Boolean).join(' ');
      return { structure, design: normalizedDesign, widgets, warning };
    },
    async loadVarianceTradeNames(widgets: WidgetRow[], signal: AbortSignal) {
      const codes = varianceTradeCodes(widgets);
      const names = new Map<string, string>();
      if (!codes.length) return names;

      const table = 'dbp6_0015_trades';
      if (schema !== 'public') {
        const { data } = await db.from(table).select('trade_code,trade_name').in('trade_code', codes)
          .abortSignal(signal);
        for (const row of (data ?? []) as Array<{ trade_code: string | null; trade_name: string | null }>) {
          const code = row.trade_code?.trim().toUpperCase();
          const name = row.trade_name?.trim();
          if (code && name && code !== name.toUpperCase()) names.set(code, name);
        }
      }
      const missing = codes.filter(code => !names.has(code));
      if (missing.length && !signal.aborted) {
        const { data } = await schemaClient('public').from(table).select('dgt_tradecode,dgt_tradename')
          .in('dgt_tradecode', missing).abortSignal(signal)
          .returns<Array<{ dgt_tradecode: string | null; dgt_tradename: string | null }>>();
        for (const row of data ?? []) {
          const code = row.dgt_tradecode?.trim().toUpperCase();
          const name = row.dgt_tradename?.trim();
          if (code && name && code !== name.toUpperCase()) names.set(code, name);
        }
      }
      return names;
    },
    async loadActivityDetails(widgets: WidgetRow[], signal: AbortSignal) {
      const ids = [...new Set(widgets.flatMap(widget => activityRows(widget)
        .flatMap(row => activityIds(widget.widget_id, row))))];
      const details = new Map<string, ActivityDetails>();
      let warning = '';
      const table = 'dbp6_0001_activitybasedata';
      const batchSize = 100;
      const concurrency = 4;
      for (let offset = 0; offset < ids.length && !signal.aborted; offset += batchSize * concurrency) {
        const group = ids.slice(offset, offset + batchSize * concurrency);
        const batches = Array.from({ length: Math.ceil(group.length / batchSize) }, (_, index) =>
          group.slice(index * batchSize, (index + 1) * batchSize));
        const results = await Promise.allSettled(batches.map(batch =>
          checked<ActivityDetails[]>(table, db.from(table).select('dgt_activityid,dgt_floorlevel,dgt_area_type')
            .eq('dgt_projectid', project).in('dgt_activityid', batch).abortSignal(signal))));
        for (const result of results) {
          if (result.status === 'fulfilled') {
            for (const activity of result.value ?? []) details.set(activity.dgt_activityid, activity);
          } else {
            warning = 'Some activity levels and area types could not be loaded.';
          }
        }
      }
      return { details, warning };
    },
  };
}
