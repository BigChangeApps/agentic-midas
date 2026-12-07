import { expect, mock, test } from 'claude-code/testing'

import type { Feature } from '../types'
import {
  APPROVE_PLAN,
  APPROVE_SPEC,
  FEATURE_TOOL,
  GATED,
  SHIP,
  START_BUILD,
  applyUpdate,
  baseBranchReason,
  destructiveOp,
  editBlock,
  lastFeatureCall,
  paneMarkdown,
  parseUpdate,
  reminderText,
  repoState,
  runBranch,
  shortNames,
  statusText,
  subRepo,
  trackerShort,
  trackerText,
} from './feature'
import { DRAFT_TOOL } from './register'

const REPO = { name: 'JobFinance', path: '/ws/JobFinance', base: 'main' }
const START: Feature = {
  id: 7,
  title: 'Show quote activity',
  root: '/ws',
  phase: 'story',
  repos: [],
  ac: [],
  decisions: [],
  prs: [],
  approvals: {},
}

test('gates hold a phase back until the band approves it; stepping back re-opens them', async () => {
  expect(applyUpdate(null, { id: 7 }).error).toContain('start it with id, title and root')

  const blocked = applyUpdate(START, { id: 7, phase: 'plan' })
  expect(blocked.feature?.phase).toBe('story')
  expect(blocked.error).toContain('Approve spec')

  const approved: Feature = { ...START, phase: 'review', approvals: { spec: true, plan: true, push: true } }
  expect(applyUpdate(approved, { id: 7, phase: 'pr' }).feature?.phase).toBe('pr')
  expect(applyUpdate(approved, { id: 7, phase: 'build' }).feature?.approvals).toEqual({ spec: true, plan: true, push: false })
  expect(applyUpdate(approved, { id: 7, phase: 'spec' }).feature?.approvals).toEqual({ spec: false, plan: false, push: false })
  expect(applyUpdate(approved, { id: 7, title: 'x' }).feature?.approvals).toEqual(approved.approvals)
})

test('updates keep only usable values', async () => {
  expect(parseUpdate({ id: 7, specUrl: 'javascript:alert(1)' })).toBeNull()
  expect(parseUpdate({ id: '7' })).toBeNull()
  const u = parseUpdate({
    id: 7,
    root: '/ws/',
    repos: [{ ...REPO, path: '/ws/JobFinance/' }, { name: 'rel', path: 'rel', base: 'main' }],
    prs: [{ repo: 'JobFinance', url: 'https://evil.example/pr' }],
  })
  expect(u).toEqual({ id: 7, root: '/ws', repos: [REPO], prs: [] })

  const withSession = { ...REPO, session: 'local_1' }
  expect(parseUpdate({ id: 7, repos: [withSession, { ...REPO, session: 1 }] })?.repos).toEqual([withSession])
})

test('edits wait for approval, stay in planned repos and off base branches', async () => {
  const planned: Feature = { ...START, phase: 'build', repos: [REPO], approvals: { spec: true, plan: true } }
  expect(editBlock({ ...planned, approvals: {} }, '/ws/JobFinance/a.ts').reason).toContain('waits for Approve spec and Approve plan')
  expect(editBlock(planned, '/ws/BigWeb/b.cs').reason).toContain('outside the planned repos')
  expect(editBlock(planned, '/ws/JobFinance/a.ts').repo).toEqual(REPO)
  const delegated = { ...planned, repos: [{ ...REPO, session: 'local_1' }] }
  expect(editBlock(delegated, '/ws/JobFinance/a.ts').reason).toContain('sub-session local_1')
  expect(editBlock({ ...planned, approvals: {} }, '/ws/.midas/7/summary.html')).toEqual({})
  expect(editBlock({ ...planned, approvals: {} }, '/ws/agentic-midas-home/.midas/tasks/feature/7/summary.html')).toEqual({})
  expect(editBlock(planned, '/ws/BigWeb/.midas/docs/INDEX.md')).toEqual({})
  expect(editBlock(planned, '/ws/BigWeb/src/.midas.cs').reason).toContain('outside the planned repos')
  expect(editBlock({ ...planned, approvals: {} }, '/ws/BigWeb/.midas/../src/a.cs').reason).toContain('waits for Approve spec and Approve plan')
  expect(editBlock({ ...planned, approvals: {} }, '/ws/BigWeb/./.midas/x.md').reason).toContain('waits for Approve spec and Approve plan')
  expect(editBlock({ ...planned, approvals: {} }, '/ws/BigWeb/node_modules/pkg/.midas/x.md').reason).toContain('waits for Approve spec and Approve plan')
  expect(editBlock({ ...planned, approvals: {} }, '/ws/BigWeb/.midas').reason).toContain('waits for Approve spec and Approve plan')
  expect(editBlock(planned, '/tmp/scratch.md')).toEqual({})
  expect(editBlock({ ...planned, phase: 'done' }, '/ws/BigWeb/b.cs')).toEqual({})

  expect(baseBranchReason(REPO, 'main')).toContain('Create the feature branch')
  expect(baseBranchReason({ ...REPO, base: 'develop' }, 'WebRelease2')).toContain('on WebRelease2')
  expect(baseBranchReason(REPO, 'feature/7-quote-activity')).toBeUndefined()

  expect(GATED.test('git -C /ws/JobFinance push -u origin feature/7-x')).toBe(true)
  expect(GATED.test('cd /ws/JobFinance && git commit -am "feat: #7 x"')).toBe(true)
  expect(GATED.test('git --no-pager -c user.name=x commit')).toBe(true)
  expect(GATED.test('az repos pr create --repository JobFinance')).toBe(true)
  expect(GATED.test('git status && git log')).toBe(false)
  expect(GATED.test('git log -- src/commit.ts')).toBe(false)
  expect(GATED.test('git diff origin/main -- push.ts')).toBe(false)
})

test('the pane and status line show repos, criteria and decisions', async () => {
  const f: Feature = {
    ...START,
    phase: 'build',
    repos: [{ ...REPO, tests: 'passed' }],
    ac: [{ text: 'Edits show', status: 'verified', evidence: 'ActivityTests' }, { text: 'Times local', status: 'todo' }],
    decisions: [{ question: 'Empty state copy?' }, { question: 'Page size?', choice: '20', by: 'claude', why: 'matches the list' }],
  }
  const snaps = [{ name: 'JobFinance', branch: 'feature/7-x', changed: 3, ahead: 1 }]

  expect(trackerText(f)).toBe('Item ✓ › Spec ✓ › Plan ✓ › Build ● › Review › PR')
  expect(trackerText({ ...f, skip: ['spec', 'plan', 'reviewer'] })).toBe('Item ✓ › Build ● › Review › PR')
  expect(statusText(f, snaps)).toBe('AB#7 · Build · 1/1 repos changed · 1/2 AC · 1 waiting')

  const md = paneMarkdown(f, snaps, { JobFinance: ['src/a.ts'] })
  expect(md).toContain('| JobFinance | feature/7-x | main | 3 | 1 | passed |')
  expect(md).toContain('- [x] Edits show · verified — ActivityTests')
  expect(md).toContain('- [ ] Times local')
  expect(md).toContain('#### Decisions waiting\n\n- Empty state copy?')
  expect(md).toContain('Page size? → **20** (claude): matches the list')
  expect(md).toContain('`src/a.ts`')
})

const band = {
  plugin: 'agentic-midas',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 120, scroll: { offset: 0, bodyRows: 6 }, view: {} },
} as const

test('the band walks the gates, and the guards follow them', async ($, on) => {
  mock.store(on)
  const sent: string[] = []
  on('prompt.submit', ($, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({}))
  on('tool.check', () => ({ decision: 'allow' }))

  const status = (u: Record<string, unknown>) => $.tool.call({ tool: FEATURE_TOOL, id: 7, ...u })
  const edit = (file_path: string) =>
    $.tool.check({ tool: 'Edit', input: { file_path, old_string: 'a', new_string: 'b' } }).then(r => r.decision)
  const bash = (command: string) => $.tool.check({ tool: 'Bash', input: { command } }).then(r => r.decision)
  const push = () => bash('git -C /ws/JobFinance push -u origin feature/7-x')
  const commit = () => bash('git -C /ws/JobFinance commit -m "feat: #7 quote activity"')

  await status({ title: START.title, root: '/ws' })
  const ui = await $.ui.mount(band)
  expect((await ui.find({ type: 'Link' }))?.props).toMatchObject({ href: 'https://dev.azure.com/bigchange/BigChange/_workitems/edit/7' })
  expect(await edit('/ws/JobFinance/a.ts')).toBe('deny')

  const early = await status({ phase: 'plan' })
  expect(early.isError).toBe(true)

  await status({ phase: 'spec', specUrl: 'https://claude.ai/code/artifact/spec', ac: [{ text: 'Edits show', status: 'todo' }] })
  await ui.press({ key: 'approve-spec' })
  await status({ phase: 'plan', repos: [REPO], decisions: [{ question: 'Empty state copy?' }] })
  expect(await ui.find({ key: 'decisions' })).toBeDefined()
  await ui.press({ key: 'approve-plan' })
  expect(sent).toEqual([APPROVE_SPEC, APPROVE_PLAN])

  await status({ phase: 'build', decisions: [{ question: 'Empty state copy?', choice: 'No activity yet', by: 'user' }] })
  expect(await ui.find({ key: 'decisions' })).toBeUndefined()
  expect(await edit('/ws/JobFinance/a.ts')).toBe('allow')
  expect(await edit('/ws/BigWeb/b.cs')).toBe('deny')
  expect(await push()).toBe('deny')
  expect(await commit()).toBe('deny')
  expect(await bash('git -C /ws/JobFinance diff origin/main')).toBe('allow')

  await status({ phase: 'review', summaryUrl: 'https://claude.ai/code/artifact/summary' })
  await ui.press({ key: 'ship' })
  expect(sent.at(-1)).toBe(SHIP)
  expect(await commit()).toBe('allow')
  expect(await push()).toBe('allow')

  // Paused, then picked up from the store with its approvals.
  await ui.press({ key: 'close' })
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
  const resumed = await status({})
  expect(String(resumed.result)).toContain('"phase":"review"')
  expect(await push()).toBe('allow')
})

test('steps left out drop their gates, but code still waits for a button and commits for Commit & PR', async ($, on) => {
  const lean: Feature = { ...START, skip: ['spec', 'plan', 'summary'] }
  expect(applyUpdate(lean, { id: 7, phase: 'plan' }).feature?.phase).toBe('plan')
  expect(applyUpdate(lean, { id: 7, phase: 'build' }).error).toContain('needs Start build')
  expect(applyUpdate(START, { id: 7, phase: 'build', skip: ['spec', 'plan'] }).error).toContain('needs Start build')
  expect(applyUpdate({ ...START, skip: ['plan'] }, { id: 7, phase: 'build' }).error).toContain('Approve spec and Start build')
  expect(editBlock({ ...lean, repos: [REPO] }, '/ws/JobFinance/a.ts').reason).toContain('waits for Start build')
  expect(parseUpdate({ id: 7, skip: ['spec', 'spec', 'build', 'summary'] })?.skip).toEqual(['spec', 'summary'])
  expect(reminderText({ ...lean, approvals: { plan: true } })).toContain('Gates: Start build passed, Commit & PR not yet')

  mock.store(on)
  const sent: string[] = []
  on('prompt.submit', ($, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({}))
  on('tool.check', () => ({ decision: 'allow' }))
  const status = (u: Record<string, unknown>) => $.tool.call({ tool: FEATURE_TOOL, id: 7, ...u })
  const edit = (file_path: string) =>
    $.tool.check({ tool: 'Edit', input: { file_path, old_string: 'a', new_string: 'b' } }).then(r => r.decision)

  await status({ title: START.title, root: '/ws', skip: ['spec', 'plan', 'summary'] })
  const ui = await $.ui.mount(band)
  // No go-ahead until the repos to change are recorded, so the user sees them first.
  expect(await ui.find({ key: 'start-build' })).toBeUndefined()
  await status({ repos: [REPO] })
  expect(await edit('/ws/JobFinance/a.ts')).toBe('deny')
  await ui.press({ key: 'start-build' })
  expect(sent).toEqual([START_BUILD])

  await status({ phase: 'build' })
  expect(await edit('/ws/JobFinance/a.ts')).toBe('allow')
  expect(await $.tool.check({ tool: 'Bash', input: { command: 'git -C /ws/JobFinance commit -m x' } }).then(r => r.decision)).toBe('deny')
  // The summary page was left out, so Commit & PR shows without one.
  await status({ phase: 'review' })
  await ui.press({ key: 'ship' })
  expect(sent.at(-1)).toBe(SHIP)
})

test('the band keeps repo names short, the branch once, and flags a repo that wandered off', async () => {
  expect(shortNames(['BigChange.JobFinance', 'BigChange.Finance.Outbox', 'BigChange.MFE.Suite'])).toEqual(['JobFinance', 'Finance.Outbox', 'MFE.Suite'])
  expect(shortNames(['BigChange', 'BigChange.JobFinance'])).toEqual(['BigChange', 'BigChange.JobFinance'])
  expect(shortNames(['BigChange.JobFinance'])).toEqual(['BigChange.JobFinance'])

  const run = 'feature/362539-edit-draft-invoices-without-jobs'
  const snaps = [
    { name: 'BigChange.JobFinance', branch: run, changed: 2, ahead: 1 },
    { name: 'BigChange.Finance.Outbox', branch: run, changed: 0, ahead: 1 },
    { name: 'BigChange.MFE.Suite', branch: 'feature/363929-afp-on-highway', changed: 0, ahead: 1 },
  ]
  expect(runBranch(snaps)).toBe(run)
  expect(repoState(snaps[0]!, { ...REPO, tests: 'passed' }, run)).toEqual({ text: '2 changed · 1 ahead · tests passed', isWarning: false })
  expect(repoState(snaps[2]!, REPO, run)).toEqual({ text: 'on feature/363929-afp-on-highway · no changes · 1 ahead', isWarning: true })
  expect(repoState({ ...snaps[0]!, branch: 'main' }, REPO, 'main').isWarning).toBe(true)
  expect(repoState({ ...snaps[0]!, branch: '' }, REPO, run).text).toContain('folder not found')

  expect(trackerShort({ phase: 'build' })).toBe('Build 4/6')
  expect(trackerShort({ phase: 'build', skip: ['spec', 'plan'] })).toBe('Build 2/4')
})

test('a session finds its feature by its pointer, its old owner mark, or its own conversation', async ($, on) => {
  expect(lastFeatureCall([
    { role: 'assistant', content: [{ type: 'tool_use', name: FEATURE_TOOL, input: { id: 5 } }] },
    { role: 'assistant', content: [{ type: 'text', text: 'x' }, { type: 'tool_use', name: FEATURE_TOOL, input: { id: 7, phase: 'build' } }] },
    { role: 'user', content: 'hi' },
  ])).toBe(7)
  expect(lastFeatureCall({ deny: 'no' })).toBeUndefined()

  // A fork took the owner mark; the pointer still says this session builds AB#7.
  const store = new Map<string, unknown>([
    ['feature:7', { ...START, phase: 'build', approvals: { spec: true, plan: true }, owner: 'fork' }],
    ['session:s1', 7],
  ])
  on('store.get', ($, e) => ({ value: store.get(e.key) }))
  on('store.set', ($, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('session.id', () => ({ value: 's1' }))
  on('tool.register', ($, e) => ({ value: { tool: e.name } }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({}))
  on('tool.check', () => ({ decision: 'allow' }))

  await $.session.start({ cwd: '/ws', surface: 'desktop', isInteractive: true } as never)
  const ui = await $.ui.mount(band)
  expect((await ui.find({ type: 'Link' }))?.props).toMatchObject({ href: 'https://dev.azure.com/bigchange/BigChange/_workitems/edit/7' })

  // Pause leaves the feature to whoever picks it up: this session's resume no longer brings it back.
  await ui.press({ key: 'close' })
  expect(store.get('session:s1')).toBe(0)
  await $.session.start({ cwd: '/ws', surface: 'desktop', isInteractive: true } as never)
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
})

test('a done band shows its PRs by short name and no stale repo rows', async ($, on) => {
  const done: Feature = {
    ...START,
    phase: 'done',
    repos: [{ ...REPO, name: 'BigChange.JobFinance' }, { ...REPO, name: 'BigChange.MFE.Suite', path: '/ws/BigChange.MFE.Suite' }],
    prs: [
      { repo: 'BigChange.JobFinance', url: 'https://dev.azure.com/bigchange/BigChange/_git/BigChange.JobFinance/pullrequest/1' },
      { repo: 'BigChange.MFE.Suite', url: 'https://dev.azure.com/bigchange/BigChange/_git/BigChange.MFE.Suite/pullrequest/2' },
    ],
    approvals: { spec: true, plan: true, push: true },
    owner: 's1',
  }
  mock.store(on, { 'feature:7': done, 'session:s1': 7 })
  on('session.id', () => ({ value: 's1' }))
  on('tool.register', ($, e) => ({ value: { tool: e.name } }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({}))

  await $.session.start({ cwd: '/ws', surface: 'desktop', isInteractive: true } as never)
  const ui = await $.ui.mount(band)
  const tree = JSON.stringify(await ui.find({ type: 'Box' }))
  expect(tree).toContain('PR JobFinance')
  expect(tree).toContain('PR MFE.Suite')
  expect(tree).toContain('Done ✓')
  expect(tree).not.toContain('Branch ')
  expect(await ui.find({ key: 'details' })).toBeUndefined()
  expect(await ui.find({ key: 'close' })).toBeDefined()
})

test('a build band with three repos draws on every surface, wide or narrow, and folds repos that do not fit', async ($, on) => {
  const run = 'feature/362539-edit-draft-invoices-without-jobs'
  const repos = ['BigChange.JobFinance', 'BigChange.Finance.Outbox', 'BigChange.MFE.Suite'].map(name => ({ name, path: `/ws/${name}`, base: 'main' }))
  const f: Feature = { ...START, phase: 'build', repos, approvals: { spec: true, plan: true }, owner: 's1' }
  mock.store(on, { 'feature:7': f, 'session:s1': 7 })
  on('session.id', () => ({ value: 's1' }))
  on('tool.register', ($, e) => ({ value: { tool: e.name } }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({}))
  on('process.run', ($, e) => {
    const isMfe = JSON.stringify(e).includes('MFE.Suite')
    const out = e.argv.includes('rev-parse') ? (isMfe ? 'feature/363929-afp-on-highway' : run) : e.argv.includes('status') ? (isMfe ? '' : ' M a.ts') : '1'
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/ws', surface: 'desktop', isInteractive: true } as never)

  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    for (const bodyColumns of [80, 140]) {
      const ui = await $.ui.mount({ ...band, surface, props: { ...band.props, bodyColumns, maxRows: 8 } })
      const tree = JSON.stringify(await ui.drawn())
      expect(tree).toContain(`Branch ${run}`)
      expect(tree).toContain('on feature/363929-afp-on-highway')
      expect(tree).toContain(bodyColumns < 110 ? 'Build 4/6' : 'Build ●')
    }
  }

  // Five rows: the two header rows, the branch, one repo and the line that points at the rest.
  const short = await $.ui.mount({ ...band, props: { ...band.props, maxRows: 5 } })
  const tree = JSON.stringify(await short.drawn())
  expect(tree).toContain('JobFinance')
  expect(tree).not.toContain('Finance.Outbox')
  expect(tree).toContain('+2 more repos in Details')
})

test('commands that can throw away uncommitted work are caught; read-only ones pass', async () => {
  const op = (command: string) => destructiveOp(command, '/ws')
  expect(op('git stash')?.op).toBe('git stash')
  expect(op('git -C /ws/JobFinance stash push -m wip')?.op).toBe('git stash')
  expect(op('git stash list')).toBeUndefined()
  expect(op('cd /ws/JobFinance && git reset --hard origin/main')?.op).toBe('git reset --hard')
  expect(op('git checkout -- src/a.ts')?.op).toBe('git checkout of files')
  expect(op('git checkout .')?.op).toBe('git checkout of files')
  expect(op('git checkout -b feature/7-x')).toBeUndefined()
  expect(op('git restore src/a.ts')?.op).toBe('git restore')
  expect(op('git restore --staged src/a.ts')).toBeUndefined()
  expect(op('git clean -fd')?.op).toBe('git clean')
  expect(op('git clean -n')).toBeUndefined()
  expect(op('git push --force-with-lease origin x')?.op).toBe('git push --force')
  expect(op('git branch -D feature/7-x')?.op).toBe('git branch -D')
  expect(op('git status && git diff origin/main')).toBeUndefined()

  expect(op('rm -rf dist')).toEqual({ op: 'rm -r', isAsked: true })
  expect(op('rm -r /ws/JobFinance/obj')).toEqual({ op: 'rm -r', isAsked: true })
  expect(op('rm -rf /tmp/scratch')).toBeUndefined()
  expect(op('rm src/old.ts')).toBeUndefined()
})

test('the reminder names the item, phase and gates', async () => {
  const text = reminderText({ ...START, phase: 'build', approvals: { spec: true, plan: true } })
  expect(text).toContain('AB#7 "Show quote activity", phase Build')
  expect(text).toContain('Approve spec passed, Approve plan passed, Commit & PR not yet')
  expect(text).toContain('invoke that skill again with 7')
  expect(text).not.toContain('sub-sessions')

  const delegated = reminderText({ ...START, phase: 'build', repos: [{ ...REPO, session: 'local_1' }] })
  expect(delegated).toContain('Code changes run in sub-sessions (JobFinance → local_1)')
})

test('during a feature the guard refuses destructive git for everyone and asks about rm -r', async ($, on) => {
  mock.store(on)
  on('tool.check', () => ({ decision: 'allow' }))
  const bash = (command: string) => $.tool.check({ tool: 'Bash', input: { command } }).then(r => r.decision)

  expect(await bash('git stash')).toBe('allow')
  await $.tool.call({ tool: FEATURE_TOOL, id: 7, title: START.title, root: '/ws' })
  expect(await bash('git stash')).toBe('deny')
  expect(await bash('rm -rf dist')).toBe('ask')
  expect(await bash('rm -rf /tmp/scratch')).toBe('allow')
  expect(await bash('git status')).toBe('allow')
})

test('a gate passed in another session holds: the store wins over this session\'s copy', async ($, on) => {
  // The store every session shares, written below as the band in another session would.
  const store = new Map<string, unknown>()
  on('store.get', ($, e) => ({ value: store.get(e.key) }))
  on('store.set', ($, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('tool.check', () => ({ decision: 'allow' }))
  const status = (u: Record<string, unknown>) => $.tool.call({ tool: FEATURE_TOOL, id: 7, ...u })

  await status({ title: START.title, root: '/ws', phase: 'spec', specUrl: 'https://claude.ai/code/artifact/spec' })
  store.set('feature:7', { ...(store.get('feature:7') as Feature), phase: 'plan', approvals: { spec: true, plan: true } })

  const built = await status({ phase: 'build', repos: [REPO] })
  expect(built.isError).toBeFalsy()
  expect((store.get('feature:7') as Feature).approvals).toEqual({ spec: true, plan: true })
})

test('an open draft has the band; a saved one gives it back to the feature', async ($, on) => {
  mock.store(on)
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({}))
  on('tool.check', () => ({ decision: 'allow' }))

  await $.tool.call({ tool: FEATURE_TOOL, id: 7, title: START.title, root: '/ws' })
  const draft = { tool: DRAFT_TOOL, type: 'User Story', title: START.title, url: 'https://claude.ai/code/artifact/draft', id: 7 } as const
  await $.tool.call(draft)
  const ui = await $.ui.mount(band)
  expect(await ui.find({ key: 'update' })).toBeDefined()
  expect(await ui.find({ key: 'details' })).toBeUndefined()

  await $.tool.call({ ...draft, updated: true })
  expect(await ui.find({ key: 'details' })).toBeDefined()
})

test('a sub-session sees its feature read-only, under its guards', async ($, on) => {
  const worktree = '/ws/JobFinance/.claude/worktrees/7-x'
  const f: Feature = {
    ...START,
    phase: 'build',
    repos: [{ ...REPO, path: worktree, session: 'local_1' }],
    approvals: { spec: true, plan: true },
  }
  expect(subRepo(f, worktree)?.name).toBe('JobFinance')
  expect(subRepo({ ...f, repos: [{ ...REPO, session: 'local_1' }] }, worktree)?.name).toBe('JobFinance')
  expect(subRepo(f, '/ws')).toBeUndefined()
  expect(subRepo({ ...f, repos: [{ ...REPO, path: worktree }] }, worktree)).toBeUndefined()
  expect(subRepo({ ...f, phase: 'done' }, worktree)).toBeUndefined()

  mock.store(on, { 'feature:7': f })
  on('session.root', () => ({ value: worktree }))
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({}))
  on('tool.check', () => ({ decision: 'allow' }))
  const bash = (command: string) => $.tool.check({ tool: 'Bash', input: { command } }).then(r => r.decision)

  const ui = await $.ui.mount(band)
  expect((await ui.find({ type: 'Link' }))?.props).toMatchObject({ href: 'https://dev.azure.com/bigchange/BigChange/_workitems/edit/7' })
  expect(await ui.find({ key: 'approve-plan' })).toBeUndefined()
  expect(await bash(`git -C ${worktree} commit -m "feat: #7 x"`)).toBe('deny')
  expect(await bash('git stash')).toBe('deny')
  expect(await bash('git status')).toBe('allow')
  // The MCP way to open a pull request waits for Commit & PR too, not only `az repos pr create`.
  const prWrite = await $.tool.check({ tool: 'mcp__azure-devops__repo_pull_request_write', input: { action: 'create' } })
  expect(prWrite.decision).toBe('deny')
  expect(await $.tool.check({ tool: 'Edit', input: { file_path: `${worktree}/a.ts`, old_string: 'a', new_string: 'b' } }).then(r => r.decision)).toBe('allow')
})

const pane = {
  plugin: 'agentic-midas',
  component: 'Pane',
  surface: 'mobile',
  requestId: 'midas-feature',
  props: { title: 'AB#7', isFocused: false, bodyColumns: 60, placement: 'inline', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

test('a resumed session gets its feature band back; a phone gets the gate in the pane', async ($, on) => {
  const owned: Feature = { ...START, phase: 'plan', specUrl: 'https://claude.ai/code/artifact/spec', approvals: { spec: true }, owner: 's1' }
  mock.store(on, { 'feature:7': owned, 'feature:8': { ...owned, id: 8, owner: 's2' } })
  on('session.id', () => ({ value: 's1' }))
  // What lies beneath the plugin when a session (re)starts.
  on('tool.register', ($, e) => ({ value: { tool: e.name } }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({}))
  on('tool.check', () => ({ decision: 'allow' }))
  on('session.attach', ($, e) => ({ clientId: e.clientId }))
  const sent: string[] = []
  on('prompt.submit', ($, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const opened: string[] = []
  on('ui.open', ($, e) => {
    opened.push(e.id)
    return { value: {} as never }
  })

  const ui = await $.ui.mount(band)
  expect(await ui.find({ key: 'approve-plan' })).toBeUndefined()
  await $.session.start({ cwd: '/ws', surface: 'desktop', isInteractive: true } as never)
  expect((await ui.find({ type: 'Link' }))?.props).toMatchObject({ href: 'https://dev.azure.com/bigchange/BigChange/_workitems/edit/7' })
  expect(await ui.find({ key: 'approve-plan' })).toBeDefined()

  await $.session.attach({ surface: 'mobile', clientId: 'phone' } as never)
  expect(opened).toEqual(['midas-feature'])
  const phone = await $.ui.mount(pane)
  expect(await phone.find({ key: 'approve-plan' })).toBeDefined()
  await phone.press({ key: 'approve-plan' })
  expect(sent).toEqual([APPROVE_PLAN])
  expect(await phone.find({ key: 'approve-plan' })).toBeUndefined()
})

test('every 15 seconds the band takes up a gate passed in another session', async ($, on) => {
  const store = new Map<string, unknown>([['feature:7', { ...START, phase: 'plan', approvals: { spec: true }, owner: 's1' }]])
  on('store.get', ($, e) => ({ value: store.get(e.key) }))
  on('store.set', ($, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  const clock = mock.clock(on)
  on('session.id', () => ({ value: 's1' }))
  on('tool.register', ($, e) => ({ value: { tool: e.name } }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({}))

  await $.session.start({ cwd: '/ws', surface: 'desktop', isInteractive: true } as never)
  const ui = await $.ui.mount(band)
  expect(await ui.find({ key: 'approve-plan' })).toBeDefined()

  // The band in another session passes Approve plan.
  store.set('feature:7', { ...START, phase: 'build', approvals: { spec: true, plan: true }, owner: 's1' })
  await clock.advance(15_000)
  expect(await ui.find({ key: 'approve-plan' })).toBeUndefined()
  // The guards follow it too: code is no longer held back for the plan, only kept to the planned repos.
  const check = await $.tool.check({ tool: 'Edit', input: { file_path: '/ws/BigWeb/b.cs', old_string: 'a', new_string: 'b' } })
  expect(JSON.stringify(check)).toContain('outside the planned repos')
})
