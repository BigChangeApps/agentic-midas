import { expect, mock, test } from 'claude-code/testing'

import { allowRunOf, allowsShellWrite, allowsWrite, suiteFileOf } from './allow'

const ADO = 'mcp__plugin_agentic-midas_azure-devops__'
const USER_ADO = 'mcp__azure-devops__'
const TRIAGE = { skill: 'triage-bug', id: 361294 } as const
const TESTS = { skill: 'test-cases', id: 361294 } as const
const SUITE_CMD =
  'az devops invoke --org https://dev.azure.com/bigchange --area testplan --resource suites --route-parameters project=BigChange planId=7 --http-method POST --in-file /tmp/s/suite.json --api-version 7.1'

test('only a test-cases or triage-bug prompt with --allow and an item turns it on, for that item', async () => {
  expect(allowRunOf('/agentic-midas:triage-bug 361294 --allow')).toEqual(TRIAGE)
  expect(allowRunOf('/triage-bug AB#361294 --allow check the VAT rounding')).toEqual(TRIAGE)
  expect(allowRunOf('/agentic-midas:test-cases --allow https://dev.azure.com/bigchange/BigChange/_workitems/edit/361294')).toEqual(TESTS)
  expect(allowRunOf('/agentic-midas:test-cases #361294 --allow')).toEqual(TESTS)

  expect(allowRunOf('/agentic-midas:triage-bug 361294')).toBeNull()
  expect(allowRunOf('/agentic-midas:triage-bug --allow')).toBeNull()
  expect(allowRunOf('/agentic-midas:triage-bug 361294 --allowed')).toBeNull()
  expect(allowRunOf('/agentic-midas:refine-item 361294 --allow')).toBeNull()
  expect(allowRunOf('please run /agentic-midas:triage-bug 361294 --allow')).toBeNull()
  // The item is the first argument that isn't a flag: never a number from the notes.
  expect(allowRunOf('/agentic-midas:triage-bug 361294 --allow see invoice 5000')).toEqual(TRIAGE)
  expect(allowRunOf('/agentic-midas:triage-bug --allow VAT 2024 361294')).toBeNull()
  expect(allowRunOf('/agentic-midas:triage-bug #361294, --allow see 5000')).toBeNull()
  expect(allowRunOf('/agentic-midas:triage-bug 361294\n--allow')).toBeNull()
})

test('triage-bug may update, comment on and link only its own bug, and only with the rev check', async () => {
  const update = (id: number, updates: unknown[]) => allowsWrite(TRIAGE, `${ADO}wit_work_item_write`, { action: 'update', id, updates })
  const rev = { op: 'test', path: '/rev', value: 12 }
  const state = { op: 'replace', path: '/fields/System.State', value: 'Ready' }

  expect(update(361294, [rev, state])).toBe(true)
  expect(update(361294, [rev, { op: 'add', path: '/fields/Microsoft.VSTS.CMMI.ImpactOnDevelopment', value: '<ul></ul>' }, { op: 'Replace', path: '/fields/System.Tags', value: '' }])).toBe(true)
  expect(update(361294, [state])).toBe(false)
  expect(update(361294, [state, rev])).toBe(false)
  expect(update(361294, [{ ...rev, value: '12' }, state])).toBe(false)
  // Not who owns it, where it lives, or its links.
  expect(update(361294, [rev, { op: 'replace', path: '/fields/System.AssignedTo', value: '' }])).toBe(false)
  expect(update(361294, [rev, { op: 'replace', path: '/fields/System.AreaPath', value: 'BigChange\\Other' }])).toBe(false)
  expect(update(361294, [rev, { op: 'add', path: '/relations/-', value: 'x' }])).toBe(false)
  expect(update(361294, [rev, { op: 'remove', path: '/fields/System.Tags' }])).toBe(false)
  expect(update(361294, [rev])).toBe(false)
  expect(update(999999, [rev, state])).toBe(false)
  expect(allowsWrite(TRIAGE, `${ADO}wit_work_item_write`, { action: 'create', workItemType: 'User Story', fields: [] })).toBe(false)
  expect(allowsWrite(TRIAGE, `${ADO}wit_work_item_write`, { action: 'update_batch', batchUpdates: [{ id: 361294, path: '/x', value: 'y' }] })).toBe(false)

  expect(allowsWrite(TRIAGE, `${USER_ADO}wit_work_item_comment_write`, { action: 'add', workItemId: 361294, text: 'x' })).toBe(true)
  expect(allowsWrite(TRIAGE, `${ADO}wit_work_item_comment_write`, { action: 'add', workItemId: 1, text: 'x' })).toBe(false)
  // A Support: comment reaches the customer's case: always asked.
  expect(allowsWrite(TRIAGE, `${ADO}wit_work_item_comment_write`, { action: 'add', workItemId: 361294, text: '  support: This is fixed.' })).toBe(false)
  expect(allowsWrite(TRIAGE, `${ADO}wit_work_item_comment_write`, { action: 'add', workItemId: 361294, text: '<div>Support: This is fixed.</div>' })).toBe(false)
  expect(allowsWrite(TRIAGE, `${ADO}wit_work_item_comment_write`, { action: 'add', workItemId: 361294 })).toBe(false)
  expect(allowsWrite(TRIAGE, `${ADO}wit_work_item_comment_write`, { action: 'update', workItemId: 361294, commentId: 3, text: 'x' })).toBe(false)

  const link = (updates: unknown[]) => allowsWrite(TRIAGE, `${ADO}wit_work_item_link_write`, { action: 'link', updates })
  expect(link([{ id: 361294, linkToId: 5, type: 'related' }])).toBe(true)
  expect(link([{ id: 361294, linkToId: 5, type: 'duplicate of' }])).toBe(true)
  expect(link([{ id: 361294, linkToId: 5, type: 'parent' }])).toBe(false)
  expect(link([{ id: 361294, linkToId: 5, type: 'related' }, { id: 7, linkToId: 5, type: 'related' }])).toBe(false)
  expect(link([])).toBe(false)
  expect(allowsWrite(TRIAGE, `${ADO}wit_work_item_link_write`, { action: 'unlink', id: 361294, type: 'related' })).toBe(false)

  // Not the other skill's writes.
  expect(allowsWrite(TRIAGE, `${ADO}testplan_test_case_write`, { action: 'create', testsWorkItemId: 361294, title: 't' })).toBe(false)
})

test('test-cases may create test cases for its own item and the Midas_Stories plan', async () => {
  const testCase = (input: unknown) => allowsWrite(TESTS, `${ADO}testplan_test_case_write`, input)
  expect(testCase({ action: 'create', project: 'BigChange', title: 't', testsWorkItemId: 361294 })).toBe(true)
  expect(testCase({ action: 'create', project: 'BigChange', title: 't', testsWorkItemId: 1 })).toBe(false)
  expect(testCase({ action: 'create', project: 'BigChange', title: 't' })).toBe(false)
  expect(testCase({ action: 'update_steps', id: 5, steps: '1. a|b' })).toBe(false)

  const plan = (name: string) => allowsWrite(TESTS, `${ADO}testplan_test_plan_write`, { action: 'create', project: 'BigChange', name, iteration: 'BigChange\\Midas' })
  expect(plan('Midas_Stories')).toBe(true)
  expect(plan('Other')).toBe(false)

  // Not tied to the item, so still asked.
  expect(allowsWrite(TESTS, `${ADO}testplan_test_suite_write`, { action: 'add_test_cases', project: 'BigChange', planId: 7, suiteId: 8, testCaseIds: ['5'] })).toBe(false)
  expect(allowsWrite(TESTS, `${ADO}testplan_test_suite_write`, { action: 'create', project: 'BigChange', planId: 7, parentSuiteId: 8, name: 'x' })).toBe(false)

  expect(allowsWrite(TESTS, `${ADO}wit_work_item_write`, { action: 'update', id: 361294, updates: [{ op: 'test', path: '/rev', value: 1 }] })).toBe(false)
  expect(allowsWrite(TESTS, 'mcp__other__testplan_test_case_write', { action: 'create', testsWorkItemId: 361294 })).toBe(false)
})

test("the requirement suite's az call is found only in its plain form", async () => {
  expect(suiteFileOf(SUITE_CMD)).toBe('/tmp/s/suite.json')
  expect(suiteFileOf(SUITE_CMD.replace('--http-method POST', '--http-method PATCH'))).toBeUndefined()
  expect(suiteFileOf(SUITE_CMD.replace('--resource suites', '--resource testcases'))).toBeUndefined()
  expect(suiteFileOf(`${SUITE_CMD} && az boards work-item delete --id 1`)).toBeUndefined()
  expect(suiteFileOf(`${SUITE_CMD}; echo hi`)).toBeUndefined()
  expect(suiteFileOf(SUITE_CMD.replace('/tmp/s/suite.json', '$(cat x)'))).toBeUndefined()
  expect(suiteFileOf(SUITE_CMD.replace('/tmp/s/suite.json', '"/tmp/s/my suite.json"'))).toBeUndefined()
  expect(suiteFileOf(SUITE_CMD.replace('/tmp/s/suite.json', 'suite.json'))).toBeUndefined()
  // Only BigChange's org, project and a plan id.
  expect(suiteFileOf(SUITE_CMD.replace('https://dev.azure.com/bigchange', 'https://dev.azure.com/other'))).toBeUndefined()
  expect(suiteFileOf(SUITE_CMD.replace('project=BigChange', 'project=Other'))).toBeUndefined()
  expect(suiteFileOf(SUITE_CMD.replace('planId=7', 'planId=7 suiteId=9'))).toBeUndefined()
  expect(suiteFileOf(SUITE_CMD.replace('planId=7', 'planId=x'))).toBeUndefined()
  expect(suiteFileOf(SUITE_CMD.replace('--api-version 7.1', '--api-version 7.1 -o json'))).toBeUndefined()
  expect(suiteFileOf(SUITE_CMD.replace('--api-version 7.1', ''))).toBe('/tmp/s/suite.json')
})

test("the suite body must be a requirement suite for the run's item", async () => {
  const body = (o: object) => JSON.stringify(o)
  const ok = { suiteType: 'requirementTestSuite', requirementId: 361294, parentSuite: { id: 1 }, name: '361294 : x' }
  expect(allowsShellWrite(TESTS, body(ok))).toBe(true)
  expect(allowsShellWrite(TESTS, body({ ...ok, requirementId: 1 }))).toBe(false)
  expect(allowsShellWrite(TESTS, body({ ...ok, suiteType: 'staticTestSuite' }))).toBe(false)
  expect(allowsShellWrite(TESTS, 'not json')).toBe(false)
  expect(allowsShellWrite(TRIAGE, body(ok))).toBe(false)
})

test('the guard lets the run write without a prompt only while its prompt was the last one', async ($, on) => {
  mock.store(on)
  // Stand for the settings hooks beneath the plugin, which a test doesn't have.
  on('classic.UserPromptSubmit', () => ({}))
  on('tool.check', () => ({ decision: 'allow' }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  let suiteBody = JSON.stringify({ suiteType: 'requirementTestSuite', requirementId: 361294 })
  on('fs.read', () => ({ value: suiteBody }))

  const comment = () =>
    $.tool.check({ tool: `${ADO}wit_work_item_comment_write`, input: { action: 'add', workItemId: 361294, text: 'x' } }).then(r => r.decision)
  const suite = () => $.tool.check({ tool: 'Bash', input: { command: SUITE_CMD } }).then(r => r.decision)
  const otherShell = () => $.tool.check({ tool: 'Bash', input: { command: 'az boards work-item update --id 361294 --state Ready' } }).then(r => r.decision)

  expect(await comment()).toBe('ask')

  await $.classic.UserPromptSubmit({ prompt: '/agentic-midas:triage-bug 361294 --allow' })
  expect(await comment()).toBe('allow')
  expect(await suite()).toBe('ask')
  expect(await otherShell()).toBe('ask')

  await $.classic.UserPromptSubmit({ prompt: '/agentic-midas:test-cases 361294 --allow' })
  expect(await comment()).toBe('ask')
  expect(await suite()).toBe('allow')
  suiteBody = JSON.stringify({ suiteType: 'requirementTestSuite', requirementId: 1 })
  expect(await suite()).toBe('ask')

  await $.classic.UserPromptSubmit({ prompt: 'Create it.' })
  suiteBody = JSON.stringify({ suiteType: 'requirementTestSuite', requirementId: 361294 })
  expect(await suite()).toBe('ask')
})
