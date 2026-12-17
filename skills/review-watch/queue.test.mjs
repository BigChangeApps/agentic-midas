// node --test skills/review-watch/queue.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assigneesOf, checkState, pickReviews, postBlock, prIdsOf, recordReviewed } from './queue.mjs'

const ME = { id: 'me-id', uniqueName: 'Mikolaj.Bochenek@bigchange.com' }
const OTHER = { id: 'other-id', uniqueName: 'someone.else@bigchange.com' }

const pr = (id, over = {}) => ({
  id, title: `PR ${id}`, repo: 'BigChange.JobFinance', status: 'active', isDraft: false,
  createdBy: OTHER, commit: `c${id}`, reviewers: [], linkedAssignees: [OTHER], ...over,
})
const item = (id, prIds, assignedTo = OTHER) => ({ id, title: `Item ${id}`, assignedTo, prIds })

const reasons = result => Object.fromEntries(result.skipped.map(s => [s.pr.id, s.reason]))
const pick = args => pickReviews({ me: ME, ...args })

test('a pull request I opened is skipped as my own, matched by id or by name in any case', () => {
  const result = pick({
    items: [item(1, [10, 11])],
    prs: [
      pr(10, { createdBy: { id: 'me-id', uniqueName: 'renamed@xebia.com' } }),
      pr(11, { createdBy: { id: 'unknown', uniqueName: 'mikolaj.bochenek@BIGCHANGE.com' } }),
    ],
  })

  assert.deepEqual(result.review, [])
  assert.deepEqual(reasons(result), { 10: 'own-pr', 11: 'own-pr' })
})

test("someone else's pull request on an item in Reviewing assigned to me is skipped as my own work", () => {
  const result = pick({ items: [item(1, [10], ME)], prs: [pr(10)] })

  assert.equal(reasons(result)[10], 'own-item')
})

test('a pull request linked to an item of mine in another column is skipped as my own work', () => {
  const result = pick({ items: [item(1, [10])], prs: [pr(10, { linkedAssignees: [OTHER, null, { id: 'me-id' }] })] })

  assert.equal(reasons(result)[10], 'own-item')
})

test("someone else's pull request on someone else's items is reviewed, with its items", () => {
  const result = pick({ items: [item(1, [10]), item(2, [10, 11])], prs: [pr(10), pr(11)] })

  assert.deepEqual(result.review.map(r => [r.pr.id, r.items.map(i => i.id)]), [[10, [1, 2]], [11, [2]]])
  assert.deepEqual(result.skipped, [])
})

test("an unassigned item doesn't make a pull request mine", () => {
  const result = pick({ items: [item(1, [10], null)], prs: [pr(10, { linkedAssignees: [null] })] })

  assert.deepEqual(result.review.map(r => r.pr.id), [10])
})

test('when it is unknown who opened it or which items it belongs to, the pull request is skipped', () => {
  const result = pick({
    items: [item(1, [10, 11, 12])],
    prs: [pr(10, { createdBy: null }), pr(11, { createdBy: {} }), pr(12, { linkedAssignees: null })],
  })

  assert.deepEqual(result.review, [])
  assert.deepEqual(reasons(result), { 10: 'unknown-owner', 11: 'unknown-owner', 12: 'unknown-owner' })
})

test('closed, abandoned and draft pull requests wait, and so does one without a commit', () => {
  const result = pick({
    items: [item(1, [10, 11, 12, 13])],
    prs: [pr(10, { status: 'completed' }), pr(11, { status: 'abandoned' }), pr(12, { isDraft: true }), pr(13, { commit: null })],
  })

  assert.deepEqual(result.review, [])
  assert.deepEqual(reasons(result), { 10: 'not-active', 11: 'not-active', 12: 'draft', 13: 'no-commit' })
})

test('a pull request reviewed at its current commit is skipped; a new push brings it back', () => {
  const args = { items: [item(1, [10])], prs: [pr(10, { commit: 'b' })] }

  assert.equal(reasons(pick({ ...args, reviewed: { 10: 'b' } }))[10], 'reviewed')
  assert.deepEqual(pick({ ...args, reviewed: { 10: 'a' } }).review.map(r => r.pr.id), [10])
})

test('a pull request I already voted on outside the watch is skipped', () => {
  const result = pick({ items: [item(1, [10])], prs: [pr(10, { reviewers: [{ id: 'me-id', vote: 10 }] })] })

  assert.equal(reasons(result)[10], 'voted')
})

test('a pull request ADO could not load is reported with its error, not reviewed', () => {
  const result = pick({ items: [item(1, [10])], prs: [{ id: 10, error: 'HTTP 429' }] })

  assert.deepEqual(result.review, [])
  assert.deepEqual(result.missing, [{ id: 10, items: [1], error: 'HTTP 429' }])
})

test('without knowing who I am in ADO, nothing is picked', () => {
  const items = [item(1, [10])]
  for (const me of [undefined, {}, { id: 'x' }, { uniqueName: 'a@b.c' }]) {
    assert.throws(() => pickReviews({ me, items, prs: [pr(10)] }), /who you are/)
  }
})

test('pull request ids come from the item links, deduplicated', () => {
  const relations = [
    { attributes: { name: 'Pull Request' }, url: 'vstfs:///Git/PullRequestId/p%2Fr1%2F69494' },
    { attributes: { name: 'Pull Request' }, url: 'vstfs:///Git/PullRequestId/p%2fr2%2f69495' },
    { attributes: { name: 'Pull Request' }, url: 'vstfs:///Git/PullRequestId/p%2fr2%2f69495' },
    { attributes: { name: 'Parent' }, url: 'https://dev.azure.com/x/_apis/wit/workItems/1' },
  ]

  assert.deepEqual(prIdsOf(relations), [69494, 69495])
  assert.deepEqual(prIdsOf(undefined), [])
})

test('recording a review returns a new state and keeps the old one', () => {
  const before = { 10: 'a' }
  const after = recordReviewed(before, 11, 'b')

  assert.deepEqual(after, { 10: 'a', 11: 'b' })
  assert.deepEqual(before, { 10: 'a' })
})

test('a state that is not a map of pull request ids to commits is refused', () => {
  assert.deepEqual(checkState({ 10: 'abc1234' }), { 10: 'abc1234' })
  for (const bad of [null, [], 'x', { 10: 5 }]) assert.throws(() => checkState(bad), /state/)
})

test('a linked item ADO returned without fields leaves the owner unknown', () => {
  assert.deepEqual(assigneesOf([{ fields: { 'System.AssignedTo': OTHER } }, { fields: {} }]), [OTHER, null])
  assert.equal(assigneesOf([{ fields: { 'System.AssignedTo': OTHER } }, { id: 5 }]), null)
  assert.equal(assigneesOf([null]), null)
  assert.equal(assigneesOf(null), null)
  assert.equal(assigneesOf({}), null)
})

test('posting a review is blocked on my own work, unknown owners and pull requests not open for review', () => {
  assert.equal(postBlock(pr(1), ME), undefined)
  assert.equal(postBlock(pr(1, { createdBy: ME }), ME), 'own-pr')
  assert.equal(postBlock(pr(1, { linkedAssignees: [OTHER, { id: null, uniqueName: 'mikolaj.bochenek@BIGCHANGE.com' }] }), ME), 'own-item')
  assert.equal(postBlock(pr(1, { linkedAssignees: null }), ME), 'unknown-owner')
  assert.equal(postBlock(pr(1, { createdBy: null }), ME), 'unknown-owner')
  assert.equal(postBlock(pr(1, { status: 'completed' }), ME), 'not-active')
  assert.equal(postBlock(pr(1, { isDraft: true }), ME), 'draft')
  // Reviewing it is what the post is for: already voted, or recorded, doesn't block it.
  assert.equal(postBlock(pr(1, { reviewers: [{ ...ME, vote: -5 }] }), ME), undefined)
  assert.throws(() => postBlock(pr(1), { id: 'me-id' }), /Can't tell who you are/)
})
