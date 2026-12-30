import { expect, test } from '@playwright/test'
import { runBaselineSync } from '../src/lib/baselineSync'

function fixture(claim = 'dispatch', httpStatus = 202, firstWeek = 196, lastWeek = 250) {
  const actions: { run: string; action: string }[] = []
  const requests: { url: string; body: unknown }[] = []
  const run = () => runBaselineSync({
    schema: 'darglobal', projectId: 'PRJ-DRG-05', firstWeek, lastWeek,
    baselineStep: async (run, action) => {
      actions.push({ run, action })
      return action === 'claim' ? claim : 'accepted'
    },
    fetchRequest: async (url, init) => {
      requests.push({ url: String(url), body: JSON.parse(String(init?.body)) })
      return new Response(null, { status: httpStatus })
    },
  })
  return { actions, requests, run }
}

test('manual baseline sync claims and records the same run independently of a weekly report', async () => {
  const { actions, requests, run } = fixture()
  await expect(run()).resolves.toBe('accepted')
  expect(actions).toEqual([
    { run: expect.any(String), action: 'claim' },
    { run: actions[0].run, action: 'accept' },
  ])
  expect(requests).toEqual([{
    url: 'https://pmc2p2c.app.n8n.cloud/webhook/01dfd3ab-120a-4d59-8321-9defe90104d5',
    body: { flow_parameters: { schema: 'darglobal', project_id: 'PRJ-DRG-05', pipeline_run_id: actions[0].run, firstWeek: 196, lastWeek: 250 } },
  }])
})

test('an accepted baseline skips dispatch and HTTP failure leaves the claim unaccepted', async () => {
  const skipped = fixture('skipped')
  await expect(skipped.run()).resolves.toBe('skipped')
  expect(skipped.requests).toHaveLength(0)

  const failed = fixture('dispatch', 500)
  await expect(failed.run()).rejects.toThrow('returned HTTP 500')
  expect(failed.actions.map(({ action }) => action)).toEqual(['claim'])
})


test('an invalid baseline range does not claim or dispatch a run', async () => {
  for (const [first, last] of [[250, 196], [0, 250], [196.5, 250]]) {
    const { run, actions, requests } = fixture('dispatch', 202, first, last)
    await expect(run()).rejects.toThrow('Enter a valid baseline week range')
    expect(actions).toHaveLength(0)
    expect(requests).toHaveLength(0)
  }
})
