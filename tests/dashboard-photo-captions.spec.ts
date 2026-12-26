import { test, expect } from '@playwright/test'

const project = { dgt_dbp6bd00projectdataid: 'photo-project', dgt_projectid: 'P2', dgt_projectname: 'Caption Test' }
const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs='
const stored = 'https://sample.supabase.co/storage/v1/object/public/photos/one.png'

test('online dashboard shows photo captions from the upload form', async ({ page }) => {
  await page.route('https://sample.supabase.co/**', async route => {
    const request = route.request(), url = new URL(request.url()), table = url.pathname.split('/').pop()!
    let data: unknown = []
    if (url.pathname.includes('/storage/')) return route.fulfill({ contentType: 'image/gif', body: Buffer.from(image.split(',')[1], 'base64') })
    if (table === 'dbp6_0000_projectdata') data = request.headers().accept?.includes('object') ? project : [project]
    if (table === 'p6_project_mapping') data = { schema_name: 'test_schema' }
    const structure = { is_approved: true, created_at: '2026-11-27T04:00:00Z', id: 1, structure_id: 's1', report_id: 'r1', project_id: 'P2', week_num: 7, data_date: '2026-10-12', dashboard_title: 'Week 7', structure_version: '1', design_id: 'd1',
      structure_plan: JSON.stringify({ pages: [{ page_id: 'photos', title: 'Photos', widgets: [{ widget_id: 'WGT-044', display_order: 0, grid: { column_span: 12 } }] }] }) }
    if (table === 'dbp6_0008_dashboard_structures') data = [structure]
    if (table === 'dbp6_0008_dashboard_designs') data = [{ id: 1, design_id: 'd1', design_name: 't', design_version: '1', design_specification: '{}' }]
    if (table === 'dbp6_0008_dashboard_widgets') data = [{ id: 1, widget_record_id: 'w1', report_id: 'r1', structure_id: 's1', project_id: 'P2', week_num: 7, data_date: '2026-10-12', widget_id: 'WGT-044', widget_title: 'Progress Photographs', widget_type: 'photo_gallery',
      widget_ast: JSON.stringify({ content: { photos: [
        { photo_url: `${stored}?token=signed`, photo_date: '2026-10-10', caption_or_description: 'Old report copy' },
        { photo_url: image, photo_date: '2026-10-11', caption_or_description: 'Report-only caption' },
        { photo_url: image, photo_date: '2026-10-11' },
      ] } }) }]
    if (table === 'p6forms_photoupload') data = [{ imageurl: stored, description: 'Level 14 slab pour' }]
    await route.fulfill({ json: data })
  })
  await page.goto(`/?view=app&project=photo-project&schema=test_schema&tab=online_weekly_dashboard`)
  await expect(page.getByText('Level 14 slab pour')).toBeVisible()
  await expect(page.getByText('Report-only caption')).toBeVisible()
  await expect(page.getByText('Old report copy')).toHaveCount(0)
  await expect(page.getByText('Caption unavailable')).toHaveCount(0)
  const star = page.locator('.ai-star-badge').first()
  await expect(star).toHaveCSS('width', '28px')
  await page.screenshot({ path: process.env.SHOT ?? 'test-results/captions.png' })
})
