// The landscape mockup uses a summary band followed by two rows of detail.
export const a3MockupSlots = [
  { ids: ['WGT-002', 'WGT-003'], title: 'Overall Progress & Schedule', column: 1, span: 8, row: 1 },
  { ids: ['WGT-005', 'WGT-042', 'WGT-051'], title: 'Engineering, Payments & Handover', column: 9, span: 4, row: 1 },
  { ids: ['WGT-006', 'WGT-043'], title: 'Quality & Variations', column: 13, span: 4, row: 1 },
  { ids: ['WGT-031', 'WGT-046'], title: 'Manpower & Safety', column: 17, span: 4, row: 1 },
  { ids: ['WGT-017'], title: 'Critical Activities', column: 21, span: 4, row: 1 },
  { ids: ['WGT-014'], title: 'Progress by Trade', column: 1, span: 5, row: 2 },
  { ids: ['WGT-013', 'WGT-009'], title: 'Progress by Phase & Week', column: 6, span: 4, row: 2 },
  { ids: ['WGT-025'], title: 'Engineering Submissions by Transmittal Type', column: 10, span: 7, row: 2 },
  { ids: ['WGT-032'], fallbackId: 'WGT-033', title: 'Manpower — Major Trades', column: 17, span: 8, row: 2 },
  { ids: ['WGT-039', 'WGT-040'], sideBySide: true, title: 'Planned vs Actual KPI Quantity', column: 1, span: 9, row: 3 },
  { ids: ['WGT-021'], title: 'Key Risks & Areas of Concern', column: 10, span: 7, row: 3 },
  { ids: ['WGT-044'], title: 'Progress Photographs', column: 17, span: 8, row: 3 },
] as const

export function isAiGeneratedWidget(ast: Record<string, unknown>, content: Record<string, unknown>): boolean {
  const sources = [ast, content, ast.metadata, content.metadata]
    .filter((source): source is Record<string, unknown> => typeof source === 'object' && source !== null)
  return sources.some(source => source?.ai_generated === true || source?.generated_by_ai === true
    || source?.generation_source === 'ai')
}

export function reportPhotoCaption(photo: Record<string, unknown>): string {
  return [photo.caption_or_description, photo.caption, photo.description]
    .find((value): value is string => typeof value === 'string' && value.trim().length > 0)?.trim() ?? 'Caption unavailable'
}
