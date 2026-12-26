export const REPORT_PHASE_NAMES: Record<string, string> = {
  GN: 'General', EN: 'Engineering', CN: 'Construction', HO: 'Handover',
  AUH: 'Authorities', FTC: 'Testing & Commissioning', ML: 'Milestones',
}

export function orderReportPhases<T extends Record<string, unknown>>(rows: readonly T[]) {
  const phaseOrder = Object.keys(REPORT_PHASE_NAMES)
  const phaseCodes: Record<string, string> = {
    GENERAL: 'GN', ENGINEERING: 'EN', CONSTRUCTION: 'CN', HANDOVER: 'HO',
    AUTHORITIES: 'AUH', 'AUTHORITY APPROVALS': 'AUH', 'TESTING & COMMISSIONING': 'FTC', 'TESTING AND COMMISSIONING': 'FTC', MILESTONES: 'ML',
  }
  const phaseRank = (row: Record<string, unknown>) => {
    const phase = String(row.phase_code ?? row.phase ?? row.phase_name ?? row.phase_label ?? '').trim().toUpperCase()
    const rank = phaseOrder.indexOf(phaseCodes[phase] ?? phase)
    return rank < 0 ? phaseOrder.length : rank
  }
  return [...rows].sort((a, b) => phaseRank(a) - phaseRank(b))
}
