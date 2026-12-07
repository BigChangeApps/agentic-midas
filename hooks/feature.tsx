import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import type { Feature, FeatureApprovals, FeaturePhase, FeatureRepo, FeatureStep, FeatureUpdate, RepoGit } from '../types'

export const FEATURE_TOOL = 'mcp__agentic-midas__feature_status'
const ITEM_URL = 'https://dev.azure.com/bigchange/BigChange/_workitems/edit/'
const PANE = 'midas-feature'
// A RegExp, not an array: an array of built-in tools makes the type-checker build every pairing and run out of memory.
export const EDIT_TOOLS = /^(Edit|Write|MultiEdit|NotebookEdit)$/
// Feature work never lands straight on these, whatever the plan names as base.
const PROTECTED = ['main', 'master', 'WebRelease2']

export const PHASES: readonly (readonly [FeaturePhase, string])[] = [
  ['story', 'Item'],
  ['spec', 'Spec'],
  ['plan', 'Plan'],
  ['build', 'Build'],
  ['review', 'Review'],
  ['pr', 'PR'],
  ['done', 'Done'],
]
const order = (p: FeaturePhase) => PHASES.findIndex(([k]) => k === p)
const labelOf = (p: FeaturePhase) => PHASES[order(p)]?.[1] ?? p

export const STEPS: readonly FeatureStep[] = ['spec', 'plan', 'reviewer', 'summary']
const skips = (f: Pick<Feature, 'skip'>, step: FeatureStep) => f.skip?.includes(step) ?? false
// The go-ahead to build: Approve plan, or Start build when the user left the plan out.
const buildGate = (f: Pick<Feature, 'skip'>) => (skips(f, 'plan') ? 'Start build' : 'Approve plan')
// The gates still closed before code may change. A spec left out has no gate; the go-ahead to build always has one.
const goAheadNeeds = (f: Pick<Feature, 'skip' | 'approvals'>) =>
  [!f.approvals.spec && !skips(f, 'spec') ? 'Approve spec' : '', !f.approvals.plan ? buildGate(f) : ''].filter(Boolean)

// What the band's buttons say for the person.
export const APPROVE_SPEC = 'Spec approved.'
export const APPROVE_PLAN = 'Plan approved. Start building.'
export const START_BUILD = 'Start building.'
export const SHIP = 'Commit, push and open the PRs.'
export const ACTION_SPEC = 'Action the comments on the spec doc.'
export const DECISIONS = 'Ask me the waiting decisions.'

const feature = atom({ plugin: 'agentic-midas', key: 'feature' } as const, null)
const git = atom({ plugin: 'agentic-midas', key: 'git' } as const, [])
const touched = atom({ plugin: 'agentic-midas', key: 'touched' } as const, {})
const draft = atom({ plugin: 'agentic-midas', key: 'draft' } as const, null)

const storeKey = (id: number) => `feature:${id}`
// Which feature a session works on, by session id; 0 once it paused or dismissed one. A fork or a relocated session goes on
// under a new id, so one `owner` per feature lost the band in whichever session it was not.
const pointerKey = (sessionId: string) => `session:${sessionId}`
// The store is the truth across sessions: a band in another session may have passed a gate since this one last read it.
async function load($: EngineInterface, id: number) {
  return ((await $.store.get(storeKey(id))) as Feature | undefined) ?? null
}

// The planned repo a session works in when it is one of the feature's sub-sessions (its folder or worktree).
export const subRepo = (f: Feature, root: string) =>
  f.phase === 'done' ? undefined : f.repos.find(r => r.session !== undefined && (root === r.path || root.startsWith(`${r.path}/`)))

// The feature a sub-session works for, found by its folder: sub-sessions never call feature_status themselves.
// A failed lookup finds none, so it never takes the band or the guard down with it.
async function parentFeature($: EngineInterface): Promise<{ f: Feature; repo: FeatureRepo } | undefined> {
  try {
    const keys = (await $.store.keys()).filter(k => k.startsWith('feature:'))
    if (!keys.length) return undefined

    const root = trim(await $.session.root())
    for (const key of keys) {
      const f = (await $.store.get(key)) as Feature | undefined
      const repo = f && subRepo(f, root)
      if (f && repo) return { f, repo }
    }
  } catch {}

  return undefined
}

const SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'integer', description: 'The work item id' },
    title: { type: 'string' },
    root: { type: 'string', description: 'Absolute path of the folder that holds the repos' },
    phase: { enum: PHASES.map(([k]) => k) },
    skip: {
      type: 'array',
      items: { enum: STEPS },
      description:
        'Steps the user left out when the run started: spec, plan, reviewer (the fresh-context review agent), summary (the change summary page). Code still waits for a band button and commits for Commit & PR.',
    },
    specUrl: { type: 'string', description: 'The spec doc: a https://claude.ai/ link or a file:/// path' },
    summaryUrl: { type: 'string', description: 'The change summary page: a https://claude.ai/ link or a file:/// path' },
    repos: {
      type: 'array',
      description: "The plan's repos. Edits elsewhere are refused.",
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          path: { type: 'string', description: 'Absolute path' },
          base: { type: 'string', description: 'Base branch' },
          tests: { enum: ['passed', 'failed'], description: 'Last test run' },
          session: { type: 'string', description: "The id of the sub-session making this repo's code changes; leave out to make them here" },
        },
        required: ['name', 'path', 'base'],
      },
    },
    ac: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          status: { enum: ['todo', 'done', 'verified'] },
          evidence: { type: 'string', description: 'Where it is met: tests, files' },
        },
        required: ['text', 'status'],
      },
    },
    decisions: {
      type: 'array',
      description: 'Every choice the spec and criteria do not settle. One without a choice is waiting for the user.',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          choice: { type: 'string' },
          why: { type: 'string' },
          by: { enum: ['user', 'claude'] },
        },
        required: ['question'],
      },
    },
    prs: {
      type: 'array',
      items: {
        type: 'object',
        properties: { repo: { type: 'string' }, url: { type: 'string' } },
        required: ['repo', 'url'],
      },
    },
  },
  required: ['id'],
}

export const isText = (v: unknown): v is string => typeof v === 'string'
const isLink = (v: unknown) => isText(v) && (v.startsWith('https://claude.ai/') || v.startsWith('file:///'))
const isAbsolute = (v: unknown) => isText(v) && v.startsWith('/')
const trim = (p: string) => p.replace(/\/+$/, '')
const list = <T,>(v: unknown, keep: (x: any) => boolean): T[] | undefined =>
  Array.isArray(v) ? (v.filter(x => x && keep(x)) as T[]) : undefined

// Model input → a checked update; undefined when the id or a link is unusable.
export function parseUpdate(input: unknown): FeatureUpdate | null {
  const i = (input ?? {}) as Record<string, unknown>
  if (!Number.isInteger(i.id)) return null
  if ((i.specUrl !== undefined && !isLink(i.specUrl)) || (i.summaryUrl !== undefined && !isLink(i.summaryUrl))) return null

  const u: FeatureUpdate = { id: i.id as number }
  if (isText(i.title)) u.title = i.title
  if (isAbsolute(i.root)) u.root = trim(i.root as string)
  if (isText(i.phase) && order(i.phase as FeaturePhase) >= 0) u.phase = i.phase as FeaturePhase
  if (isText(i.specUrl)) u.specUrl = i.specUrl
  if (isText(i.summaryUrl)) u.summaryUrl = i.summaryUrl
  const skip = list<FeatureStep>(i.skip, s => STEPS.includes(s))
  if (skip) u.skip = [...new Set(skip)]
  const repos = list<FeatureRepo>(
    i.repos,
    r => isText(r.name) && isAbsolute(r.path) && isText(r.base) && (r.session === undefined || isText(r.session)),
  )
  if (repos) u.repos = repos.map(r => ({ ...r, path: trim(r.path) }))
  const ac = list<Feature['ac'][number]>(i.ac, c => isText(c.text) && ['todo', 'done', 'verified'].includes(c.status))
  if (ac) u.ac = ac
  const decisions = list<Feature['decisions'][number]>(i.decisions, d => isText(d.question))
  if (decisions) u.decisions = decisions
  const prs = list<Feature['prs'][number]>(i.prs, p => isText(p.repo) && isText(p.url) && p.url.startsWith('https://dev.azure.com/'))
  if (prs) u.prs = prs

  return u
}

// Merges an update. Moving forward past a gate needs its band button; moving back re-opens the gates after it.
export function applyUpdate(current: Feature | null, u: FeatureUpdate): { feature?: Feature; error?: string } {
  if (!current) {
    if (!u.title || !u.root) return { error: `No feature AB#${u.id} yet: start it with id, title and root.` }
    current = { id: u.id, title: u.title, root: u.root, phase: 'story', repos: [], ac: [], decisions: [], prs: [], approvals: {} }
  }

  const { phase: want = current.phase, ...fields } = u
  const approvals: FeatureApprovals = { ...current.approvals }
  if (order(want) <= order('spec')) Object.assign(approvals, { spec: false, plan: false, push: false })
  else if (order(want) <= order('plan')) Object.assign(approvals, { plan: false, push: false })
  else if (order(want) <= order('build')) approvals.push = false

  // Only a step back resets; standing still or moving on keeps what was approved.
  const kept = order(want) < order(current.phase) ? approvals : current.approvals
  const steps = { skip: fields.skip ?? current.skip }
  const needs = [
    order(want) >= order('plan') && !kept.spec && !skips(steps, 'spec') ? 'Approve spec' : '',
    order(want) >= order('build') && !kept.plan ? buildGate(steps) : '',
    order(want) >= order('pr') && !kept.push ? 'Commit & PR' : '',
  ].filter(Boolean)
  const phase = needs.length ? current.phase : want
  const error = needs.length
    ? `Still in ${labelOf(current.phase)}: ${labelOf(want)} needs ${needs.join(' and ')} pressed in the band.`
    : undefined

  return { feature: { ...current, ...fields, id: current.id, phase, approvals: kept }, error }
}

// A file in the `.midas/` of the workspace or of a repo directly in it, the home repo included: task folders, docs, the
// change summary. A path with `.` or `..` segments never counts, so `<repo>/.midas/../src` can't slip past the gate.
export function isMidasFile(root: string, path: string) {
  const segments = path.slice(root.length + 1).split('/')
  if (segments.some(s => s === '' || s === '.' || s === '..')) return false

  const at = segments.indexOf('.midas')
  return (at === 0 || at === 1) && at < segments.length - 1
}

export function editBlock(f: Feature | null, path: string): { reason?: string; repo?: FeatureRepo } {
  if (!f || f.phase === 'done' || !path.startsWith(`${f.root}/`) || isMidasFile(f.root, path)) return {}
  const needs = goAheadNeeds(f)
  if (needs.length) return { reason: `AB#${f.id} is in ${labelOf(f.phase)}: code waits for ${needs.join(' and ')} in the band.` }

  const repo = f.repos.find(r => path.startsWith(`${r.path}/`))
  if (!repo) {
    return {
      reason: `${path} is outside the planned repos of AB#${f.id}. Ask the user; if they agree, add the repo with feature_status, then edit.`,
    }
  }
  if (repo.session) {
    return { reason: `${repo.name}'s code changes run in its sub-session ${repo.session}: send the change there with SendMessage.` }
  }

  return { repo }
}

export const baseBranchReason = (repo: FeatureRepo, branch: string) =>
  branch && (branch === repo.base || PROTECTED.includes(branch))
    ? `${repo.name} is on ${branch}. Create the feature branch first.`
    : undefined

// `git commit` / `git push` (global options like -C may come first), or `az repos pr create`.
// Matched at the subcommand, so `git log -- src/commit.ts` still runs.
export const GATED = /\bgit(?:\s+(?:-[Cc]\s+\S+|--[\w-]+(?:=\S+)?))*\s+(?:commit|push)\b|\baz\s+repos\s+pr\s+create\b/

const shipBlocked = (f: Feature | null) => f !== null && f.phase !== 'done' && !f.approvals.push
const shipReason = (f: Feature) =>
  `Commits, pushes and pull requests for AB#${f.id} wait for Commit & PR in the band: the user reviews the uncommitted changes first.`

const SEGMENTS = /&&|\|\||;|\||\n/
const tokensOf = (segment: string) => segment.trim().match(/"[^"]*"|'[^']*'|\S+/g) ?? []

// Commands that can throw away uncommitted work: git ones are refused, `rm -r` inside the workspace is put to the user.
export function destructiveOp(command: string, root: string): { op: string; isAsked?: boolean } | undefined {
  for (const segment of command.split(SEGMENTS)) {
    const t = tokensOf(segment)

    if (t[0] === 'git') {
      let i = 1
      while (i < t.length && t[i]!.startsWith('-')) i += t[i] === '-C' || t[i] === '-c' ? 2 : 1
      const [sub, ...args] = t.slice(i)
      const has = (...flags: string[]) => args.some(a => flags.includes(a))

      if (sub === 'stash' && !['list', 'show'].includes(args[0] ?? '')) return { op: 'git stash' }
      if (sub === 'reset' && has('--hard')) return { op: 'git reset --hard' }
      if (sub === 'checkout' && has('--', '.')) return { op: 'git checkout of files' }
      if (sub === 'restore' && !(has('--staged', '-S') && !has('--worktree', '-W'))) return { op: 'git restore' }
      if (sub === 'clean' && args.some(a => a === '--force' || /^-[a-zA-Z]*f/.test(a))) return { op: 'git clean' }
      if (sub === 'push' && args.some(a => a === '-f' || a.startsWith('--force'))) return { op: 'git push --force' }
      if (sub === 'branch' && has('-D')) return { op: 'git branch -D' }
    }

    if (t[0] === 'rm' && t.slice(1).some(a => /^-[a-zA-Z]*[rR]/.test(a) || a === '--recursive')) {
      const targets = t.slice(1).filter(a => !a.startsWith('-'))
      if (targets.some(p => !p.startsWith('/') || p === root || p.startsWith(`${root}/`))) return { op: 'rm -r', isAsked: true }
    }
  }

  return undefined
}

export function reminderText(f: Feature): string {
  const passed = (isOn?: boolean) => (isOn ? 'passed' : 'not yet')
  const delegated = f.repos.filter(r => r.session).map(r => `${r.name} → ${r.session}`)
  const gates = [
    ...(skips(f, 'spec') ? [] : [`Approve spec ${passed(f.approvals.spec)}`]),
    `${buildGate(f)} ${passed(f.approvals.plan)}`,
    `Commit & PR ${passed(f.approvals.push)}`,
  ]
  return [
    `An /implement run is in progress: AB#${f.id} "${f.title}", phase ${labelOf(f.phase)}.`,
    `Gates: ${gates.join(', ')}. Only the user's band buttons pass them; changes stay uncommitted until Commit & PR.`,
    ...(f.skip?.length ? [`Steps the user left out: ${f.skip.join(', ')}.`] : []),
    ...(delegated.length ? [`Code changes run in sub-sessions (${delegated.join(', ')}): send work to them with SendMessage.`] : []),
    `If the /agentic-midas:implement skill's instructions are no longer in your context (after compaction, for example), invoke that skill again with ${f.id} before going on, and call feature_status with the id to reload the saved state.`,
  ].join('\n')
}

// The system prompt section that keeps a feature in view after compaction; none when no feature is in progress.
export async function featureSection($: EngineInterface) {
  const f = await read($, feature)
  if (!f || f.phase === 'done') return []

  return [{ id: 'agentic-midas:feature', text: reminderText(f), scope: 'session' as const }]
}

// A spec or plan the user left out isn't drawn.
export const trackerText = (f: Pick<Feature, 'phase' | 'skip'>) =>
  PHASES.slice(0, -1)
    .filter(([k]) => !(k === 'spec' || k === 'plan') || !skips(f, k))
    .map(([k, label]) => (order(k) < order(f.phase) ? `${label} ✓` : k === f.phase ? `${label} ●` : label))
    .join(' › ')

// The tracker in a few cells, for a narrow band: `Build 4/6`.
export function trackerShort(f: Pick<Feature, 'phase' | 'skip'>) {
  const steps = PHASES.slice(0, -1).filter(([k]) => !(k === 'spec' || k === 'plan') || !skips(f, k))
  const at = steps.findIndex(([k]) => k === f.phase)
  return at < 0 ? labelOf(f.phase) : `${steps[at]![1]} ${at + 1}/${steps.length}`
}

// Repo names without the dotted prefix they all share, so `BigChange.JobFinance` and `BigChange.MFE.Suite` read
// `JobFinance` and `MFE.Suite`. A lone repo keeps its name.
export function shortNames(names: readonly string[]): string[] {
  const parts = names.map(n => n.split('.'))
  let shared = 0
  while (parts.length > 1 && parts.every(p => p.length > shared + 1 && p[shared] === parts[0]![shared])) shared++
  return parts.map(p => p.slice(shared).join('.'))
}

// The branch most repos are on: the run's branch, drawn once rather than on every row.
export function runBranch(snaps: readonly RepoGit[]): string {
  const counts = new Map<string, number>()
  for (const s of snaps) if (s.branch) counts.set(s.branch, (counts.get(s.branch) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
}

// One repo's row after its name. A warning when it is off the run's branch, on its base with changes, or its tests failed.
export function repoState(s: RepoGit, repo: FeatureRepo | undefined, branch: string): { text: string; isWarning: boolean } {
  const isOffBranch = s.branch !== '' && s.branch !== branch
  const isOnBase = s.branch !== '' && (s.branch === repo?.base || PROTECTED.includes(s.branch))
  const parts = [
    ...(s.branch ? (isOffBranch ? [`on ${s.branch}`] : []) : ['folder not found']),
    s.changed ? `${s.changed} changed` : 'no changes',
    ...(s.ahead ? [`${s.ahead} ahead`] : []),
    ...(repo?.tests ? [`tests ${repo.tests}`] : []),
  ]

  return { text: parts.join(' · '), isWarning: isOffBranch || !s.branch || (isOnBase && s.changed > 0) || repo?.tests === 'failed' }
}

export function statusText(f: Feature, snaps: readonly RepoGit[]): string {
  const parts = [`AB#${f.id}`, labelOf(f.phase)]
  if (f.repos.length) parts.push(`${snaps.filter(s => s.changed || s.ahead).length}/${f.repos.length} repos changed`)
  if (f.ac.length) parts.push(`${f.ac.filter(c => c.status !== 'todo').length}/${f.ac.length} AC`)
  const waiting = f.decisions.filter(d => !d.choice).length
  if (waiting) parts.push(`${waiting} waiting`)

  return parts.join(' · ')
}

const linksOf = (f: Feature) => {
  const names = shortNames(f.prs.map(p => p.repo))
  return [
    ...(f.specUrl ? [{ href: f.specUrl, label: 'Spec' }] : []),
    ...(f.summaryUrl ? [{ href: f.summaryUrl, label: 'Summary' }] : []),
    ...f.prs.map((p, i) => ({ href: p.url, label: `PR ${names[i]}` })),
  ]
}

export function paneMarkdown(f: Feature, snaps: readonly RepoGit[], files: Record<string, string[]>): string {
  const out = [`### [AB#${f.id}](${ITEM_URL}${f.id}) ${f.title}`, trackerText(f)]
  const links = linksOf(f).map(l => `[${l.label}](${l.href})`)
  if (links.length) out.push(links.join(' · '))

  if (f.repos.length) {
    const rows = f.repos.map(r => {
      const s = snaps.find(x => x.name === r.name)
      return `| ${r.name} | ${s?.branch || '?'} | ${r.base} | ${s?.changed ?? 0} | ${s?.ahead ?? 0} | ${r.tests ?? '–'} |`
    })
    out.push(['#### Repos', '', '| Repo | Branch | Base | Changed | Ahead | Tests |', '|---|---|---|---|---|---|', ...rows].join('\n'))
  }

  const edited = Object.entries(files)
  if (edited.length) {
    out.push(['#### Edited this session', '', ...edited.map(([repo, paths]) => `- **${repo}**: ${paths.map(p => `\`${p}\``).join(', ')}`)].join('\n'))
  }

  if (f.ac.length) {
    const lines = f.ac.map(c => `- [${c.status === 'todo' ? ' ' : 'x'}] ${c.text}${c.status === 'verified' ? ' · verified' : ''}${c.evidence ? ` — ${c.evidence}` : ''}`)
    out.push(['#### Acceptance criteria', '', ...lines].join('\n'))
  }

  const waiting = f.decisions.filter(d => !d.choice)
  const made = f.decisions.filter(d => d.choice)
  if (waiting.length) out.push(['#### Decisions waiting', '', ...waiting.map(d => `- ${d.question}`)].join('\n'))
  if (made.length) {
    const lines = made.map(d => `- ${d.question} → **${d.choice}**${d.by ? ` (${d.by})` : ''}${d.why ? `: ${d.why}` : ''}`)
    out.push(['#### Decisions made', '', ...lines].join('\n'))
  }

  return out.join('\n\n')
}

function say($: EngineInterface, text: string) {
  void $.prompt.submit({ text, asUser: true })
}

async function snapshot($: EngineInterface, repo: FeatureRepo): Promise<RepoGit> {
  const run = async (...args: string[]) => {
    try {
      const r = await $.process.run(['git', '--no-optional-locks', ...args], { cwd: repo.path })
      return r.exitCode === 0 ? r.stdout.trim() : ''
    } catch {
      return ''
    }
  }
  const [branch, status, ahead] = await Promise.all([
    run('rev-parse', '--abbrev-ref', 'HEAD'),
    run('status', '--porcelain'),
    run('rev-list', '--count', `origin/${repo.base}..HEAD`),
  ])

  return { name: repo.name, branch, changed: status ? status.split('\n').length : 0, ahead: Number(ahead) || 0 }
}

async function refresh($: EngineInterface) {
  const f = await read($, feature)
  if (!f) return $.ui.status(undefined)

  const snaps = await Promise.all(f.repos.map(r => snapshot($, r)))
  await update($, git, () => snaps)
  $.ui.status(statusText(f, snaps))
}

async function save($: EngineInterface, f: Feature) {
  await update($, feature, () => f)
  await $.store.set(storeKey(f.id), f)
  await refresh($)
}

async function approve($: EngineInterface, gate: keyof FeatureApprovals, text: string) {
  const active = await read($, feature)
  const f = active && ((await load($, active.id)) ?? active)
  if (!f) return

  await save($, { ...f, approvals: { ...f.approvals, [gate]: true } })
  say($, text)
}

async function close($: EngineInterface, isDone: boolean) {
  const f = await read($, feature)
  if (!f) return

  if (isDone) await $.store.delete(storeKey(f.id))
  else {
    // A paused feature no longer belongs to this session, so a resume doesn't bring it back.
    const { owner: _, ...paused } = (await load($, f.id)) ?? f
    await $.store.set(storeKey(f.id), paused)
    $.ui.toast(`Paused AB#${f.id}. /agentic-midas:implement ${f.id} picks it up again.`)
  }
  await $.session
    .id()
    .then(me => $.store.set(pointerKey(me), 0))
    .catch(() => undefined)
  await update($, feature, () => null)
  await update($, touched, () => ({}))
  $.ui.status(undefined)
}

export const pathOf = (input: unknown) => {
  const i = (input ?? {}) as { file_path?: unknown; notebook_path?: unknown }
  return isText(i.file_path) ? i.file_path : isText(i.notebook_path) ? i.notebook_path : ''
}

type Gate = { key: string; label: string; approval: keyof FeatureApprovals; text: string }

export function gateOf(f: Feature): Gate | undefined {
  if (f.phase === 'spec' && f.specUrl && !f.approvals.spec) return { key: 'approve-spec', label: 'Approve spec', approval: 'spec', text: APPROVE_SPEC }
  if (f.phase === 'plan' && !f.approvals.plan && !skips(f, 'plan')) return { key: 'approve-plan', label: 'Approve plan', approval: 'plan', text: APPROVE_PLAN }
  // Without a plan, the go-ahead shows once the repos to change are recorded, so the user sees them before pressing it.
  const isSpecPassed = f.approvals.spec || skips(f, 'spec')
  if (skips(f, 'plan') && order(f.phase) < order('build') && f.repos.length && isSpecPassed && !f.approvals.plan) {
    return { key: 'start-build', label: 'Start build', approval: 'plan', text: START_BUILD }
  }
  if (f.phase === 'review' && (f.summaryUrl || skips(f, 'summary')) && !f.approvals.push) return { key: 'ship', label: 'Commit & PR', approval: 'push', text: SHIP }
  return undefined
}

// The buttons the band and the pane share: decisions waiting, Action comments and the current gate.
function actionsOf($: EngineInterface, f: Feature) {
  const waiting = f.decisions.filter(d => !d.choice).length
  const canComment = (f.phase === 'spec' || f.phase === 'plan') && f.specUrl !== undefined
  const gate = gateOf(f)

  return [
    ...(waiting ? [{ key: 'decisions', label: `${waiting} decision${waiting === 1 ? '' : 's'} waiting`, isPrimary: false, onPress: () => say($, DECISIONS) }] : []),
    ...(canComment ? [{ key: 'action', label: 'Action comments', isPrimary: false, onPress: () => say($, ACTION_SPEC) }] : []),
    ...(gate ? [{ key: gate.key, label: gate.label, isPrimary: true, onPress: () => approve($, gate.approval, gate.text) }] : []),
  ]
}

const REFRESH_MS = 15_000

// Sub-sessions change the repos and other sessions may pass a gate, so neither this band nor a sub-session's waits for a command here.
async function tick($: EngineInterface) {
  const f = await read($, feature)
  if (!f) {
    if (await parentFeature($)) $.ui.invalidate('ui.render')
    return
  }

  const saved = await load($, f.id)
  if (saved && JSON.stringify(saved) !== JSON.stringify(f)) await update($, feature, () => saved)
  if (order(f.phase) >= order('build') && f.phase !== 'done') await refresh($)
}

// The id of the last feature_status call in a conversation, as `$.session.messages({ as: 'api' })` gives it.
export function lastFeatureCall(messages: unknown): number | undefined {
  if (!Array.isArray(messages)) return undefined
  for (const m of [...messages].reverse()) {
    const blocks: unknown[] = Array.isArray(m?.content) ? m.content : []
    for (const b of [...blocks].reverse()) {
      const use = b as { type?: unknown; name?: unknown; input?: { id?: unknown } }
      if (use?.type === 'tool_use' && use.name === FEATURE_TOOL && Number.isInteger(use.input?.id)) return use.input!.id as number
    }
  }
  return undefined
}

// The feature this session works on: its pointer; else the owner a save recorded (state saved before pointers); else the last
// feature_status call in its own conversation, which a fork or a relocated session carries over under its new id.
async function ownFeature($: EngineInterface): Promise<Feature | null> {
  const me = await $.session.id()
  const pointed = await $.store.get(pointerKey(me))
  if (typeof pointed === 'number') return pointed ? load($, pointed) : null

  for (const key of (await $.store.keys()).filter(k => k.startsWith('feature:'))) {
    const f = (await $.store.get(key)) as Feature | undefined
    if (f?.owner === me) return f
  }

  const id = lastFeatureCall(await $.session.messages({ as: 'api', last: 2000 }).catch(() => undefined))
  return id === undefined ? null : load($, id)
}

// Called from register.tsx's session.start: the feature atom lives only as long as the session's process, so a resumed session takes its feature back from the store.
export async function resumeFeature($: EngineInterface) {
  try {
    const f = await ownFeature($)
    if (f) {
      await update($, feature, () => f)
      await refresh($)
    }
  } catch {}

  try {
    $.clock.every(REFRESH_MS, () => void tick($).catch(() => undefined))
  } catch {}
}

// Phones draw no band, only panes: the pane carries the buttons there.
async function openPane($: EngineInterface, f: Feature) {
  await $.ui.open({ id: PANE, title: `AB#${f.id}` }).catch(() => undefined)
}

async function isOnPhone($: EngineInterface) {
  return (await $.session.surfaces().catch((): string[] => [])).includes('mobile')
}

// Registered from register.tsx's one session.start hook.
export const FEATURE_TOOL_SPEC = {
  name: 'feature_status',
  description:
    "Record an /implement run's state: phase, the steps the user left out, spec and summary links, planned repos, acceptance criteria, decisions, PRs. Send the id plus what changed (lists replace). The id alone returns the saved state, to resume. Phases past a gate need the user's band button; edits outside the planned repos, and commits, pushes and PRs before Commit & PR, are refused.",
  inputSchema: SCHEMA,
}

export function registerFeature(on: On) {
  // Recording state only draws the band.
  on('tool.check', { tool: FEATURE_TOOL }, () => ({ decision: 'allow' }))

  on('tool.call', { tool: FEATURE_TOOL }, async ($, e) => {
    const u = parseUpdate(e)
    if (!u) return { result: 'Not saved: an integer id is required, and links must be https://claude.ai/ or file:///.', isError: true }

    const active = await read($, feature)
    const current = (await load($, u.id)) ?? (active?.id === u.id ? active : null)
    const { feature: f, error } = applyUpdate(current, u)
    if (!f) return { result: error ?? 'Not saved.', isError: true }

    // The session that records it owns it: a resume of this session restores its band.
    const me = await $.session.id().catch(() => undefined)
    await save($, { ...f, owner: me })
    if (me) await $.store.set(pointerKey(me), f.id).catch(() => undefined)
    if (current?.phase !== f.phase || active?.id !== f.id) $.ui.toast(`AB#${f.id}: ${labelOf(f.phase)}`)
    const gate = gateOf(f)
    if (gate && gate.key !== (current && gateOf(current))?.key && (await isOnPhone($))) await openPane($, f)

    const state = JSON.stringify({ ...f, git: await read($, git) })
    return error ? { result: `${error}\n\n${state}`, isError: true } : { result: state }
  })

  on('tool.check', { tool: EDIT_TOOLS }, async ($, e, next) => {
    const { reason, repo } = editBlock(await read($, feature), pathOf(e.input))
    const why = reason ?? (repo ? baseBranchReason(repo, (await snapshot($, repo)).branch) : undefined)

    return why ? { decision: 'deny', reason: why } : next(e)
  })

  // Subagents' calls come through here too, and a sub-session's, against the feature it works for.
  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const f = (await read($, feature)) ?? (await parentFeature($))?.f ?? null
    const command = (e.input as { command?: unknown } | undefined)?.command
    if (!f || f.phase === 'done' || !isText(command)) return next(e)

    const destructive = destructiveOp(command, f.root)
    if (destructive?.isAsked) {
      return { decision: 'ask', reason: `${destructive.op} inside the workspace can delete AB#${f.id}'s unreviewed work.` }
    }
    if (destructive) {
      return {
        decision: 'deny',
        reason: `${destructive.op} could throw away AB#${f.id}'s uncommitted, unreviewed changes. If the user really wants it, they run it themselves.`,
      }
    }

    return shipBlocked(f) && GATED.test(command) ? { decision: 'deny', reason: shipReason(f) } : next(e)
  })

  // A sub-session's call too, against the feature it works for.
  on('tool.check', { tool: /azure-devops__repo_pull_request_write$/ }, async ($, e, next) => {
    const f = (await read($, feature)) ?? (await parentFeature($))?.f ?? null

    return f && shipBlocked(f) ? { decision: 'deny', reason: shipReason(f) } : next(e)
  })

  // Remember what Claude edited, per planned repo.
  on('tool.call', { tool: EDIT_TOOLS }, async ($, e, next) => {
    const ran = await next(e)
    const f = await read($, feature)
    const path = pathOf(e)
    if (!f || !path || ran.deny !== undefined || ran.isError) return ran

    const repo = f.repos.find(r => path.startsWith(`${r.path}/`))
    const name = repo?.name ?? 'outside'
    const shown = repo ? path.slice(repo.path.length + 1) : path
    await update($, touched, t => ({ ...t, [name]: [...new Set([...(t[name] ?? []), shown])].slice(-30) }))
    await refresh($)

    return ran
  })

  // Branch switches and commits change the repo rows.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (await read($, feature)) await refresh($)

    return ran
  })

  // The pane is drawn on every surface, phones included, so it carries the band's buttons too.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Markdown, Text } = $.ui.resolve(e)
    const active = await read($, feature)
    if (!active) return <Text dimColor>No feature in progress.</Text>

    const f = (await load($, active.id)) ?? active
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          {actionsOf($, f).map(a => (
            <Button key={a.key} label={a.label} variant={a.isPrimary ? 'primary' : undefined} onPress={a.onPress} />
          ))}
        </Box>
        <Markdown text={paneMarkdown(f, await read($, git), await read($, touched))} />
      </Box>
    )
  })

  on('session.attach', { surface: 'mobile' }, async ($, e, next) => {
    const result = await next(e)
    const f = await read($, feature)
    if (f) await openPane($, f)

    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const active = await read($, feature)
    const d = await read($, draft)
    // A work item draft has the band until it is saved.
    if (e.props.hasSurvey || (d && !(d.createdId || d.updated || d.suiteUrl))) return next(e)

    const { Box, Button, Link, Text } = $.ui.resolve(e)
    const isWide = e.props.bodyColumns >= 110
    const tracker = (f: Feature) => (isWide ? trackerText(f) : trackerShort(f))
    const itemLink = (f: Feature) => (
      <Box flexShrink={0}>
        <Link href={`${ITEM_URL}${f.id}`} label={`AB#${f.id} ↗`} />
      </Box>
    )
    // Links wrap whole onto the next line rather than breaking inside a label.
    const links = (f: Feature) =>
      linksOf(f).length
        ? [
            <Box flexDirection="row" flexWrap="wrap" columnGap={2} flexGrow={1} flexShrink={1} minWidth={0}>
              {linksOf(f).map((l, i) => (
                <Box key={`link-${i}`} flexShrink={0}>
                  <Link href={l.href} label={l.label} />
                </Box>
              ))}
            </Box>,
          ]
        : []

    // A sub-session shows which item and repo it builds, read-only: the gates are passed in the orchestrating session.
    if (!active) {
      const parent = await parentFeature($)
      if (!parent) return next(e)

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" gap={1}>
            {itemLink(parent.f)}
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Text wrap="truncate">
                <Text bold>{parent.repo.name}</Text> for {parent.f.title}
              </Text>
            </Box>
          </Box>
          <Box flexDirection="row" alignItems="flex-start" gap={2}>
            <Box flexShrink={0}>
              <Text dimColor>{tracker(parent.f)}</Text>
            </Box>
            {links(parent.f)}
          </Box>
        </Box>
      )
    }

    const f = (await load($, active.id)) ?? active
    const isDone = f.phase === 'done'
    const buttons = e.props.isWorking
      ? [<Text dimColor>Claude is working…</Text>]
      : [
          ...(isDone ? [] : actionsOf($, f)).map(a => (
            <Button key={a.key} label={a.label} variant={a.isPrimary ? 'primary' : undefined} onPress={a.onPress} />
          )),
          ...(isDone ? [] : [<Button key="details" label="Details" plain onPress={() => $.ui.open({ id: PANE, title: `AB#${f.id}` })} />]),
          <Button key="close" label={isDone ? 'Dismiss' : 'Pause'} plain onPress={() => close($, isDone)} />,
        ]

    // Repo rows matter while code changes: before Build they sit on their base, once done they have moved on.
    const snaps = ['build', 'review', 'pr'].includes(f.phase) ? await read($, git) : []
    const branch = runBranch(snaps)
    const names = shortNames(snaps.map(s => s.name))
    const nameWidth = Math.max(0, ...names.map(n => n.length)) + 2
    // Two rows above the repos and one for the branch; repos that don't fit give their last row to a `+n more` line.
    const room = Math.max(0, e.props.maxRows - 3)
    const fits = snaps.length <= room ? snaps.length : Math.max(0, room - 1)
    const hidden = snaps.length - fits

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" alignItems="center" gap={1}>
          {itemLink(f)}
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Text bold wrap="truncate">
              {f.title}
            </Text>
          </Box>
          <Box flexDirection="row" alignItems="center" gap={1} flexShrink={0}>
            {buttons}
          </Box>
        </Box>
        <Box flexDirection="row" alignItems="flex-start" gap={2}>
          <Box flexShrink={0}>
            <Text dimColor>{isDone ? 'Done ✓' : tracker(f)}</Text>
          </Box>
          {links(f)}
        </Box>
        {snaps.length && room
          ? [
              <Text dimColor wrap="truncate">
                {branch ? `Branch ${branch}` : 'No branch yet'}
              </Text>,
            ]
          : []}
        {snaps.slice(0, fits).map((s, i) => {
          const state = repoState(s, f.repos.find(r => r.name === s.name), branch)
          return (
            <Box key={`repo-${s.name}`} flexDirection="row">
              <Box width={nameWidth} flexShrink={0}>
                <Text bold wrap="truncate">
                  {names[i]}
                </Text>
              </Box>
              <Box flexGrow={1} flexShrink={1} minWidth={0}>
                <Text color={state.isWarning ? 'warning' : undefined} dimColor={!state.isWarning} wrap="truncate">
                  {state.text}
                </Text>
              </Box>
            </Box>
          )
        })}
        {hidden ? [<Text dimColor>{`+${hidden} more repos in Details`}</Text>] : []}
      </Box>
    )
  })
}
