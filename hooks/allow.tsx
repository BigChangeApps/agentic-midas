// `/agentic-midas:test-cases <id> --allow` and `/agentic-midas:triage-bug <id> --allow` write their result to
// Azure DevOps without a yes. The guard then lets through only the writes that skill makes, and only on the
// item the prompt names: everything else in Azure DevOps is still asked.

export type AllowSkill = 'test-cases' | 'triage-bug'
export type AllowRun = { skill: AllowSkill; id: number }

const ADO = /^mcp__(plugin_agentic-midas_)?azure-devops__/

// The prompt itself, typed by the user: the command first, then its arguments on the same line.
const PROMPT = /^\/(?:agentic-midas:)?(test-cases|triage-bug)(?=[ \t]|$)([^\n]*)/
// The item is the first argument that isn't a flag, never a number from the notes after it.
const ITEM = /^(?:AB)?#?(\d{3,})$|_workitems\/edit\/(\d+)(?:[/?#]|$)|[?&]workitem=(\d+)(?:&|$)/

export function allowRunOf(prompt: string): AllowRun | null {
  const [, skill, args = ''] = PROMPT.exec(prompt.trim()) ?? []
  const words = args.split(/\s+/).filter(Boolean)
  if (!skill || !words.includes('--allow')) return null

  const first = words.find(w => !w.startsWith('--')) ?? ''
  const id = Number(ITEM.exec(first)?.slice(1).find(Boolean))
  return Number.isSafeInteger(id) && id > 0 ? { skill: skill as AllowSkill, id } : null
}

type Input = {
  action?: unknown
  text?: unknown
  id?: unknown
  workItemId?: unknown
  testsWorkItemId?: unknown
  name?: unknown
  updates?: unknown
}
type Change = { op?: unknown; path?: unknown; id?: unknown; type?: unknown }

const LINK_TYPES: readonly unknown[] = ['related', 'duplicate of']

// The fields a triage sets on its bug (reference/work-items.md, Bug template and Bug triage). Never who owns it,
// where it lives (area, iteration, assignee) or its links.
const TRIAGE_FIELDS: ReadonlySet<string> = new Set([
  'System.State',
  'System.Reason',
  'System.Tags',
  'System.Description',
  'Microsoft.VSTS.TCM.ReproSteps',
  'Microsoft.VSTS.Common.Severity',
  'Microsoft.VSTS.CMMI.ImpactOnDevelopment',
  'Microsoft.VSTS.CMMI.ImpactOnTest',
  'Microsoft.VSTS.CMMI.RootCause',
  'Custom.ExpectationofFix',
  'Custom.RootCauseMultiSelect',
  'Custom.Introduced',
  'Custom.Problemtype',
  'Custom.FeatureFlagged',
  'Custom.ReleaseNoteNeeded',
  'Custom.ReleaseNotes',
  'Custom.Servicesrequired',
  'Custom.Release',
])

const isRevTest = (c: Change | undefined) => c?.op === 'test' && c.path === '/rev' && typeof (c as { value?: unknown }).value === 'number'
const isFieldSet = (c: Change) =>
  typeof c.op === 'string' &&
  ['add', 'replace'].includes(c.op.toLowerCase()) &&
  typeof c.path === 'string' &&
  c.path.startsWith('/fields/') &&
  TRIAGE_FIELDS.has(c.path.slice('/fields/'.length))

// The rev test first, then only triage fields.
function isTriageUpdate(updates: unknown): boolean {
  if (!Array.isArray(updates) || updates.length < 2) return false
  const [rev, ...rest] = updates as Change[]
  return isRevTest(rev) && rest.every(c => c !== null && typeof c === 'object' && isFieldSet(c))
}

// A Support: comment reaches the customer's case through automation, so it is never posted without a yes.
const isTeamComment = (text: unknown) => typeof text === 'string' && !/^support\s*:/i.test(text.replace(/^(?:\s|<[^>]*>)*/, ''))
const changes = (value: unknown): Change[] => (Array.isArray(value) ? (value as Change[]).filter(c => c && typeof c === 'object') : [])

// triage-bug: its own bug's triage fields and state (behind the rev check), a team comment on it, and a related or duplicate link from it.
function triageWrite(id: number, name: string, i: Input): boolean {
  if (name === 'wit_work_item_write')
    return i.action === 'update' && i.id === id && isTriageUpdate(i.updates)
  if (name === 'wit_work_item_comment_write') return i.action === 'add' && i.workItemId === id && isTeamComment(i.text)
  if (name === 'wit_work_item_link_write') {
    const links = changes(i.updates)
    const isLinkFromBug = (c: Change) => c.id === id && LINK_TYPES.includes(c.type ?? 'related')
    return i.action === 'link' && links.length > 0 && links.length === (i.updates as unknown[]).length && links.every(isLinkFromBug)
  }
  return false
}

// test-cases: new test cases tested against its own item, and the team's plan when missing.
function testCasesWrite(id: number, name: string, i: Input): boolean {
  if (name === 'testplan_test_case_write') return i.action === 'create' && i.testsWorkItemId === id
  if (name === 'testplan_test_plan_write') return i.action === 'create' && i.name === 'Midas_Stories'
  return false
}

export function allowsWrite(run: AllowRun, tool: string, input: unknown): boolean {
  if (!ADO.test(tool)) return false
  const name = tool.replace(ADO, '')
  const i = (input ?? {}) as Input

  return run.skill === 'triage-bug' ? triageWrite(run.id, name, i) : testCasesWrite(run.id, name, i)
}

// The az call test-cases makes for the requirement suite, and nothing chained to it: its --in-file, or undefined.
const SHELL_META = /[;&|`$<>(){}\\'"\n]/
// Each flag's values; --api-version may be left out.
const SUITE_FLAGS: Readonly<Record<string, (values: readonly string[]) => boolean>> = {
  '--org': v => v.length === 1 && /^https:\/\/dev\.azure\.com\/bigchange\/?$/.test(v[0]!),
  '--area': v => v.join() === 'testplan',
  '--resource': v => v.join() === 'suites',
  '--route-parameters': v => v.length === 2 && v.includes('project=BigChange') && v.some(p => /^planId=\d+$/.test(p)),
  '--http-method': v => v.join() === 'POST',
  '--in-file': v => v.length === 1 && v[0]!.startsWith('/'),
}
const API_VERSION = '7.1'

export function suiteFileOf(command: string): string | undefined {
  if (SHELL_META.test(command)) return undefined
  const [az, devops, invoke, ...rest] = command.trim().split(/[ \t]+/)
  if (az !== 'az' || devops !== 'devops' || invoke !== 'invoke') return undefined

  const flags = new Map<string, string[]>()
  let flag: string | undefined
  for (const token of rest) {
    if (token.startsWith('--')) {
      if (!(token in SUITE_FLAGS || token === '--api-version') || flags.has(token)) return undefined
      flag = token
      flags.set(flag, [])
    } else if (flag) flags.get(flag)!.push(token)
    else return undefined
  }

  const version = flags.get('--api-version')
  const pinned = Object.entries(SUITE_FLAGS).every(([name, isOk]) => flags.has(name) && isOk(flags.get(name)!))
  return pinned && (!version || version.join() === API_VERSION) ? flags.get('--in-file')![0] : undefined
}

export function allowsShellWrite(run: AllowRun, body: string): boolean {
  if (run.skill !== 'test-cases') return false
  try {
    const suite = JSON.parse(body) as { suiteType?: unknown; requirementId?: unknown }
    return suite.suiteType === 'requirementTestSuite' && suite.requirementId === run.id
  } catch {
    return false
  }
}
