import { expect, mock, test } from 'claude-code/testing'

import { shellWrite } from './shell'

const ORG = 'https://dev.azure.com/bigchange'

test('az commands that read Azure DevOps run; the ones that change it are writes', async () => {
  expect(shellWrite('az boards work-item show --id 361453')).toBeUndefined()
  expect(shellWrite('az repos pr list --status active -o table')).toBeUndefined()
  expect(shellWrite('az pipelines runs show --id 48213 --query status -o tsv')).toBeUndefined()
  expect(shellWrite('az boards query --wiql "SELECT [System.Id] FROM WorkItems"')).toBeUndefined()
  expect(shellWrite('az repos --help')).toBeUndefined()
  expect(shellWrite('az account show')).toBeUndefined()

  expect(shellWrite('az repos pr create --draft --title "feat: #1 x"')).toBe('ado')
  expect(shellWrite('az repos pr update --id 9142 --draft false')).toBe('ado')
  expect(shellWrite('az repos pr set-vote --id 9142 --vote approve')).toBe('ado')
  expect(shellWrite('az boards work-item update --id 361453 --state Closed')).toBe('ado')
  expect(shellWrite('az pipelines run --name job-finance-ci')).toBe('ado')
  expect(shellWrite('az pipelines runs tag add --run-id 1 --tags x')).toBe('ado')
})

test('az devops invoke and az rest are writes only with a changing method', async () => {
  expect(shellWrite(`az devops invoke --org ${ORG} --area build --resource timeline --route-parameters buildId=1`)).toBeUndefined()
  expect(shellWrite(`az devops invoke --org ${ORG} --area git --resource pullRequestThreads --http-method GET`)).toBeUndefined()
  expect(shellWrite(`az devops invoke --org ${ORG} --area testplan --resource suites --http-method POST --in-file f.json`)).toBe('ado')
  expect(shellWrite(`az devops invoke --org ${ORG} --area git --resource pullRequestThreads \\\n  --http-method=PATCH --in-file f.json`)).toBe('ado')

  expect(shellWrite(`az rest --url ${ORG}/_apis/projects`)).toBeUndefined()
  expect(shellWrite(`az rest --method patch --url ${ORG}/_apis/wit/workitems/1 --body @f.json`)).toBe('ado')
  expect(shellWrite('az rest --method post --url https://management.azure.com/subscriptions/x')).toBeUndefined()
})

test('an az write is found behind a prefix, a pipe, a chain or a subshell', async () => {
  expect(shellWrite('AZURE_DEVOPS_EXT_PAT=x az repos pr create --draft')).toBe('ado')
  expect(shellWrite('git push -u origin HEAD && az repos pr create --draft')).toBe('ado')
  expect(shellWrite('ID=$(az repos pr create --draft --query pullRequestId -o tsv)')).toBe('ado')
  expect(shellWrite('echo "{}" | az boards work-item create --type Bug --title x')).toBe('ado')
  expect(shellWrite('grep -rn "az repos pr create" skills')).toBeUndefined()
  expect(shellWrite('echo az repos pr create')).toBeUndefined()
})

test('curl and its kin are writes to Azure DevOps or Slack only with a body or a changing method', async () => {
  expect(shellWrite(`curl -s -H "Authorization: Bearer $TOKEN" "${ORG}/BigChange/_apis/testplan/Plans/1/Suites/2/TestPoint?api-version=7.1"`)).toBeUndefined()
  expect(shellWrite(`curl -sf ${ORG}/_apis/projects`)).toBeUndefined()
  expect(shellWrite(`curl -s -X PATCH -H "Content-Type: application/json" -d @r.json "${ORG}/BigChange/_apis/test/Runs/1/results"`)).toBe('ado')
  expect(shellWrite(`curl -s --json '{"a":1}' ${ORG}/_apis/wit/workitems/1`)).toBe('ado')
  expect(shellWrite(`curl -XDELETE https://bigchange.visualstudio.com/_apis/git/repositories/x/refs`)).toBe('ado')
  expect(shellWrite(`URL="${ORG}/_apis/wit/workitems/1"; curl -X POST "$URL" -d '{}'`)).toBe('ado')
  expect(shellWrite(`Invoke-RestMethod -Uri ${ORG}/_apis/wit/workitems/1 -Method Patch -Body $b`)).toBe('ado')
  expect(shellWrite(`wget --post-data '{}' ${ORG}/_apis/x`)).toBe('ado')

  expect(shellWrite('curl -s -X POST https://slack.com/api/chat.postMessage -H "Authorization: Bearer $SLACK" -d @m.json')).toBe('slack')
  expect(shellWrite('curl -X POST -d "{}" https://hooks.slack.com/services/T/B/x')).toBe('slack')
  expect(shellWrite('curl -s "https://slack.com/api/conversations.history?channel=C1"')).toBeUndefined()
})

test('a write to another host in the same command is not taken for one to Azure DevOps', async () => {
  expect(shellWrite('curl -s -X POST http://localhost:3847/shutdown')).toBeUndefined()
  expect(shellWrite(`curl -s ${ORG}/_apis/projects && curl -s -X POST http://localhost:3847/shutdown`)).toBeUndefined()
  expect(shellWrite('curl -X POST -d "{}" https://api.github.com/repos/o/r/issues')).toBeUndefined()
  expect(shellWrite('')).toBeUndefined()
})

test('the guard asks about shell writes whatever the permission rules allow, and keeps a deny', async ($, on) => {
  mock.store(on)
  let inner: 'allow' | 'deny' = 'allow'
  on('tool.check', () => ({ decision: inner }))
  const bash = (command: string, agentId?: string) => $.tool.check({ tool: 'Bash', input: { command }, agentId }).then(r => r.decision)

  expect(await bash('az repos pr list')).toBe('allow')
  expect(await bash('az repos pr create --draft')).toBe('ask')
  expect(await bash('az boards work-item update --id 1 --state Closed', 'agent-1')).toBe('ask')
  expect(await bash('curl -X POST -d @m.json https://slack.com/api/chat.postMessage')).toBe('ask')

  inner = 'deny'
  expect(await bash('az repos pr create --draft')).toBe('deny')
})
