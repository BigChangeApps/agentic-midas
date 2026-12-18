// node --test .github/scripts/release-notes.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPayload, emojiWord, escapeMrkdwn, groupChanges, parseLog, resolveBase, versionOf } from './release-notes.mjs'

const REC = '\x1e'
const SEP = '\x1f'
const commit = (sha, subject, body = '') => `${sha}${SEP}${subject}${SEP}${body}${REC}`

test('a merge commit becomes its pull request, titled from the merge body', () => {
  const raw = commit('a1', 'Merge pull request #43 from BigChangeApps/feat/review-watch', 'feat: /review-watch reviews pull requests\n\nmore')
  assert.deepEqual(parseLog(raw), [{ sha: 'a1', pr: 43, title: 'feat: /review-watch reviews pull requests' }])
})

test('a squash commit keeps its title and pull request number', () => {
  const raw = commit('b2', 'fix: the guard asks about Slack writes (#39)')
  assert.deepEqual(parseLog(raw), [{ sha: 'b2', pr: 39, title: 'fix: the guard asks about Slack writes' }])
})

test('a direct commit is kept without a pull request; branch merges are dropped', () => {
  const raw = commit('c3', 'docs: fix a typo') + commit('d4', "Merge remote-tracking branch 'origin/main' into fix/x") + commit('e5', "Merge branch 'main' into y")
  assert.deepEqual(parseLog(raw), [{ sha: 'c3', pr: null, title: 'docs: fix a typo' }])
})

test('a merge commit without a body falls back to its branch name', () => {
  const raw = commit('f6', 'Merge pull request #7 from org/feat/thing')
  assert.deepEqual(parseLog(raw), [{ sha: 'f6', pr: 7, title: 'feat/thing' }])
})

test('changes group into new, fixes and other, with the type prefix dropped', () => {
  const groups = groupChanges([
    { sha: '1', pr: 1, title: 'feat: /forecast' },
    { sha: '2', pr: 2, title: 'fix(guard): ask first' },
    { sha: '3', pr: 3, title: 'chore: bump' },
    { sha: '4', pr: 4, title: 'Feat!: breaking thing' },
  ])
  assert.deepEqual(groups.new.map(c => c.title), ['/forecast', 'Breaking thing'])
  assert.deepEqual(groups.fixes.map(c => c.title), ['Ask first'])
  assert.deepEqual(groups.other.map(c => c.title), ['Bump'])
})

test('Slack control characters are escaped', () => {
  assert.equal(escapeMrkdwn('a < b & c > d'), 'a &lt; b &amp; c &gt; d')
})

test('the version is read from plugin.json text, and is null when unreadable', () => {
  assert.equal(versionOf('{"name":"x","version":"0.24.0"}'), '0.24.0')
  assert.equal(versionOf('not json'), null)
  assert.equal(versionOf(''), null)
})

test('the base is the push before, or the first parent when there is none', () => {
  assert.equal(resolveBase('abc', 'def'), 'abc')
  assert.equal(resolveBase('0000000000000000000000000000000000000000', 'def'), 'def^1')
  assert.equal(resolveBase('', 'def'), 'def^1')
})

const BASE = {
  name: 'agentic-midas',
  channel: 'C123',
  version: '0.25.0',
  previousVersion: '0.24.0',
  repo: 'BigChangeApps/agentic-midas',
  base: 'aaa',
  head: 'bbb',
}

test('the payload names the version, links each pull request and says how to update', () => {
  const payload = buildPayload({ ...BASE, changes: [{ sha: '1', pr: 44, title: 'feat: /release <notes>' }] })
  assert.equal(payload.channel, 'C123')
  assert.equal(payload.username, 'Agentic Midas')
  assert.equal(payload.unfurl_links, false)
  assert.match(payload.text, /agentic-midas 0\.25\.0/)
  const all = JSON.stringify(payload.blocks)
  assert.match(all, /0\.24\.0 → 0\.25\.0/)
  assert.match(all, /<https:\/\/github\.com\/BigChangeApps\/agentic-midas\/pull\/44\|#44>/)
  assert.match(all, /\/release &lt;notes&gt;/)
  assert.match(all, /claude plugin marketplace update agentic-midas/)
  assert.match(all, /claude plugin update agentic-midas@agentic-midas/)
  assert.match(all, /claude plugin marketplace add BigChangeApps\/agentic-midas/)
  assert.match(all, /compare\/aaa\.\.\.bbb/)
})

test('the title spells Agentic Midas in the yellow letter emoji, then the version', () => {
  assert.equal(emojiWord('Ab'), ':alphabet-yellow-a::alphabet-yellow-b:')
  const [title, headline] = buildPayload({ ...BASE, changes: [] }).blocks
  assert.equal(title.text.text, `${emojiWord('agentic')}   ${emojiWord('midas')}`)
  assert.match(headline.text.text, /\*agentic-midas 0\.25\.0 is out\* :rocket:/)
})

test('a commit without a pull request links the commit', () => {
  const payload = buildPayload({ ...BASE, changes: [{ sha: 'abcdef1234', pr: null, title: 'docs: readme' }] })
  assert.match(JSON.stringify(payload.blocks), /commit\/abcdef1234\|abcdef1>/)
})

test('a long list is cut to fit a Slack section and says how many more there are', () => {
  const changes = Array.from({ length: 200 }, (_, i) => ({ sha: String(i), pr: i, title: `feat: ${'x'.repeat(60)} ${i}` }))
  const payload = buildPayload({ ...BASE, changes })
  for (const block of payload.blocks.filter(b => b.type === 'section')) assert.ok(block.text.text.length <= 3000)
  assert.match(JSON.stringify(payload.blocks), /and \d+ more/)
})

test('with no changes found, the message still says the version and how to update', () => {
  const payload = buildPayload({ ...BASE, changes: [] })
  const all = JSON.stringify(payload.blocks)
  assert.match(all, /See the compare view/)
  assert.match(all, /claude plugin update/)
})
