// Widgets on the Online Weekly Dashboard whose content is AI-generated. Each
// shows the AI star in its top-right corner.
export const AI_GENERATED_DASHBOARD_WIDGETS: ReadonlySet<string> = new Set([
  'WGT-007', 'WGT-017', 'WGT-018', 'WGT-021', 'WGT-028', 'WGT-044',
])

export const isAiGeneratedDashboardWidget = (widgetId: string | null | undefined) =>
  widgetId != null && AI_GENERATED_DASHBOARD_WIDGETS.has(widgetId)

// Small AI star marking AI-generated content. It prints along with the page.
export function AiStarBadge({ size = 14, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}ai-star-badge.svg`}
      alt="AI-generated"
      title="AI-generated content"
      width={size}
      height={size}
      className={`ai-star-badge inline-block shrink-0 select-none ${className}`}
      style={{ width: size, height: size }}
      draggable={false}
    />
  )
}
