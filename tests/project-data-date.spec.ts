import { expect, test } from '@playwright/test'

test.use({ locale: 'en-GB', timezoneId: 'America/Los_Angeles' })

for (const storedDate of ['2026-10-18', '2026-10-18T23:00:00+00:00']) {
  test(`Project Data keeps the stored calendar day for ${storedDate}`, async ({ page }) => {
    const project = {
      dgt_dbp6bd00projectdataid: 'project-date',
      dgt_projectid: 'P2',
      dgt_projectname: 'Date Test',
      dgt_datadate: storedDate,
    }
    const updates: unknown[] = []
    await page.route('https://sample.supabase.co/**', async route => {
      const request = route.request()
      const table = new URL(request.url()).pathname.split('/').pop()
      if (table === 'dbp6_0000_projectdata') {
        if (request.method() === 'PATCH') {
          updates.push(request.postDataJSON())
          await route.fulfill({ status: 204 })
        } else {
          await route.fulfill({ json: request.headers().accept?.includes('object') ? project : [project] })
        }
        return
      }
      await route.fulfill({ json: table === 'p6_project_mapping' ? { schema_name: 'test_schema' } : [] })
    })
    await page.goto('/?view=app&project=project-date&schema=test_schema&tab=projectdata')
    const date = page.getByTitle('Click to select data date')
    await expect(date).toHaveText('18/10/2026')
    await date.click()
    const editor = page.locator('input[type="date"]:focus')
    await expect(editor).toHaveValue('2026-10-18')
    await editor.fill('2026-10-25')
    await editor.press('Enter')
    await expect(date).toHaveText('25/10/2026')
    expect(updates).toEqual([{ dgt_datadate: '2026-10-25T23:00:00.000Z' }])
  })
}
