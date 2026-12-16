// The review queue for /review-watch: the pull requests linked to Midas items in the Reviewing column of the
// Midas Stories board that are waiting for the user's review. Never the user's own work: a pull request they
// opened, or one linked to any work item assigned to them. When that can't be told, the pull request is left out.
// Usage:
//   node queue.mjs                        prints the queue as JSON
//   node queue.mjs start                  starts the state, so the next run is no longer a first run
//   node queue.mjs done <pr id> <commit>  records that the pull request was reviewed (or seen) at that commit
// The state (pull request id -> commit reviewed) lives in ~/.config/agentic-midas/review-watch.json, or REVIEW_WATCH_STATE.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const ORG = 'https://dev.azure.com/bigchange'
const PROJECT = 'BigChange'
const AREA = 'BigChange\\Finance\\Midas'
const COLUMN_FIELD = 'WEF_36778208447642C48B0A0F72C104A5C5_Kanban.Column'
const COLUMN = 'Reviewing'
const PARALLEL = 6
const AZ_TIMEOUT_MS = 60_000
const AZ_TRIES = 2
const STATE = process.env.REVIEW_WATCH_STATE || join(homedir(), '.config', 'agentic-midas', 'review-watch.json')
const PR_LINK = /^vstfs:\/\/\/Git\/PullRequestId\/.*%2f(\d+)$/i
const COMMIT = /^[0-9a-f]{7,40}$/i

const sameText = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
const isKnown = identity => Boolean(identity?.id || identity?.uniqueName)

// An ADO identity is the user's when its id matches, or its unique name does (ignoring case).
function isMe(identity, me) {
  if (!identity) return false
  return (Boolean(identity.id) && identity.id === me.id) || sameText(identity.uniqueName, me.uniqueName)
}

export function prIdsOf(relations = []) {
  const ids = relations
    .filter(r => r?.attributes?.name === 'Pull Request')
    .map(r => PR_LINK.exec(r.url ?? '')?.[1])
    .filter(Boolean)
    .map(Number)

  return [...new Set(ids)]
}

// The first reason that keeps a pull request out of the queue, or undefined when it's waiting for the user.
// Ownership comes first, and anything unknown about it keeps the pull request out.
function openReason(pr, items, me) {
  if (!isKnown(pr.createdBy) || !Array.isArray(pr.linkedAssignees)) return 'unknown-owner'
  if (isMe(pr.createdBy, me)) return 'own-pr'
  if ([...items.map(i => i.assignedTo), ...pr.linkedAssignees].some(a => isMe(a, me))) return 'own-item'
  if (pr.status !== 'active') return 'not-active'
  if (pr.isDraft) return 'draft'
  return undefined
}

function skipReason(pr, items, me, reviewed) {
  const open = openReason(pr, items, me)
  if (open) return open
  if (!pr.commit) return 'no-commit'
  if (reviewed[pr.id] === pr.commit) return 'reviewed'
  if (!(pr.id in reviewed) && pr.reviewers.some(r => isMe(r, me) && r.vote !== 0)) return 'voted'

  return undefined
}

function assertMe(me) {
  if (!me?.id || !me?.uniqueName) {
    throw new Error("Can't tell who you are in Azure DevOps, so your own work can't be left out. Nothing was picked.")
  }
}

// Why a review may not be posted on this pull request under --allow, or undefined when it may:
// the guard asks this before each post, so a post can't reach the user's own work whatever the model was told.
export function postBlock(pr, me) {
  assertMe(me)
  return openReason(pr, [], me)
}

// The assignees of the items a pull request is linked to; null (owner unknown) when ADO's answer isn't a list of items with fields.
export function assigneesOf(linked) {
  const isItem = w => w !== null && typeof w === 'object' && w.fields !== null && typeof w.fields === 'object'
  if (!Array.isArray(linked) || !linked.every(isItem)) return null
  return linked.map(w => identityOf(w.fields['System.AssignedTo']))
}

export function pickReviews({ me, items, prs, reviewed = {} }) {
  assertMe(me)

  const byId = new Map(prs.map(p => [p.id, p]))
  const itemsOf = id => items.filter(i => i.prIds.includes(id))
  const ids = [...new Set(items.flatMap(i => i.prIds))]
  const loaded = id => byId.has(id) && !byId.get(id).error

  const missing = ids.filter(id => !loaded(id))
    .map(id => ({ id, items: itemsOf(id).map(i => i.id), error: byId.get(id)?.error ?? 'not returned' }))
  const found = ids.filter(loaded).map(id => ({ pr: byId.get(id), items: itemsOf(id) }))
  const withReason = found.map(entry => ({ ...entry, reason: skipReason(entry.pr, entry.items, me, reviewed) }))

  return {
    review: withReason.filter(e => !e.reason).map(({ pr, items: its }) => ({ pr, items: its })),
    skipped: withReason.filter(e => e.reason),
    missing,
  }
}

export function recordReviewed(state, prId, commit) {
  return { ...state, [prId]: commit }
}

export function checkState(state) {
  const isMap = state !== null && typeof state === 'object' && !Array.isArray(state)
  if (!isMap || !Object.values(state).every(c => typeof c === 'string')) {
    throw new Error(`The review-watch state ${STATE} isn't a map of pull request ids to commits. Fix or delete it.`)
  }
  return state
}

// --- Azure DevOps (az CLI) ---

const run = promisify(execFile)

async function azRaw(args) {
  let lastError
  for (let attempt = 1; attempt <= AZ_TRIES; attempt++) {
    try {
      const { stdout } = await run('az', args, { maxBuffer: 32 * 1024 * 1024, timeout: AZ_TIMEOUT_MS })
      return stdout
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(`az ${args.slice(0, 3).join(' ')} failed: ${(lastError.stderr || lastError.message || '').trim()}`)
}

const az = async (...args) => JSON.parse(await azRaw([...args, '--org', ORG, '-o', 'json']))

// Runs fn over values, a few at a time; a failure becomes { error } instead of stopping the rest.
async function inBatches(values, fn) {
  const results = []
  for (let i = 0; i < values.length; i += PARALLEL) {
    const batch = values.slice(i, i + PARALLEL)
    results.push(...(await Promise.all(batch.map(v => fn(v).catch(error => ({ id: v, error: String(error.message ?? error) }))))))
  }
  return results
}

const identityOf = i => (i ? { id: i.id ?? null, uniqueName: i.uniqueName ?? null } : null)

// The user as ADO knows them: the az login, confirmed by a pull request ADO says they opened.
async function whoAmI() {
  const login = (await azRaw(['account', 'show', '--query', 'user.name', '-o', 'tsv'])).trim()
  const mine = await az('repos', 'pr', 'list', '--project', PROJECT, '--creator', login, '--status', 'all', '--top', '1')
  const me = identityOf(mine[0]?.createdBy)
  if (!me?.id) {
    throw new Error(`Can't confirm your Azure DevOps identity for ${login}: ADO returned no pull request you opened. Nothing was picked.`)
  }
  return me
}

async function reviewingItems() {
  const wiql = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = '${PROJECT}' AND [System.AreaPath] UNDER '${AREA}' AND [${COLUMN_FIELD}] = '${COLUMN}'`
  const rows = await az('boards', 'query', '--project', PROJECT, '--wiql', wiql)
  const loaded = await inBatches(rows.map(r => r.id), id => az('boards', 'work-item', 'show', '--id', String(id), '--expand', 'relations'))

  // An item that didn't load could be the user's: stop rather than guess.
  const failed = loaded.filter(w => w.error)
  if (failed.length) {
    throw new Error(`Couldn't load items in Reviewing (${failed.map(f => `#${f.id}: ${f.error}`).join('; ')}). Nothing was picked.`)
  }

  return loaded.map(w => ({
    id: w.id,
    title: w.fields['System.Title'],
    assignedTo: identityOf(w.fields['System.AssignedTo']),
    prIds: prIdsOf(w.relations),
  }))
}

async function loadPr(id) {
  const p = await az('repos', 'pr', 'show', '--id', String(id))
  // Every item the pull request is linked to, in any column; null when ADO doesn't say.
  const linked = await az('repos', 'pr', 'work-item', 'list', '--id', String(id)).catch(() => null)

  return {
    id: p.pullRequestId,
    title: p.title,
    repo: p.repository.name,
    status: p.status,
    isDraft: p.isDraft,
    createdBy: identityOf(p.createdBy),
    commit: p.lastMergeSourceCommit?.commitId ?? null,
    reviewers: (p.reviewers ?? []).map(r => ({ ...identityOf(r), vote: r.vote })),
    linkedAssignees: assigneesOf(linked),
    url: `${ORG}/${PROJECT}/_git/${encodeURIComponent(p.repository.name)}/pullrequest/${p.pullRequestId}`,
  }
}

function readState() {
  try {
    return checkState(JSON.parse(readFileSync(STATE, 'utf8')))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw new Error(`Can't read the review-watch state ${STATE}: ${error.message}`)
  }
}

function writeState(state) {
  mkdirSync(dirname(STATE), { recursive: true })
  writeFileSync(`${STATE}.tmp`, `${JSON.stringify(state, null, 2)}\n`)
  renameSync(`${STATE}.tmp`, STATE)
}

async function queue() {
  const [me, items] = await Promise.all([whoAmI(), reviewingItems()])
  const prs = await inBatches([...new Set(items.flatMap(i => i.prIds))], loadPr)
  const result = pickReviews({ me, items, prs, reviewed: readState() })
  const brief = ({ pr, items: its }) => ({
    pr: { id: pr.id, title: pr.title, repo: pr.repo, createdBy: pr.createdBy.uniqueName, commit: pr.commit, url: pr.url },
    items: its.map(i => ({ id: i.id, title: i.title })),
  })

  return {
    me: me.uniqueName,
    firstRun: !existsSync(STATE),
    review: result.review.map(brief),
    skipped: result.skipped.map(s => ({ id: s.pr.id, repo: s.pr.repo, title: s.pr.title, reason: s.reason })),
    missing: result.missing,
  }
}

function start() {
  if (!existsSync(STATE)) writeState({})
  return { state: STATE }
}

async function mayPost(prId) {
  if (!/^\d+$/.test(prId ?? '')) throw new Error('Usage: node queue.mjs may-post <pull request id>')
  const [me, pr] = await Promise.all([whoAmI(), loadPr(Number(prId))])
  const reason = postBlock(pr, me)
  if (reason) throw new Error(`Not posting on !${prId}: ${reason}.`)
  return { mayPost: Number(prId) }
}

function done(prId, commit) {
  if (!/^\d+$/.test(prId ?? '') || !COMMIT.test(commit ?? '')) {
    throw new Error('Usage: node queue.mjs done <pull request id> <commit id>')
  }
  writeState(recordReviewed(readState(), Number(prId), commit))
  return { recorded: Number(prId), commit }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...args] = process.argv.slice(2)
  const commands = { done: () => done(...args), 'may-post': () => mayPost(args[0]), start, undefined: queue }
  try {
    if (!(String(command) in commands)) throw new Error(`Unknown command "${command}". Use: (none) | start | done <pr id> <commit> | may-post <pr id>`)
    console.log(JSON.stringify(await commands[String(command)](), null, 2))
  } catch (error) {
    console.error(error.message ?? error)
    process.exit(1)
  }
}
