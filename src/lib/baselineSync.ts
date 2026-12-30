const BASELINE_WEBHOOK_URL = 'https://pmc2p2c.app.n8n.cloud/webhook/01dfd3ab-120a-4d59-8321-9defe90104d5'

export async function runBaselineSync(options: {
  schema: string
  projectId: string
  firstWeek: number
  lastWeek: number
  baselineStep: (pipelineRunId: string, action: 'claim' | 'accept') => Promise<string>
  fetchRequest?: typeof fetch
}): Promise<'accepted' | 'skipped'> {
  const { schema, projectId, firstWeek, lastWeek, baselineStep, fetchRequest = fetch } = options
  if (!schema || schema === 'public' || !projectId) throw new Error('Select a project before running webhook 149G.')

  if (!Number.isSafeInteger(firstWeek) || !Number.isSafeInteger(lastWeek) || firstWeek < 1 || lastWeek < firstWeek) {
    throw new Error('Enter a valid baseline week range. The last week must be on or after the first week.')
  }

  const pipelineRunId = crypto.randomUUID()
  const claim = await baselineStep(pipelineRunId, 'claim')
  if (claim === 'skipped') return 'skipped'
  if (claim !== 'dispatch') throw new Error('Unexpected baseline claim response.')

  const response = await fetchRequest(BASELINE_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flow_parameters: { schema, project_id: projectId, pipeline_run_id: pipelineRunId, firstWeek, lastWeek } }),
  })
  if (response.status !== 200 && response.status !== 202) {
    throw new Error(`Webhook 149G returned HTTP ${response.status}. Check its n8n execution before retrying.`)
  }
  if (await baselineStep(pipelineRunId, 'accept') !== 'accepted') throw new Error('Could not record 149G acceptance.')
  return 'accepted'
}
