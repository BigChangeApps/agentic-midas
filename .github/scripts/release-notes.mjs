// Builds the Slack release message for a push to main.
// Usage (in CI): node .github/scripts/release-notes.mjs <payload-out.json>
// Env: BEFORE, AFTER (push SHAs), REPO (owner/name), SLACK_CHANNEL, GITHUB_OUTPUT, FORCE.
// Writes notify=true|false to GITHUB_OUTPUT; notify is true only when the plugin version changed (or FORCE=true).
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const MANIFEST = '.claude-plugin/plugin.json'
const MARKETPLACE = 'agentic-midas'
const REC = '\x1e'
const SEP = '\x1f'
const ZERO_SHA = /^0+$/
const SECTION_LIMIT = 3000
const MORE_RESERVE = 20
const MERGE_PR = /^Merge pull request #(\d+) from \S+?\/(.+)$/
const SQUASH_PR = /^(.*) \(#(\d+)\)$/
const BRANCH_MERGE = /^Merge (remote-tracking )?branch /
const TYPE_PREFIX = /^(\w+)(\([^)]*\))?!?:\s*/

export const escapeMrkdwn = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function versionOf(json) {
  try {
    return JSON.parse(json).version ?? null
  } catch {
    return null
  }
}

export const resolveBase = (before, after) => (!before || ZERO_SHA.test(before) ? `${after}^1` : before)

function parseCommit(record) {
  const [sha, subject = '', body = ''] = record.split(SEP)
  const merge = subject.match(MERGE_PR)
  if (merge) {
    const firstLine = body.trim().split('\n')[0].trim()
    return { sha, pr: Number(merge[1]), title: firstLine || merge[2] }
  }
  if (BRANCH_MERGE.test(subject)) return null
  const squash = subject.match(SQUASH_PR)
  if (squash) return { sha, pr: Number(squash[2]), title: squash[1] }
  return { sha, pr: null, title: subject }
}

// raw: `git log --first-parent --format=%H%x1f%s%x1f%b%x1e`
export const parseLog = raw =>
  raw.split(REC).map(r => r.replace(/^\n+/, '')).filter(Boolean).map(parseCommit).filter(Boolean)

const capitalise = s => s.charAt(0).toUpperCase() + s.slice(1)

export function groupChanges(changes) {
  const groups = { new: [], fixes: [], other: [] }
  for (const change of changes) {
    const type = (change.title.match(TYPE_PREFIX)?.[1] ?? '').toLowerCase()
    const title = capitalise(change.title.replace(TYPE_PREFIX, ''))
    const key = type === 'feat' ? 'new' : type === 'fix' ? 'fixes' : 'other'
    groups[key] = [...groups[key], { ...change, title }]
  }
  return groups
}

function changeLine(change, repo) {
  const link = change.pr
    ? `<https://github.com/${repo}/pull/${change.pr}|#${change.pr}>`
    : `<https://github.com/${repo}/commit/${change.sha}|${change.sha.slice(0, 7)}>`
  return `• ${escapeMrkdwn(change.title)} (${link})`
}

// Fits the lines under Slack's section limit, ending with how many were left out.
function fitSection(heading, lines) {
  const kept = []
  let length = heading.length
  for (const [i, line] of lines.entries()) {
    const reserve = i < lines.length - 1 ? MORE_RESERVE : 0
    if (length + line.length + 1 + reserve > SECTION_LIMIT) {
      kept.push(`…and ${lines.length - i} more`)
      break
    }
    kept.push(line)
    length += line.length + 1
  }
  return `${heading}\n${kept.join('\n')}`
}

const section = text => ({ type: 'section', text: { type: 'mrkdwn', text } })

function howToBlocks(name, repo) {
  const update = [
    '*Update an installed copy*, then restart Claude Code:',
    '```',
    `claude plugin marketplace update ${MARKETPLACE}`,
    `claude plugin update ${name}@${MARKETPLACE}`,
    '```',
    '_Or in a session: `/plugin` → Marketplaces → update, then Installed → update._',
  ].join('\n')
  const install = [
    '*Not installed yet?*',
    '```',
    `claude plugin marketplace add ${repo}`,
    `claude plugin install ${name}@${MARKETPLACE}`,
    '```',
  ].join('\n')
  return [section(update), section(install)]
}

// Shown as the sender instead of the Slack app's own name (needs chat:write.customize).
export const SENDER = 'Agentic Midas'

// The title, spelled in the workspace's yellow letter emoji (:alphabet-yellow-a: ...).
export const emojiWord = word => [...word.toLowerCase()].map(c => `:alphabet-yellow-${c}:`).join('')
const TITLE = `${emojiWord('agentic')}   ${emojiWord('midas')}`

export function buildPayload({ name, channel, version, previousVersion, repo, base, head, changes }) {
  const compareUrl = `https://github.com/${repo}/compare/${base}...${head}`
  const groups = groupChanges(changes)
  const changeSections = [
    ['*New*', groups.new],
    ['*Fixes*', groups.fixes],
    ['*Other changes*', groups.other],
  ]
    .filter(([, list]) => list.length)
    .map(([heading, list]) => section(fitSection(heading, list.map(c => changeLine(c, repo)))))
  const bump = previousVersion ? `${previousVersion} → ${version}` : version

  return {
    channel,
    username: SENDER,
    text: `${name} ${version} is out`,
    unfurl_links: false,
    unfurl_media: false,
    blocks: [
      section(TITLE),
      section(`*${name} ${version} is out* :rocket:`),
      { type: 'context', elements: [{ type: 'mrkdwn', text: `${bump} · <${compareUrl}|all changes>` }] },
      ...(changeSections.length ? changeSections : [section(`See the compare view for <${compareUrl}|what changed>.`)]),
      { type: 'divider' },
      ...howToBlocks(name, repo),
    ],
  }
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })

function showVersion(rev) {
  try {
    return versionOf(git('show', `${rev}:${MANIFEST}`))
  } catch {
    return null
  }
}

function main(outPath) {
  const { BEFORE, AFTER, REPO, SLACK_CHANNEL, GITHUB_OUTPUT, FORCE } = process.env
  if (!outPath || !AFTER || !REPO || !SLACK_CHANNEL) {
    throw new Error('Need <payload-out.json> and AFTER, REPO, SLACK_CHANNEL in the environment')
  }
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'))
  const version = manifest.version ?? null
  const base = resolveBase(BEFORE, AFTER)
  const previousVersion = showVersion(base)
  const notify = Boolean(version) && (FORCE === 'true' || version !== previousVersion)
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `notify=${notify}\nversion=${version}\n`)
  if (!notify) {
    console.log(`Version unchanged (${version}); no release message.`)
    return
  }
  const log = git('log', '--first-parent', '--format=%H%x1f%s%x1f%b%x1e', `${base}..${AFTER}`)
  const changes = parseLog(log)
  const payload = buildPayload({
    name: manifest.name,
    channel: SLACK_CHANNEL,
    version,
    previousVersion,
    repo: REPO,
    base: git('rev-parse', '--short', base).trim(),
    head: AFTER.slice(0, 7),
    changes,
  })
  writeFileSync(outPath, JSON.stringify(payload, null, 2))
  console.log(`Release message for ${previousVersion ?? '?'} → ${version} with ${changes.length} change(s).`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv[2])
