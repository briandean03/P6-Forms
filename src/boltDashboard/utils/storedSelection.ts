import { createContext, useContext } from 'react';
export const DashboardStorageContext = createContext('bolt-dashboard');
export const useDashboardStorage = () => useContext(DashboardStorageContext);
export function readStoredStrings(key: string): string[] | null {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(parsed)) return null;
    const strings = parsed.filter((s): s is string => typeof s === "string");
    return strings;
  } catch {
    return null;
  }
}

export function writeStoredStrings(key: string, values: string[] | null): void {
  try {
    if (values !== null) localStorage.setItem(key, JSON.stringify(values));
    else localStorage.removeItem(key);
  } catch {
    // Storage may be unavailable (private mode); selection just won't persist.
  }
}

export const dashboardStorageKey = (schema: string, project: string) => `bolt-dashboard:${schema}:${project}`;

export const kpiNameOf = (row: Record<string, unknown>): string =>
  String(row.kpi_key ?? row.kpi_name ?? row.kpi_label ?? row.kpi ?? row.label ?? row.key ?? "");

export const tradeCodeOf = (row: Record<string, unknown>): string =>
  String(row.trade_code ?? row.row_id ?? "");

export const defaultTradeCodes = ["ST", "MS", "PS", "PL", "TL", "FC", "CW", "WD", "HV", "EL"];
