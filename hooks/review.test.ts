import { expect, mock, test } from 'claude-code/testing'

import { AI_MARK, allowsReviewPost, isReviewAllow } from './review'

const ADO = 'mcp__plugin_agentic-midas_azure-devops__'
const USER_ADO = 'mcp__azure-devops__'
const comment = (content: string) => ({ action: 'create', repositoryId: 'r', pullRequestId: 1, content })

test('only a review-watch prompt with --allow turns it on', async () => {
  expect(isReviewAllow('/agentic-midas:review-watch --allow')).toBe(true)
  expect(isReviewAllow('  /review-watch --allow  ')).toBe(true)
  expect(isReviewAllow('/loop 10m /agentic-midas:review-watch --allow')).toBe(true)
  expect(isReviewAllow('/loop /agentic-midas:review-watch --list --allow')).toBe(true)

  expect(isReviewAllow('/agentic-midas:review-watch')).toBe(false)
  expect(isReviewAllow('/agentic-midas:review-watch --allowed')).toBe(false)
  expect(isReviewAllow('/agentic-midas:review-code 123 --allow')).toBe(false)
  expect(isReviewAllow('/agentic-midas:develop 123 --allow')).toBe(false)
  expect(isReviewAllow('please run /agentic-midas:review-watch --allow')).toBe(false)
  expect(isReviewAllow('/loop 10m /agentic-midas:review-watch\nand also --allow')).toBe(false)
})

test('a review comment that ends with the AI mark is allowed', async () => {
  expect(allowsReviewPost(`${ADO}repo_pull_request_thread_write`, comment(`Pass the token.\n\n${AI_MARK}`))).toBe(true)
  expect(allowsReviewPost(`${USER_ADO}repo_pull_request_thread_write`, comment(`x\n\n${AI_MARK}\n`))).toBe(true)
})

test('other thread changes, or a comment without the mark, are not', async () => {
  expect(allowsReviewPost(`${ADO}repo_pull_request_thread_write`, comment('Pass the token.'))).toBe(false)
  expect(allowsReviewPost(`${ADO}repo_pull_request_thread_write`, comment(`${AI_MARK}\n\nthen more`))).toBe(false)
  expect(allowsReviewPost(`${ADO}repo_pull_request_thread_write`, { ...comment(`x\n\n${AI_MARK}`), action: 'update' })).toBe(false)
  expect(allowsReviewPost(`${ADO}repo_pull_request_thread_write`, { action: 'create', content: 42 })).toBe(false)
  expect(allowsReviewPost(`${ADO}repo_pull_request_thread_write`, undefined)).toBe(false)
})

test('only the Waiting for author vote is allowed, never an approval', async () => {
  const vote = (v: string) => allowsReviewPost(`${ADO}repo_pull_request_write`, { action: 'vote', pullRequestId: 1, vote: v })
  expect(vote('WaitingForAuthor')).toBe(true)
  expect(vote('Approved')).toBe(false)
  expect(vote('ApprovedWithSuggestions')).toBe(false)
  expect(vote('Rejected')).toBe(false)
  expect(allowsReviewPost(`${ADO}repo_pull_request_write`, { action: 'update', vote: 'WaitingForAuthor', isDraft: false })).toBe(false)
})

test('no other tool is allowed', async () => {
  expect(allowsReviewPost(`${ADO}wit_work_item_write`, comment(`x\n\n${AI_MARK}`))).toBe(false)
  expect(allowsReviewPost('mcp__other__repo_pull_request_thread_write', comment(`x\n\n${AI_MARK}`))).toBe(false)
  expect(allowsReviewPost('Bash', { command: 'az repos pr update' })).toBe(false)
})

test('the guard publishes reviews only while the last prompt was review-watch --allow, and only on pull requests the check clears', async ($, on) => {
  mock.store(on)
  // Stand for the settings hooks beneath the plugin, which a test doesn't have.
  on('classic.UserPromptSubmit', () => ({}))
  on('tool.check', () => ({ decision: 'allow' }))
  const checked: string[][] = []
  on('process.run', ($, e) => {
    checked.push([...e.argv])
    const id = e.argv.at(-1)
    const cleared = id === '1'
    return {
      value: { exitCode: cleared ? 0 : 1, stdout: '', stderr: cleared ? '' : `Not posting on !${id}: own-pr.`, isStdoutTruncated: false, isStderrTruncated: false },
    }
  })
  const decision = (tool: string, input: unknown) => $.tool.check({ tool, input }).then(r => r.decision)
  const post = (pullRequestId: number) =>
    decision(`${ADO}repo_pull_request_thread_write`, { ...comment(`x\n\n${AI_MARK}`), pullRequestId })
  const vote = (pullRequestId: number, v: string) => decision(`${ADO}repo_pull_request_write`, { action: 'vote', pullRequestId, vote: v })

  expect(await post(1)).toBe('ask')
  expect(checked).toHaveLength(0)

  await $.classic.UserPromptSubmit({ prompt: '/loop 10m /agentic-midas:review-watch --allow' })
  expect(await post(1)).toBe('allow')
  expect(await vote(1, 'WaitingForAuthor')).toBe('allow')
  expect(checked).toHaveLength(1)
  expect(checked[0]!.slice(-2)).toEqual(['may-post', '1'])
  expect(checked[0]![1]!.endsWith('/skills/review-watch/queue.mjs')).toBe(true)

  expect(await post(2)).toBe('ask')
  expect(await vote(2, 'WaitingForAuthor')).toBe('ask')
  expect(await vote(1, 'Approved')).toBe('ask')
  expect(await decision(`${ADO}repo_pull_request_thread_write`, { ...comment(`x\n\n${AI_MARK}`), pullRequestId: '1' })).toBe('ask')
  expect(await decision(`${ADO}wit_work_item_write`, { action: 'update', id: 1 })).toBe('ask')

  // The fired /loop prompt arrives without its interval.
  await $.classic.UserPromptSubmit({ prompt: 'stop' })
  expect(await post(1)).toBe('ask')
  await $.classic.UserPromptSubmit({ prompt: '/agentic-midas:review-watch --allow' })
  expect(await post(1)).toBe('allow')
  expect(checked).toHaveLength(4)

  await $.classic.UserPromptSubmit({ prompt: '/agentic-midas:review-watch' })
  expect(await post(1)).toBe('ask')
})
