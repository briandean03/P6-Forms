import Dashboard from '@/boltDashboard/components/Dashboard'
import type { A3ProjectInfo } from '@/forms/ReportDashboardForm'
import { DashboardStorageContext, dashboardStorageKey } from '@/boltDashboard/utils/storedSelection'
import '@/boltDashboard/dashboard.css'

export function BoltWeeklyDashboardForm({ projectTextId, schemaName, project }: { projectTextId: string; schemaName: string; project: A3ProjectInfo }) {
  if (!projectTextId) return <p className="p-4 text-gray-600">Select a project to view the Bolt weekly dashboard.</p>
  return <DashboardStorageContext.Provider value={dashboardStorageKey(schemaName, projectTextId)}>
    <Dashboard key={`${schemaName}:${projectTextId}`} projectTextId={projectTextId} schemaName={schemaName} project={project} />
  </DashboardStorageContext.Provider>
}
